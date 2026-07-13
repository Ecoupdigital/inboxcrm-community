-- CAMP-01 race condition fix (F63 VERIFICATION gap)
--
-- PROBLEMA: startCampaign flipava status para 'running' (claim atomico)
-- ANTES de criar conversas e inserir mensagens em lote. O tick pg_cron
-- (1x/min) podia pegar a campanha 'running' com 0 mensagens, o claim
-- retornava 0 linhas, e try_complete_campaign completava a campanha
-- prematuramente. Mensagens inseridas depois ficavam 'queued' orfas
-- para sempre (claim exige running; campanha ja estava completed).
--
-- FIX DUPLO (defesa em profundidade):
--
-- 1. STATUS 'starting': claim atomico draft/scheduled -> 'starting',
--    conversas + mensagens inseridas COM status='starting',
--    flip final 'starting' -> 'running' APOS o INSERT em lote.
--    claim_next_campaign_message exige c.status='running' por construcao,
--    entao o tick nao rouba durante a janela de preparacao.
--
-- 2. GUARD em try_complete_campaign: exige EXISTS >=1 mensagem da
--    campanha (qualquer status). O INSERT em lote e atomico; se chegou
--    nessa condicao com 0 mensagens, e um estado inconsistente que nao
--    deve completar a campanha.
--
-- IDEMPOTENCIA: o claim 'starting' e unico (so draft/scheduled -> starting);
-- duplo-clique recebe 409 igual ao comportamento anterior.
-- O flip 'starting' -> 'running' e um UPDATE condicional isolado no worker;
-- se cair entre os dois steps, o start_campaign pode ser re-invocado
-- (draft/scheduled), ou o supervisor de stuck pode detectar e reverter.

-- 1. Adicionar 'starting' ao CHECK de status de campanhas
--    (DROP+ADD porque o CHECK e inline na definicao original)
ALTER TABLE public.campaigns_crmecoup
  DROP CONSTRAINT IF EXISTS campaigns_crmecoup_status_check;
ALTER TABLE public.campaigns_crmecoup
  ADD CONSTRAINT campaigns_crmecoup_status_check
  CHECK (status IN ('draft','scheduled','starting','running','paused','completed','cancelled'));

-- 2. Guard em try_complete_campaign: nao completa com 0 mensagens
CREATE OR REPLACE FUNCTION try_complete_campaign(p_campaign_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE v_done boolean := false;
BEGIN
  UPDATE public.campaigns_crmecoup c
     SET status = 'completed', completed_at = now()
   WHERE c.id = p_campaign_id AND c.status = 'running'
     -- Guard CAMP-01: nao completa se a campanha nao tem nenhuma mensagem ainda.
     -- Cobre a janela de race em que o tick chega antes do INSERT em lote.
     -- O INSERT e atomico, entao nao ha estado parcial a tratar.
     AND EXISTS (SELECT 1 FROM public.messages_crmecoup m2
                  WHERE m2.campaign_id = p_campaign_id)
     AND NOT EXISTS (SELECT 1 FROM public.messages_crmecoup m
                      WHERE m.campaign_id = p_campaign_id
                        AND m.status IN ('queued','sending'));
  IF FOUND THEN v_done := true; END IF;
  RETURN v_done;
END $$;

-- Permissoes identicas ao original (service_role only)
REVOKE EXECUTE ON FUNCTION try_complete_campaign(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION try_complete_campaign(uuid) TO service_role;

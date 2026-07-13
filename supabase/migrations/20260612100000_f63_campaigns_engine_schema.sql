-- ONDA 2 / F63: base SQL do motor de campanhas em lotes re-invocavel.
-- Bugs: CAMP-01 (tabela fantasma), CAMP-04 (cancelar), CAMP-05 (agendamento).

-- 1. Cancelamento (CAMP-04): coluna que o frontend ja tentava gravar (PGRST204)
ALTER TABLE public.campaigns_crmecoup
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;

-- 2. CHECK de messages ampliado (so ADICIONA valores; nada existente quebra)
ALTER TABLE public.messages_crmecoup
  DROP CONSTRAINT messages_crmecoup_status_check;
ALTER TABLE public.messages_crmecoup
  ADD CONSTRAINT messages_crmecoup_status_check
  CHECK (status IN ('queued','sending','sent','delivered','read','failed','cancelled'));

-- 3. Indice parcial pro worker (claim + checagem de conclusao)
CREATE INDEX IF NOT EXISTS idx_messages_campaign_pending
  ON public.messages_crmecoup(campaign_id, created_at)
  WHERE campaign_id IS NOT NULL AND status IN ('queued','sending');

-- 4. Claim atomico de 1 mensagem. So claima se a campanha esta 'running':
--    pausar/cancelar interrompe o motor na PROXIMA mensagem, por construcao.
CREATE OR REPLACE FUNCTION claim_next_campaign_message(p_campaign_id uuid)
RETURNS SETOF public.messages_crmecoup
LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  RETURN QUERY
  UPDATE public.messages_crmecoup m
     SET status = 'sending',
         metadata_json = COALESCE(m.metadata_json,'{}'::jsonb)
           || jsonb_build_object('campaign_sending_started_at', now())
   WHERE m.id = (
     SELECT m2.id FROM public.messages_crmecoup m2
      WHERE m2.campaign_id = p_campaign_id AND m2.status = 'queued'
        AND EXISTS (SELECT 1 FROM public.campaigns_crmecoup c
                     WHERE c.id = p_campaign_id AND c.status = 'running')
      ORDER BY m2.created_at
      LIMIT 1
      FOR UPDATE SKIP LOCKED)
   RETURNING m.*;
END $$;

-- 5. Mensagens presas em 'sending' (worker morreu pos-claim): failed apos 10min.
--    failed (e nao re-queue) de proposito: o envio PODE ter saido antes da morte;
--    reenviar arriscaria mensagem duplicada no WhatsApp do cliente.
CREATE OR REPLACE FUNCTION fail_stale_campaign_messages(p_campaign_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE v_n integer;
BEGIN
  UPDATE public.messages_crmecoup
     SET status = 'failed',
         error_json = jsonb_build_object('error','worker timeout (sending > 10min)')
   WHERE campaign_id = p_campaign_id AND status = 'sending'
     AND COALESCE((metadata_json->>'campaign_sending_started_at')::timestamptz,
                  created_at) < now() - interval '10 minutes';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END $$;

-- 6. Conclusao REAL (CAMP-01): completed somente sem pendencias.
CREATE OR REPLACE FUNCTION try_complete_campaign(p_campaign_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE v_done boolean := false;
BEGIN
  UPDATE public.campaigns_crmecoup c
     SET status = 'completed', completed_at = now()
   WHERE c.id = p_campaign_id AND c.status = 'running'
     AND NOT EXISTS (SELECT 1 FROM public.messages_crmecoup m
                      WHERE m.campaign_id = p_campaign_id
                        AND m.status IN ('queued','sending'));
  IF FOUND THEN v_done := true; END IF;
  RETURN v_done;
END $$;

-- 7. Cancelamento das pendentes (CAMP-04)
CREATE OR REPLACE FUNCTION cancel_campaign_messages(p_campaign_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE v_n integer;
BEGIN
  UPDATE public.messages_crmecoup
     SET status = 'cancelled'
   WHERE campaign_id = p_campaign_id AND status = 'queued';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END $$;

-- 8. Dispatcher de agendadas (CAMP-05). Chamado por pg_cron 1x/min (job no 63-02).
--    Protecao contra duplo disparo: o claim atomico draft/scheduled->running
--    vive DENTRO do start_campaign do motor novo (63-02).
CREATE OR REPLACE FUNCTION dispatch_due_scheduled_campaigns()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE v_c RECORD; v_n int := 0; v_url text; v_secret text;
BEGIN
  SELECT value INTO v_url FROM app_config_internal WHERE key = 'supabase_url';
  SELECT decrypted_secret INTO v_secret
    FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1;
  IF v_url IS NULL OR v_secret IS NULL THEN
    RAISE WARNING 'dispatch_due_scheduled_campaigns: config ausente'; RETURN NULL;
  END IF;
  FOR v_c IN
    SELECT id FROM public.campaigns_crmecoup
     WHERE status = 'scheduled' AND scheduled_at IS NOT NULL
       AND scheduled_at <= now()
     ORDER BY scheduled_at LIMIT 10
  LOOP
    PERFORM net.http_post(
      url := v_url || '/functions/v1/campaigns-process',
      headers := jsonb_build_object('Content-Type','application/json',
                                    'x-cron-secret', v_secret),
      body := jsonb_build_object('action','start_campaign','campaign_id', v_c.id),
      timeout_milliseconds := 30000);
    v_n := v_n + 1;
  END LOOP;
  RETURN jsonb_build_object('dispatched', v_n, 'ts', now());
END $$;

-- 9. RPCs do motor sao internas: somente service_role executa.
REVOKE EXECUTE ON FUNCTION claim_next_campaign_message(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION fail_stale_campaign_messages(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION try_complete_campaign(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION cancel_campaign_messages(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION dispatch_due_scheduled_campaigns() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION claim_next_campaign_message(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION fail_stale_campaign_messages(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION try_complete_campaign(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION cancel_campaign_messages(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION dispatch_due_scheduled_campaigns() TO service_role;

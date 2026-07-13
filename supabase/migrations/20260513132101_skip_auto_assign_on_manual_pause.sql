-- =====================================================
-- Fase 41-03: skip auto-assign on manual_pause handover_reason
-- =====================================================
-- O trigger trg_on_handover_request dispara assign_next_attendant em
-- qualquer UPDATE is_ai_enabled true->false (com assignee_id IS NULL).
-- Quando o user envia "pausa manual" (handover_reason='manual_pause'),
-- a intencao eh APENAS pausar a IA, nao iniciar atendimento humano. Logo
-- nao deve atribuir nenhum atendente automaticamente.
--
-- Mantem o comportamento original (auto-assign) para todos os outros
-- handover_reason: ai_to_human, human_message_sent, default NULL etc.
-- =====================================================

CREATE OR REPLACE FUNCTION trigger_on_handover_request()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auto_enabled BOOLEAN;
  v_channel_type TEXT;
BEGIN
  -- So dispara em transicao is_ai_enabled true->false
  IF NOT (OLD.is_ai_enabled = true AND NEW.is_ai_enabled = false) THEN
    RETURN NEW;
  END IF;

  -- So se conversa fica sem dono apos transicao
  IF NEW.assignee_id IS NOT NULL THEN
    RETURN NEW;
  END IF;

  -- Fase 41-03: pausa manual nao deve disparar auto-assign.
  -- O user pausou IA pra responder ele mesmo / sem necessidade de assign.
  IF NEW.handover_reason = 'manual_pause' THEN
    RAISE NOTICE 'trigger_on_handover_request: skip auto-assign for manual_pause (conv=%)', NEW.id;
    RETURN NEW;
  END IF;

  -- Verifica auto-assign habilitado na org
  SELECT auto_assign_enabled INTO v_auto_enabled
    FROM organizations_crmecoup WHERE id = NEW.org_id;
  IF v_auto_enabled IS NOT TRUE THEN
    RETURN NEW;
  END IF;

  -- Resolve channel type a partir do channel_id da conversa
  SELECT type INTO v_channel_type
    FROM channels_crmecoup WHERE id = NEW.channel_id;

  -- Chama assign_next_attendant (dentro da transacao; advisory lock impede race)
  PERFORM assign_next_attendant(NEW.org_id, NEW.id, v_channel_type, 'handoff_from_ai');

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION trigger_on_handover_request() IS
  'HOAA-30-06 gatilho 1: quando IA faz handoff (is_ai_enabled true->false e assignee_id IS NULL), tenta auto-assign ao proximo atendente disponivel. Fase 41-03: skip auto-assign quando handover_reason=manual_pause (intencao do user eh apenas pausar IA, nao iniciar atendimento humano). Race-safe via assign_next_attendant (advisory lock interno).';

-- =====================================================
-- POST-CHECK
-- =====================================================
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc WHERE proname = 'trigger_on_handover_request'
  ) THEN
    RAISE EXCEPTION 'Post-check failed: funcao trigger_on_handover_request nao criada';
  END IF;
  RAISE NOTICE 'Fase 41-03 OK: trigger_on_handover_request atualizada';
END $$;

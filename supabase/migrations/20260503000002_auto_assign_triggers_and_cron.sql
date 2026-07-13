-- =====================================================
-- HOAA-30-06: Triggers + Cron de Auto-Assignment
-- Fase 30 Plano 08
-- Depende de: 20260503000000_handover_auto_assign.sql
--   (assign_next_attendant, is_within_business_hours,
--    colunas temporarily_ai_due_to_no_attendant, last_message_from,
--    last_attendant_message_at ja existem)
-- =====================================================

-- 1. Funcao do trigger: chama assign_next_attendant via PERFORM
--    Gatilho 1: transicao is_ai_enabled true->false sem dono = handoff IA->humano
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

DROP TRIGGER IF EXISTS trg_on_handover_request ON conversations_crmecoup;
CREATE TRIGGER trg_on_handover_request
  AFTER UPDATE ON conversations_crmecoup
  FOR EACH ROW
  WHEN (OLD.is_ai_enabled IS DISTINCT FROM NEW.is_ai_enabled)
  EXECUTE FUNCTION trigger_on_handover_request();

COMMENT ON FUNCTION trigger_on_handover_request() IS
  'HOAA-30-06 gatilho 1: quando IA faz handoff (is_ai_enabled true->false e assignee_id IS NULL), tenta auto-assign ao proximo atendente disponivel. Race-safe via assign_next_attendant (advisory lock interno).';

-- =====================================================
-- 2. Funcao reassign_stale_conversations (cron gatilho 3)
--    Roda a cada 5 min. Dois casos:
--    A) Conversa atribuida, ultima msg do contato, sem resposta ha > stale_reassign_minutes
--    B) Conversa com temporarily_ai_due_to_no_attendant=true: re-tenta atribuir
-- =====================================================
CREATE OR REPLACE FUNCTION reassign_stale_conversations()
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_conv RECORD;
  v_count INT := 0;
  v_channel_type TEXT;
BEGIN
  -- Caso A: conversas atribuidas, ultima mensagem do contato,
  --         sem resposta do atendente ha mais de stale_reassign_minutes
  FOR v_conv IN
    SELECT c.id, c.org_id, c.channel_id, o.stale_reassign_minutes
      FROM conversations_crmecoup c
      JOIN organizations_crmecoup o ON o.id = c.org_id
     WHERE c.assignee_id IS NOT NULL
       AND c.last_message_from = 'contact'
       AND c.last_attendant_message_at IS NOT NULL
       AND c.last_attendant_message_at < NOW() - (o.stale_reassign_minutes * INTERVAL '1 minute')
       AND o.auto_assign_enabled = true
       AND o.stale_reassign_minutes IS NOT NULL
       AND o.stale_reassign_minutes > 0
       AND c.status = 'open'
       -- Respeita auto_assign_only_in_hours (via is_within_business_hours internamente em assign_next_attendant)
     LIMIT 100  -- batch protect: evita timeout em orgs grandes
  LOOP
    SELECT type INTO v_channel_type FROM channels_crmecoup WHERE id = v_conv.channel_id;
    -- Zera assignee antes de re-atribuir (assign_next_attendant pode devolver ao mesmo atendente)
    UPDATE conversations_crmecoup
       SET assignee_id = NULL
     WHERE id = v_conv.id;
    -- Re-atribui ao proximo disponivel
    PERFORM assign_next_attendant(v_conv.org_id, v_conv.id, v_channel_type, 'stale_reassign');
    v_count := v_count + 1;
  END LOOP;

  -- Caso B: conversas com IA temporaria por falta de atendente
  --         Tenta de novo quando algum atendente estiver disponivel
  FOR v_conv IN
    SELECT c.id, c.org_id, c.channel_id
      FROM conversations_crmecoup c
      JOIN organizations_crmecoup o ON o.id = c.org_id
     WHERE c.temporarily_ai_due_to_no_attendant = true
       AND o.auto_assign_enabled = true
       AND c.status = 'open'
     LIMIT 100
  LOOP
    SELECT type INTO v_channel_type FROM channels_crmecoup WHERE id = v_conv.channel_id;
    -- assign_next_attendant zera temporarily_ai_due_to_no_attendant se bem-sucedido
    PERFORM assign_next_attendant(v_conv.org_id, v_conv.id, v_channel_type, 'stale_reassign');
    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

COMMENT ON FUNCTION reassign_stale_conversations() IS
  'HOAA-30-06 gatilho 3: roda a cada 5 min via pg_cron. Re-atribui conversas paradas (cliente esperou mais de stale_reassign_minutes sem resposta) e re-tenta atribuir conversas com IA temporaria por falta de atendente. Retorna total de conversas processadas.';

-- =====================================================
-- 3. Funcao purge_assignment_log_old (Ambiguidade J: retention 90 dias)
--    Roda 1x/dia. Deleta linhas com assigned_at > 90 dias.
-- =====================================================
CREATE OR REPLACE FUNCTION purge_assignment_log_old()
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_deleted INT;
BEGIN
  DELETE FROM assignment_log_crmecoup
   WHERE assigned_at < NOW() - INTERVAL '90 days';
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

COMMENT ON FUNCTION purge_assignment_log_old() IS
  'HOAA-30-06 retention: deleta linhas de assignment_log_crmecoup com mais de 90 dias. Roda diariamente via pg_cron as 04:00.';

-- =====================================================
-- 4. Schedule pg_cron jobs
-- =====================================================
CREATE EXTENSION IF NOT EXISTS pg_cron;

DO $$
BEGIN
  -- Cancela jobs anteriores se existirem (idempotente)
  BEGIN
    PERFORM cron.unschedule('reassign-stale-conversations');
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  BEGIN
    PERFORM cron.unschedule('purge-assignment-log');
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
END $$;

SELECT cron.schedule(
  'reassign-stale-conversations',
  '*/5 * * * *',
  $$SELECT public.reassign_stale_conversations()$$
);

SELECT cron.schedule(
  'purge-assignment-log',
  '0 4 * * *',
  $$SELECT public.purge_assignment_log_old()$$
);

-- =====================================================
-- POST-CHECK: valida que tudo foi criado corretamente
-- =====================================================
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc WHERE proname = 'trigger_on_handover_request'
  ) THEN
    RAISE EXCEPTION 'Post-check failed: funcao trigger_on_handover_request nao criada';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
     WHERE tgname = 'trg_on_handover_request'
  ) THEN
    RAISE EXCEPTION 'Post-check failed: trigger trg_on_handover_request nao instalado';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_proc WHERE proname = 'reassign_stale_conversations'
  ) THEN
    RAISE EXCEPTION 'Post-check failed: funcao reassign_stale_conversations nao criada';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_proc WHERE proname = 'purge_assignment_log_old'
  ) THEN
    RAISE EXCEPTION 'Post-check failed: funcao purge_assignment_log_old nao criada';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = 'reassign-stale-conversations'
  ) THEN
    RAISE EXCEPTION 'Post-check failed: cron reassign-stale-conversations nao agendado';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = 'purge-assignment-log'
  ) THEN
    RAISE EXCEPTION 'Post-check failed: cron purge-assignment-log nao agendado';
  END IF;

  RAISE NOTICE 'HOAA-30-06 OK: trigger_on_handover_request + 2 crons agendados (reassign-stale-conversations + purge-assignment-log)';
END $$;

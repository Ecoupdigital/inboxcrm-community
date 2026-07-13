-- =====================================================
-- HANDOVER + AUTO-ASSIGNMENT ROUND-ROBIN
-- Fase 30 - HOAA-30-01
-- Data: 2026-05-03
-- Depende: 20250127000005_update_conversations_handover.sql
-- =====================================================

-- =====================================================
-- SECAO 1: Colunas em memberships_crmecoup
-- =====================================================

ALTER TABLE memberships_crmecoup
  ADD COLUMN IF NOT EXISTS is_attendant BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS max_concurrent_chats INT NOT NULL DEFAULT 5 CHECK (max_concurrent_chats BETWEEN 1 AND 50),
  ADD COLUMN IF NOT EXISTS is_available BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS last_assigned_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS attendant_channels TEXT[] NOT NULL DEFAULT '{}';

COMMENT ON COLUMN memberships_crmecoup.is_attendant IS 'Se true, usuario e elegivel para receber conversas via auto-assignment.';
COMMENT ON COLUMN memberships_crmecoup.max_concurrent_chats IS 'Limite de conversas abertas simultaneas. Default 5.';
COMMENT ON COLUMN memberships_crmecoup.is_available IS 'Status manual de disponibilidade. False = nao recebe novas atribuicoes automaticas.';
COMMENT ON COLUMN memberships_crmecoup.last_assigned_at IS 'Timestamp da ultima vez que recebeu uma conversa por auto-assignment. Usado para round-robin.';
COMMENT ON COLUMN memberships_crmecoup.attendant_channels IS 'Canais aos quais este atendente esta especializado. Array vazio = aceita todos os canais.';

-- =====================================================
-- SECAO 2: Colunas em organizations_crmecoup
-- =====================================================

ALTER TABLE organizations_crmecoup
  ADD COLUMN IF NOT EXISTS auto_assign_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS auto_assign_strategy TEXT NOT NULL DEFAULT 'round_robin'
    CHECK (auto_assign_strategy IN ('round_robin','least_loaded','random')),
  ADD COLUMN IF NOT EXISTS auto_assign_fallback TEXT NOT NULL DEFAULT 'queue'
    CHECK (auto_assign_fallback IN ('queue','notify_admin','reactivate_ai')),
  ADD COLUMN IF NOT EXISTS assign_transition_message TEXT
    DEFAULT 'Vou chamar um colega aqui pra te ajudar melhor. {{atendente.first_name}} ja vai te atender.',
  ADD COLUMN IF NOT EXISTS business_hours_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS stale_reassign_minutes INT NOT NULL DEFAULT 15 CHECK (stale_reassign_minutes BETWEEN 1 AND 240);

COMMENT ON COLUMN organizations_crmecoup.auto_assign_enabled IS 'Liga/desliga auto-assignment de conversas para atendentes.';
COMMENT ON COLUMN organizations_crmecoup.auto_assign_strategy IS 'Estrategia: round_robin (mais antigo), least_loaded (menos carga), random.';
COMMENT ON COLUMN organizations_crmecoup.auto_assign_fallback IS 'O que fazer quando nao ha atendente disponivel: queue (fila), notify_admin, reactivate_ai.';
COMMENT ON COLUMN organizations_crmecoup.assign_transition_message IS 'Mensagem enviada ao contato quando conversa e transferida para humano. Suporta {{atendente.first_name}}.';
COMMENT ON COLUMN organizations_crmecoup.business_hours_config IS 'Configuracao de horario comercial. Formato: {"timezone": "America/Sao_Paulo", "auto_assign_only_in_hours": true, "days": [{"day": "mon", "active": true, "ranges": [{"start": "09:00", "end": "18:00"}]}]}';
COMMENT ON COLUMN organizations_crmecoup.stale_reassign_minutes IS 'Minutos sem resposta do atendente para redistribuicao. Default 15 min.';

-- =====================================================
-- SECAO 3: Colunas em conversations_crmecoup
-- =====================================================

ALTER TABLE conversations_crmecoup
  ADD COLUMN IF NOT EXISTS last_message_from TEXT
    CHECK (last_message_from IN ('contact','attendant','ai','system')),
  ADD COLUMN IF NOT EXISTS last_attendant_message_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS first_attendant_message_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS outside_hours_replied_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS temporarily_ai_due_to_no_attendant BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN conversations_crmecoup.last_message_from IS 'Origem da ultima mensagem: contact, attendant, ai, system.';
COMMENT ON COLUMN conversations_crmecoup.last_attendant_message_at IS 'Timestamp da ultima mensagem enviada por um humano atendente. Atualizado por trigger.';
COMMENT ON COLUMN conversations_crmecoup.first_attendant_message_at IS 'Timestamp da primeira mensagem pos-handover de um atendente humano. Usado para metricas time-to-pickup.';
COMMENT ON COLUMN conversations_crmecoup.outside_hours_replied_at IS 'Timestamp em que foi enviada mensagem de fora-do-horario para este contato.';
COMMENT ON COLUMN conversations_crmecoup.temporarily_ai_due_to_no_attendant IS 'True quando IA foi reativada por fallback=reactivate_ai (sem atendente disponivel).';

-- =====================================================
-- SECAO 4: Tabela assignment_log_crmecoup
-- =====================================================

CREATE TABLE IF NOT EXISTS assignment_log_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES conversations_crmecoup(id) ON DELETE CASCADE,
  attendant_id UUID, -- NULL quando fallback aplicado
  strategy_used TEXT,
  fallback_applied TEXT, -- NULL quando teve atendente
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reason TEXT NOT NULL CHECK (reason IN ('handoff_from_ai','new_conversation_no_ai','stale_reassign','manual_redistribute','bulk_reassign'))
);

COMMENT ON TABLE assignment_log_crmecoup IS 'Log de todas as atribuicoes automaticas de conversas. 1 linha por chamada de assign_next_attendant.';
COMMENT ON COLUMN assignment_log_crmecoup.attendant_id IS 'UUID do atendente atribuido. NULL quando fallback foi aplicado (sem atendente disponivel).';
COMMENT ON COLUMN assignment_log_crmecoup.strategy_used IS 'Estrategia usada na atribuicao (round_robin, least_loaded, random).';
COMMENT ON COLUMN assignment_log_crmecoup.fallback_applied IS 'Fallback aplicado (queue, notify_admin, reactivate_ai, outside_business_hours). NULL quando houve atendente.';
COMMENT ON COLUMN assignment_log_crmecoup.reason IS 'Motivo da chamada: handoff_from_ai, new_conversation_no_ai, stale_reassign, manual_redistribute, bulk_reassign.';

CREATE INDEX IF NOT EXISTS idx_assignment_log_org_assigned_at
  ON assignment_log_crmecoup (org_id, assigned_at DESC);

CREATE INDEX IF NOT EXISTS idx_assignment_log_attendant
  ON assignment_log_crmecoup (attendant_id, assigned_at DESC) WHERE attendant_id IS NOT NULL;

-- =====================================================
-- SECAO 5: Indices em colunas existentes/novas
-- =====================================================

-- Indice principal do round-robin: atendentes disponiveis e elegíveis
CREATE INDEX IF NOT EXISTS idx_attendants_available
  ON memberships_crmecoup (org_id, is_attendant, is_available, last_assigned_at)
  WHERE is_attendant = true;

-- Conversas sem dono (fila de espera)
CREATE INDEX IF NOT EXISTS idx_conversations_queue
  ON conversations_crmecoup (org_id, assignee_id, is_ai_enabled)
  WHERE assignee_id IS NULL;

-- Conversas estagnadas aguardando redistribuicao (contato enviou mas atendente nao respondeu)
CREATE INDEX IF NOT EXISTS idx_conversations_stale_reassign
  ON conversations_crmecoup (org_id, assignee_id, last_attendant_message_at)
  WHERE assignee_id IS NOT NULL AND last_message_from = 'contact';

-- =====================================================
-- SECAO 6: Funcoes SQL
-- =====================================================

-- ---- Funcao 1: assign_next_attendant ----
-- Race-safe: advisory lock por conversation_id + FOR UPDATE SKIP LOCKED

CREATE OR REPLACE FUNCTION assign_next_attendant(
  p_org_id UUID,
  p_conversation_id UUID,
  p_channel TEXT DEFAULT NULL,
  p_reason TEXT DEFAULT 'handoff_from_ai'
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_strategy TEXT;
  v_fallback TEXT;
  v_user_id UUID;
  v_lock_key BIGINT;
  v_check_hours BOOLEAN;
  v_within_hours BOOLEAN;
BEGIN
  -- Advisory lock por conversation_id para evitar race entre multiplos triggers
  v_lock_key := ('x' || substr(md5(p_conversation_id::text), 1, 16))::bit(64)::bigint;
  PERFORM pg_advisory_xact_lock(v_lock_key);

  -- Le strategy + fallback + config de horario da org
  SELECT auto_assign_strategy, auto_assign_fallback,
         COALESCE((business_hours_config->>'auto_assign_only_in_hours')::boolean, false)
    INTO v_strategy, v_fallback, v_check_hours
  FROM organizations_crmecoup WHERE id = p_org_id;

  -- Bloqueia fora do horario comercial se configurado
  IF v_check_hours THEN
    SELECT is_within_business_hours(p_org_id) INTO v_within_hours;
    IF NOT v_within_hours THEN
      INSERT INTO assignment_log_crmecoup (org_id, conversation_id, attendant_id, strategy_used, fallback_applied, reason)
      VALUES (p_org_id, p_conversation_id, NULL, v_strategy, 'outside_business_hours', p_reason);
      RETURN NULL;
    END IF;
  END IF;

  -- Tenta atendentes especializados PRIMEIRO, depois genericos
  -- FOR UPDATE SKIP LOCKED na tabela base previne race conditions
  WITH eligible AS (
    SELECT m.user_id,
           CASE WHEN m.attendant_channels <> '{}' THEN 0 ELSE 1 END AS channel_priority,
           m.last_assigned_at,
           cl.cnt AS current_load,
           m.max_concurrent_chats
    FROM memberships_crmecoup m
    LEFT JOIN LATERAL (
      SELECT COUNT(*) AS cnt
      FROM conversations_crmecoup c
      WHERE c.org_id = m.org_id
        AND c.assignee_id = m.user_id
        AND c.status = 'open'
    ) cl ON true
    WHERE m.org_id = p_org_id
      AND m.is_attendant = true
      AND m.is_available = true
      AND cl.cnt < m.max_concurrent_chats
      AND (
        m.attendant_channels = '{}'
        OR p_channel IS NULL
        OR p_channel = ANY(m.attendant_channels)
      )
    ORDER BY
      channel_priority ASC,
      CASE WHEN v_strategy = 'round_robin' THEN m.last_assigned_at END ASC NULLS FIRST,
      CASE WHEN v_strategy = 'least_loaded' THEN cl.cnt END ASC,
      CASE WHEN v_strategy = 'least_loaded' THEN m.last_assigned_at END ASC NULLS FIRST,
      CASE WHEN v_strategy = 'random' THEN random() END
    LIMIT 1
    FOR UPDATE OF m SKIP LOCKED
  )
  UPDATE memberships_crmecoup mu
     SET last_assigned_at = NOW()
   FROM eligible e
   WHERE mu.user_id = e.user_id AND mu.org_id = p_org_id
   RETURNING mu.user_id INTO v_user_id;

  IF v_user_id IS NOT NULL THEN
    -- Atribui conversa ao atendente selecionado
    UPDATE conversations_crmecoup
       SET assignee_id = v_user_id,
           is_ai_enabled = false,
           handed_over_at = COALESCE(handed_over_at, NOW()),
           temporarily_ai_due_to_no_attendant = false
     WHERE id = p_conversation_id;

    INSERT INTO assignment_log_crmecoup (org_id, conversation_id, attendant_id, strategy_used, fallback_applied, reason)
    VALUES (p_org_id, p_conversation_id, v_user_id, v_strategy, NULL, p_reason);

    RETURN v_user_id;
  END IF;

  -- Sem atendente disponivel: aplica fallback configurado
  IF v_fallback = 'reactivate_ai' THEN
    UPDATE conversations_crmecoup
       SET is_ai_enabled = true,
           temporarily_ai_due_to_no_attendant = true
     WHERE id = p_conversation_id;
  ELSIF v_fallback = 'notify_admin' THEN
    -- Cria atividade de alerta para gestores (crm_activities_crmecoup)
    INSERT INTO crm_activities_crmecoup (org_id, type, title, description, status, due_at, created_at, updated_at)
    VALUES (
      p_org_id,
      'task',
      'Handoff sem atendente disponivel',
      'Conversa ' || p_conversation_id::text || ' aguarda atribuicao manual (auto-assignment sem atendente disponivel)',
      'pending',
      NOW(),
      NOW(),
      NOW()
    );
  END IF;
  -- 'queue': nada a fazer alem de logar (conversa permanece na fila)

  INSERT INTO assignment_log_crmecoup (org_id, conversation_id, attendant_id, strategy_used, fallback_applied, reason)
  VALUES (p_org_id, p_conversation_id, NULL, v_strategy, v_fallback, p_reason);

  RETURN NULL;
END;
$$;

COMMENT ON FUNCTION assign_next_attendant(UUID, UUID, TEXT, TEXT) IS
  'Atribui conversa ao proximo atendente conforme estrategia da org. Race-safe via advisory lock + FOR UPDATE SKIP LOCKED. Retorna user_id atribuido ou NULL se fallback aplicado. p_reason: handoff_from_ai|new_conversation_no_ai|stale_reassign|manual_redistribute|bulk_reassign.';

-- ---- Funcao 2: is_within_business_hours ----
-- Retorna BOOLEAN deterministico baseado no timezone da org

CREATE OR REPLACE FUNCTION is_within_business_hours(p_org_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_config JSONB;
  v_tz TEXT;
  v_now TIMESTAMPTZ;
  v_day_idx INT;
  v_weekday_key TEXT;
  v_day_config JSONB;
  v_range JSONB;
  v_local_time TIME;
  v_start TIME;
  v_end TIME;
BEGIN
  SELECT business_hours_config INTO v_config
    FROM organizations_crmecoup WHERE id = p_org_id;

  -- Sem config = sempre dentro do horario (feature desativada)
  IF v_config IS NULL OR v_config = '{}'::jsonb OR v_config->'days' IS NULL THEN
    RETURN true;
  END IF;

  v_tz := COALESCE(v_config->>'timezone', 'America/Sao_Paulo');
  v_now := NOW();
  v_local_time := (v_now AT TIME ZONE v_tz)::time;

  -- Postgres EXTRACT(DOW): 0=Sun..6=Sat
  v_day_idx := EXTRACT(DOW FROM (v_now AT TIME ZONE v_tz))::int;
  v_weekday_key := CASE v_day_idx
    WHEN 0 THEN 'sun' WHEN 1 THEN 'mon' WHEN 2 THEN 'tue'
    WHEN 3 THEN 'wed' WHEN 4 THEN 'thu' WHEN 5 THEN 'fri' WHEN 6 THEN 'sat'
  END;

  -- Procura configuracao do dia atual no array de dias
  SELECT d INTO v_day_config
    FROM jsonb_array_elements(v_config->'days') d
   WHERE d->>'day' = v_weekday_key
   LIMIT 1;

  IF v_day_config IS NULL OR (v_day_config->>'active')::boolean IS NOT TRUE THEN
    RETURN false;
  END IF;

  -- Verifica se horario local esta em algum range configurado
  FOR v_range IN SELECT jsonb_array_elements(v_day_config->'ranges') LOOP
    v_start := (v_range->>'start')::time;
    v_end := (v_range->>'end')::time;
    IF v_local_time >= v_start AND v_local_time < v_end THEN
      RETURN true;
    END IF;
  END LOOP;

  RETURN false;
END;
$$;

COMMENT ON FUNCTION is_within_business_hours(UUID) IS
  'Retorna true se NOW() (no timezone configurado da org em business_hours_config.timezone) esta dentro de algum range do dia atual. Retorna true quando business_hours_config esta vazio (feature desativada). STABLE = pode ser cacheada dentro da transacao.';

-- ---- Funcao 3: return_to_ai ----
-- Devolve conversa para IA, zerando assignee e estado de handover

CREATE OR REPLACE FUNCTION return_to_ai(p_conversation_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_org_id UUID;
BEGIN
  UPDATE conversations_crmecoup
     SET is_ai_enabled = true,
         assignee_id = NULL,
         handover_reason = NULL,
         handed_over_at = NULL,
         handed_over_by = NULL,
         temporarily_ai_due_to_no_attendant = false
   WHERE id = p_conversation_id
   RETURNING org_id INTO v_org_id;

  RETURN v_org_id IS NOT NULL;
END;
$$;

COMMENT ON FUNCTION return_to_ai(UUID) IS
  'Devolve conversa para IA: zera assignee_id, handover_reason, handed_over_at, handed_over_by e re-habilita is_ai_enabled. Diferente de resume_ai_conversation: tambem limpa assignee_id (resume_ai_conversation nao zerava o assignee).';

-- ---- Funcao 4: mark_first_attendant_message (trigger function) ----
-- Atualiza last_message_from, last_attendant_message_at, first_attendant_message_at

CREATE OR REPLACE FUNCTION mark_first_attendant_message()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  -- Mensagem de saida de humano: direction='out' E message_type='message' (exclui system/activity)
  -- Como messages_crmecoup nao tem sender_user_id, usamos heuristica:
  -- direction='out' e message_type='message' com assignee_id IS NOT NULL na conversa = atendente humano
  IF NEW.direction = 'out' AND COALESCE(NEW.message_type, 'message') = 'message' THEN
    -- Verifica se conversa tem atendente atribuido (heuristica para distinguir humano de IA/automacao)
    IF EXISTS (
      SELECT 1 FROM conversations_crmecoup
      WHERE id = NEW.conversation_id AND assignee_id IS NOT NULL
    ) THEN
      UPDATE conversations_crmecoup
         SET first_attendant_message_at = COALESCE(first_attendant_message_at, NEW.created_at),
             last_attendant_message_at = NEW.created_at,
             last_message_from = 'attendant'
       WHERE id = NEW.conversation_id;
    ELSE
      -- Mensagem out sem atendente = IA ou automacao
      UPDATE conversations_crmecoup
         SET last_message_from = 'ai'
       WHERE id = NEW.conversation_id;
    END IF;
  ELSIF NEW.direction = 'in' THEN
    -- Mensagem do contato
    UPDATE conversations_crmecoup
       SET last_message_from = 'contact'
     WHERE id = NEW.conversation_id;
  ELSIF COALESCE(NEW.message_type, 'message') IN ('activity', 'system') THEN
    -- Mensagens de sistema/atividade
    UPDATE conversations_crmecoup
       SET last_message_from = 'system'
     WHERE id = NEW.conversation_id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_mark_first_attendant_message ON messages_crmecoup;
CREATE TRIGGER trg_mark_first_attendant_message
  AFTER INSERT ON messages_crmecoup
  FOR EACH ROW EXECUTE FUNCTION mark_first_attendant_message();

COMMENT ON FUNCTION mark_first_attendant_message() IS
  'Trigger AFTER INSERT em messages_crmecoup. Atualiza last_message_from, last_attendant_message_at e first_attendant_message_at em conversations_crmecoup. Heuristica: direction=out + assignee_id IS NOT NULL = atendente humano.';

-- =====================================================
-- SECAO 7: RLS Policies
-- =====================================================

-- ---- RLS: assignment_log_crmecoup ----
ALTER TABLE assignment_log_crmecoup ENABLE ROW LEVEL SECURITY;

-- SELECT: apenas owner/admin (gestores) da org
DROP POLICY IF EXISTS assignment_log_select ON assignment_log_crmecoup;
CREATE POLICY assignment_log_select ON assignment_log_crmecoup
  FOR SELECT TO authenticated
  USING (
    org_id::text = current_setting('app.current_org_id', true)
    AND EXISTS (
      SELECT 1 FROM memberships_crmecoup m
      WHERE m.org_id = assignment_log_crmecoup.org_id
        AND m.user_id = auth.uid()
        AND m.role IN ('owner','admin')
    )
  );

-- INSERT/UPDATE/DELETE: sem policy = default deny para roles normais.
-- Funcoes SECURITY DEFINER (assign_next_attendant) inserem diretamente.

-- ---- RLS: organizations_crmecoup UPDATE (auto_assign_* fields) ----
-- Adiciona/substitui policy UPDATE para garantir que apenas owner/admin alteram configs de auto-assign
DROP POLICY IF EXISTS organizations_admin_update ON organizations_crmecoup;
CREATE POLICY organizations_admin_update ON organizations_crmecoup
  FOR UPDATE TO authenticated
  USING (
    id::text = current_setting('app.current_org_id', true)
    AND EXISTS (
      SELECT 1 FROM memberships_crmecoup m
      WHERE m.org_id = organizations_crmecoup.id
        AND m.user_id = auth.uid()
        AND m.role IN ('owner','admin')
    )
  );

-- ---- RLS: memberships_crmecoup UPDATE (campos de atendente) ----
-- Permite: owner/admin alterarem qualquer campo, ou self user alterar apenas is_available
DROP POLICY IF EXISTS memberships_self_or_admin_update ON memberships_crmecoup;
CREATE POLICY memberships_self_or_admin_update ON memberships_crmecoup
  FOR UPDATE TO authenticated
  USING (
    org_id::text = current_setting('app.current_org_id', true)
    AND (
      auth.uid() = user_id
      OR EXISTS (
        SELECT 1 FROM memberships_crmecoup m2
        WHERE m2.org_id = memberships_crmecoup.org_id
          AND m2.user_id = auth.uid()
          AND m2.role IN ('owner','admin')
      )
    )
  )
  WITH CHECK (
    org_id::text = current_setting('app.current_org_id', true)
    AND (
      auth.uid() = user_id
      OR EXISTS (
        SELECT 1 FROM memberships_crmecoup m2
        WHERE m2.org_id = memberships_crmecoup.org_id
          AND m2.user_id = auth.uid()
          AND m2.role IN ('owner','admin')
      )
    )
  );

-- ---- Trigger: enforce_membership_field_permissions ----
-- Impede self-user de alterar campos admin-only (is_attendant, max_concurrent_chats, attendant_channels, role)

CREATE OR REPLACE FUNCTION enforce_membership_field_permissions()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_is_admin BOOLEAN;
BEGIN
  -- Apenas aplica restricao quando o proprio usuario esta se atualizando
  IF auth.uid() = NEW.user_id THEN
    -- Verifica se tentou alterar campos que so admin pode mudar
    IF NEW.is_attendant IS DISTINCT FROM OLD.is_attendant
       OR NEW.max_concurrent_chats IS DISTINCT FROM OLD.max_concurrent_chats
       OR NEW.attendant_channels IS DISTINCT FROM OLD.attendant_channels
       OR NEW.role IS DISTINCT FROM OLD.role THEN
      -- Checa se o proprio usuario eh admin/owner (pode se auto-promover se ja for admin)
      SELECT EXISTS (
        SELECT 1 FROM memberships_crmecoup m
        WHERE m.user_id = auth.uid() AND m.org_id = NEW.org_id
          AND m.role IN ('owner','admin')
      ) INTO v_is_admin;
      IF NOT v_is_admin THEN
        RAISE EXCEPTION 'Apenas admin/owner pode alterar is_attendant, max_concurrent_chats, attendant_channels ou role neste membership';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_membership_field_permissions ON memberships_crmecoup;
CREATE TRIGGER trg_enforce_membership_field_permissions
  BEFORE UPDATE ON memberships_crmecoup
  FOR EACH ROW EXECUTE FUNCTION enforce_membership_field_permissions();

COMMENT ON FUNCTION enforce_membership_field_permissions() IS
  'Trigger BEFORE UPDATE em memberships_crmecoup. Bloqueia self-update de is_attendant, max_concurrent_chats, attendant_channels e role quando o usuario nao e admin/owner da org.';

-- =====================================================
-- SECAO 8: Verificacao Final (Post-checks)
-- =====================================================

DO $$
DECLARE v_count INT;
BEGIN
  -- Verifica colunas em memberships_crmecoup
  SELECT COUNT(*) INTO v_count FROM information_schema.columns
   WHERE table_name = 'memberships_crmecoup'
     AND column_name IN ('is_attendant','max_concurrent_chats','is_available','last_assigned_at','attendant_channels');
  IF v_count <> 5 THEN
    RAISE EXCEPTION 'Post-check FALHOU: memberships cols: % de 5 esperadas', v_count;
  END IF;

  -- Verifica colunas em organizations_crmecoup
  SELECT COUNT(*) INTO v_count FROM information_schema.columns
   WHERE table_name = 'organizations_crmecoup'
     AND column_name IN ('auto_assign_enabled','auto_assign_strategy','auto_assign_fallback','assign_transition_message','business_hours_config','stale_reassign_minutes');
  IF v_count <> 6 THEN
    RAISE EXCEPTION 'Post-check FALHOU: orgs cols: % de 6 esperadas', v_count;
  END IF;

  -- Verifica colunas em conversations_crmecoup
  SELECT COUNT(*) INTO v_count FROM information_schema.columns
   WHERE table_name = 'conversations_crmecoup'
     AND column_name IN ('last_message_from','last_attendant_message_at','first_attendant_message_at','outside_hours_replied_at','temporarily_ai_due_to_no_attendant');
  IF v_count <> 5 THEN
    RAISE EXCEPTION 'Post-check FALHOU: conversations cols: % de 5 esperadas', v_count;
  END IF;

  -- Verifica tabela assignment_log_crmecoup
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = 'assignment_log_crmecoup'
  ) THEN
    RAISE EXCEPTION 'Post-check FALHOU: tabela assignment_log_crmecoup ausente';
  END IF;

  -- Verifica funcoes criadas
  SELECT COUNT(*) INTO v_count FROM pg_proc
   WHERE proname IN ('assign_next_attendant','is_within_business_hours','return_to_ai','mark_first_attendant_message');
  IF v_count <> 4 THEN
    RAISE EXCEPTION 'Post-check FALHOU: funcoes: % de 4 esperadas', v_count;
  END IF;

  -- Verifica indices criados
  SELECT COUNT(*) INTO v_count FROM pg_indexes
   WHERE indexname IN ('idx_attendants_available','idx_conversations_queue','idx_conversations_stale_reassign','idx_assignment_log_org_assigned_at');
  IF v_count <> 4 THEN
    RAISE EXCEPTION 'Post-check FALHOU: indices: % de 4 esperadas (encontrados: %)', v_count, v_count;
  END IF;

  RAISE NOTICE 'Post-check 30-01 OK: colunas, tabela, funcoes e indices verificados com sucesso.';
END $$;

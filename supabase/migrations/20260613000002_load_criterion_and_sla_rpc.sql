-- Fase 66-01 bugs 5 + 1/7:
-- Bloco A: assign_next_attendant com criterio de carga corrigido
-- Bloco B: v_attendant_workload com criterio de carga corrigido
-- Bloco C: RPC get_sla_metrics (agregacao server-side)
--
-- DECISAO (criterio de carga, bug 5): carga = conversas com assignee_id do
-- atendente E status IN ('open','assigned','pending'). Exclui closed/resolved
-- (encerradas) e snoozed (adiadas nao demandam atencao imediata).
-- Mesmo criterio nos 3 pontos: assign_next_attendant, v_attendant_workload
-- e useAttendanceSettings (66-02).

-- ==========================================================================
-- BLOCO A: assign_next_attendant (carga: open|assigned|pending)
-- ==========================================================================
CREATE OR REPLACE FUNCTION public.assign_next_attendant(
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
  v_contact_phone_digits TEXT;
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

  -- Fase 41-02: telefone do contato (so digitos) pra excluir self-contact do pool
  SELECT regexp_replace(COALESCE(ct.phone, ''), '\D', '', 'g')
    INTO v_contact_phone_digits
    FROM conversations_crmecoup c
    JOIN contacts_crmecoup ct ON ct.id = c.contact_id
   WHERE c.id = p_conversation_id;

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
        AND c.status IN ('open', 'assigned', 'pending')
    ) cl ON true
    -- Fase 41-02: telefone do user via profile (preferencia) + auth.users (fallback)
    LEFT JOIN LATERAL (
      SELECT regexp_replace(
               COALESCE(NULLIF(p.telefone, ''), u.phone, ''),
               '\D', '', 'g'
             ) AS digits
        FROM auth.users u
        LEFT JOIN profiles_crmecoup p
               ON p.user_id = u.id AND p.org_id = m.org_id
       WHERE u.id = m.user_id
       LIMIT 1
    ) up ON true
    WHERE m.org_id = p_org_id
      AND m.is_attendant = true
      AND m.is_available = true
      AND cl.cnt < m.max_concurrent_chats
      AND (
        m.attendant_channels = '{}'
        OR p_channel IS NULL
        OR p_channel = ANY(m.attendant_channels)
      )
      -- Fase 41-02: exclui self-contact (match por sufixo de 10 digitos se ambos preenchidos)
      AND (
        v_contact_phone_digits IS NULL
        OR v_contact_phone_digits = ''
        OR up.digits IS NULL
        OR up.digits = ''
        OR length(v_contact_phone_digits) < 10
        OR length(up.digits) < 10
        OR right(v_contact_phone_digits, 10) <> right(up.digits, 10)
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

COMMENT ON FUNCTION public.assign_next_attendant(UUID, UUID, TEXT, TEXT) IS
  'Atribui conversa ao proximo atendente conforme estrategia da org. Race-safe via advisory lock + FOR UPDATE SKIP LOCKED. Fase 41-02: exclui atendentes cujo telefone bate com o telefone do contato. Fase 66-01: carga = status IN (open,assigned,pending). Retorna user_id atribuido ou NULL se fallback aplicado.';

-- ==========================================================================
-- BLOCO B: v_attendant_workload (carga: open|assigned|pending)
-- Mesma lista e ordem de colunas da view anterior (preserva rowtype de
-- get_attendant_workload que retorna SETOF v_attendant_workload).
-- ==========================================================================
CREATE OR REPLACE VIEW public.v_attendant_workload AS
 SELECT m.id AS membership_id,
    m.org_id,
    m.user_id,
    m.is_available,
    m.max_concurrent_chats,
    m.last_assigned_at,
    m.attendant_channels,
    COALESCE(load.cnt, 0::bigint) AS current_load,
    COALESCE(today.cnt, 0::bigint) AS conversations_today,
    today.avg_response_time_seconds AS avg_response_time_today_seconds
   FROM memberships_crmecoup m
     LEFT JOIN LATERAL ( SELECT count(*) AS cnt
           FROM conversations_crmecoup c
          WHERE c.org_id = m.org_id
            AND c.assignee_id = m.user_id
            AND c.status IN ('open', 'assigned', 'pending')) load ON true
     LEFT JOIN LATERAL ( SELECT count(*) AS cnt,
            avg(EXTRACT(epoch FROM c.first_attendant_message_at - c.handed_over_at)) FILTER (WHERE c.first_attendant_message_at IS NOT NULL AND c.handed_over_at IS NOT NULL) AS avg_response_time_seconds
           FROM conversations_crmecoup c
          WHERE c.org_id = m.org_id AND c.assignee_id = m.user_id AND date(c.created_at) = CURRENT_DATE) today ON true
  WHERE m.is_attendant = true;

COMMENT ON VIEW public.v_attendant_workload IS
  'Carga por atendente. current_load = conversas com status IN (open,assigned,pending). Fase 66-01 bug 5.';

-- ==========================================================================
-- BLOCO C: RPC get_sla_metrics (agregacao server-side)
-- SECURITY INVOKER: RLS de conversations_crmecoup se aplica ao caller.
-- Caller de org diferente recebe 0 linhas (RLS filtra tudo).
-- Com 0 conversas o GROUP BY retorna 0 linhas (hook trata data[0] ?? empty).
-- ==========================================================================
CREATE OR REPLACE FUNCTION public.get_sla_metrics(
  p_org_id uuid,
  p_since timestamptz,
  p_until timestamptz,
  p_assignee_id uuid DEFAULT NULL,
  p_channel_id uuid DEFAULT NULL
)
RETURNS TABLE (
  total_conversations bigint,
  avg_first_response_minutes numeric,
  median_first_response_minutes numeric,
  p90_first_response_minutes numeric,
  avg_resolution_minutes numeric,
  sla_first_response_met_pct numeric,
  sla_resolution_met_pct numeric,
  conversations_waiting_now bigint,
  conversations_breached_now bigint
)
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  WITH cfg AS (
    SELECT COALESCE(MAX(first_response_breach_minutes), 60) AS fr_breach,
           COALESCE(MAX(resolution_breach_minutes), 480) AS res_breach
    FROM conversation_sla_config_crmecoup WHERE org_id = p_org_id
  ), conv AS (
    SELECT c.created_at, c.first_reply_at, c.resolved_at, c.waiting_since,
      EXTRACT(EPOCH FROM (c.first_reply_at - c.created_at))/60.0 AS fr_min,
      EXTRACT(EPOCH FROM (c.resolved_at - c.created_at))/60.0 AS res_min
    FROM conversations_crmecoup c
    WHERE c.org_id = p_org_id
      AND c.created_at >= p_since AND c.created_at <= p_until
      AND (p_assignee_id IS NULL OR c.assignee_id = p_assignee_id)
      AND (p_channel_id IS NULL OR c.channel_id = p_channel_id)
  )
  SELECT
    COUNT(*),
    AVG(fr_min) FILTER (WHERE fr_min >= 0),
    PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY fr_min) FILTER (WHERE fr_min >= 0),
    PERCENTILE_CONT(0.9) WITHIN GROUP (ORDER BY fr_min) FILTER (WHERE fr_min >= 0),
    AVG(res_min) FILTER (WHERE res_min >= 0),
    (COUNT(*) FILTER (WHERE fr_min >= 0 AND fr_min <= cfg.fr_breach))::numeric * 100
      / NULLIF(COUNT(*) FILTER (WHERE fr_min >= 0), 0),
    (COUNT(*) FILTER (WHERE res_min >= 0 AND res_min <= cfg.res_breach))::numeric * 100
      / NULLIF(COUNT(*) FILTER (WHERE res_min >= 0), 0),
    COUNT(*) FILTER (WHERE waiting_since IS NOT NULL),
    COUNT(*) FILTER (WHERE waiting_since IS NOT NULL
      AND EXTRACT(EPOCH FROM (NOW() - waiting_since))/60.0 >= cfg.fr_breach)
  FROM conv, cfg
  GROUP BY cfg.fr_breach, cfg.res_breach;
$$;

GRANT EXECUTE ON FUNCTION public.get_sla_metrics(uuid, timestamptz, timestamptz, uuid, uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.get_sla_metrics(uuid, timestamptz, timestamptz, uuid, uuid) FROM anon, public;

COMMENT ON FUNCTION public.get_sla_metrics(uuid, timestamptz, timestamptz, uuid, uuid) IS
  'Agregados de SLA por org/periodo. SECURITY INVOKER: RLS de conversations_crmecoup se aplica (cross-org retorna 0 linhas). Fase 66-01 bugs 1/7.';

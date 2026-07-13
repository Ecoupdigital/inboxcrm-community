-- SECURITY: caller-auth + org-consistency em assign_next_attendant (cross-org/churn).
--
-- A função é SECURITY DEFINER (bypassa RLS) e EXECUTE estava concedido a anon E authenticated.
-- O frontend a chama legitimamente (UnavailableConfirmDialog: atendente marca indisponível e
-- reatribui SUAS conversas). MAS não validava nada: um usuário qualquer (ou anon) chamava com
-- p_org_id/p_conversation_id ARBITRÁRIOS → `UPDATE conversations SET assignee_id = <atendente de
-- p_org_id>` numa conversa de OUTRA org (cross-org assign + corrompe assignee), e churn de
-- atribuição/workload em qualquer org (assignment_log spam, last_assigned_at).
--
-- Fix: (1) guard de caller — usuário precisa ter acesso à org (service role tem auth.uid() NULL →
-- bypass, p/ o auto-assign via webhook); (2) org-consistency caller-agnóstica — a conversa DEVE
-- pertencer a p_org_id. O fluxo legítimo passa (atendente tem acesso à própria org + a conversa é
-- dele). (3) REVOKE EXECUTE de anon (UI é sempre autenticada). Recriada verbatim + guard no topo.

CREATE OR REPLACE FUNCTION public.assign_next_attendant(p_org_id uuid, p_conversation_id uuid, p_channel text DEFAULT NULL::text, p_reason text DEFAULT 'handoff_from_ai'::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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

  -- SEC (caller-auth + org-consistency) — ver cabeçalho desta migration.
  IF auth.uid() IS NOT NULL AND NOT user_has_org_access_crmecoup(auth.uid(), p_org_id) THEN
    RAISE EXCEPTION 'forbidden: no access to org' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM conversations_crmecoup WHERE id = p_conversation_id AND org_id = p_org_id) THEN
    RAISE EXCEPTION 'forbidden: conversation does not belong to org' USING ERRCODE = '42501';
  END IF;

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
$function$;


-- anon tem EXECUTE via PUBLIC (default Postgres) E auth.uid() NULL → bypassaria o guard
-- junto com service_role. Remove PUBLIC e concede só a authenticated (frontend) + service_role (edge).
REVOKE EXECUTE ON FUNCTION public.assign_next_attendant(uuid, uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.assign_next_attendant(uuid, uuid, text, text) TO authenticated, service_role;

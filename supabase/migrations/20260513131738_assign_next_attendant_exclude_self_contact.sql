-- =====================================================
-- Fase 41-02: assign_next_attendant exclude self-contact
-- =====================================================
-- Cenario real: Jonathan testa o proprio sistema com seu celular pessoal.
-- O contact criado tem mesmo telefone do user (profiles_crmecoup.telefone)
-- e o auto-assign atribuia o proprio Jonathan como atendente da conversa
-- dele mesmo. Precisamos excluir do pool atendentes cujo telefone bate
-- com o telefone do contato da conversa.
--
-- Fonte do telefone do usuario: profiles_crmecoup.telefone (texto livre)
-- com fallback para auth.users.phone (geralmente vazio aqui).
-- Normalizacao: regexp_replace(phone, '\D', '', 'g') para comparar
-- so digitos (contacts_crmecoup.phone ja eh so digitos).
-- Match por sufixo (ultimos 10 digitos) pra ignorar prefixos de pais/ddd
-- divergentes entre profile e contact.
-- =====================================================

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
        AND c.status = 'open'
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

COMMENT ON FUNCTION assign_next_attendant(UUID, UUID, TEXT, TEXT) IS
  'Atribui conversa ao proximo atendente conforme estrategia da org. Race-safe via advisory lock + FOR UPDATE SKIP LOCKED. Fase 41-02: exclui atendentes cujo telefone (profiles_crmecoup.telefone ou auth.users.phone, normalizado pra so digitos, match por sufixo de 10 digitos) bate com o telefone do contato da conversa (self-contact). Retorna user_id atribuido ou NULL se fallback aplicado.';

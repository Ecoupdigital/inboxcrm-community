-- =====================================================
-- TESTE DO SISTEMA DE AUTOMAÇÕES
-- Migration: 20250122000005_test_automation_trigger.sql
-- Description: Script para testar se o sistema de triggers está funcionando
-- =====================================================

-- =====================================================
-- 1. VERIFICAR TRIGGERS INSTALADOS
-- =====================================================

-- Ver todos os triggers relacionados a automações
SELECT
  trigger_name,
  event_object_table,
  action_timing,
  event_manipulation
FROM information_schema.triggers
WHERE trigger_name LIKE '%automation%'
ORDER BY event_object_table, trigger_name;

-- =====================================================
-- 2. VERIFICAR FUNÇÕES INSTALADAS
-- =====================================================

SELECT
  routine_name,
  routine_type
FROM information_schema.routines
WHERE routine_name LIKE '%automation%'
  AND routine_schema = 'public'
ORDER BY routine_name;

-- =====================================================
-- 3. FUNÇÃO DE TESTE: Disparar automação manualmente
-- =====================================================

CREATE OR REPLACE FUNCTION test_automation_trigger(
  p_org_id UUID,
  p_message_body TEXT DEFAULT 'Teste de mensagem'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_contact_id UUID;
  v_channel_id UUID;
  v_message_id UUID;
  v_conversation_id UUID;
  v_executions_before INTEGER;
  v_executions_after INTEGER;
  v_result JSONB;
BEGIN
  -- Contar execuções antes
  SELECT COUNT(*) INTO v_executions_before
  FROM automation_executions_crmecoup
  WHERE org_id = p_org_id;

  -- Buscar ou criar contato de teste
  SELECT id INTO v_contact_id
  FROM contacts_crmecoup
  WHERE org_id = p_org_id
    AND name = 'Teste Automação'
  LIMIT 1;

  IF v_contact_id IS NULL THEN
    INSERT INTO contacts_crmecoup (org_id, name, phone, email)
    VALUES (p_org_id, 'Teste Automação', '+5511999999999', 'teste@automacao.com')
    RETURNING id INTO v_contact_id;
  END IF;

  -- Buscar primeiro canal disponível
  SELECT id INTO v_channel_id
  FROM channels_crmecoup
  WHERE org_id = p_org_id
    AND is_active = true
  LIMIT 1;

  IF v_channel_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Nenhum canal ativo encontrado para esta organização'
    );
  END IF;

  -- Buscar ou criar conversação
  SELECT id INTO v_conversation_id
  FROM conversations_crmecoup
  WHERE org_id = p_org_id
    AND contact_id = v_contact_id
    AND channel_id = v_channel_id
  LIMIT 1;

  IF v_conversation_id IS NULL THEN
    INSERT INTO conversations_crmecoup (org_id, contact_id, channel_id, status)
    VALUES (p_org_id, v_contact_id, v_channel_id, 'open')
    RETURNING id INTO v_conversation_id;
  END IF;

  -- Criar mensagem de teste (isso deve disparar o trigger)
  INSERT INTO messages_crmecoup (
    org_id,
    conversation_id,
    contact_id,
    channel_id,
    direction,
    body,
    status
  ) VALUES (
    p_org_id,
    v_conversation_id,
    v_contact_id,
    v_channel_id,
    'in', -- Importante: 'in' para mensagem recebida
    p_message_body,
    'received'
  )
  RETURNING id INTO v_message_id;

  -- Aguardar um pouco para o trigger processar
  PERFORM pg_sleep(1);

  -- Contar execuções depois
  SELECT COUNT(*) INTO v_executions_after
  FROM automation_executions_crmecoup
  WHERE org_id = p_org_id;

  -- Buscar execuções criadas
  SELECT jsonb_agg(
    jsonb_build_object(
      'execution_id', id,
      'automation_id', automation_id,
      'status', status,
      'trigger_data', trigger_data,
      'created_at', started_at
    )
  ) INTO v_result
  FROM automation_executions_crmecoup
  WHERE org_id = p_org_id
    AND started_at >= NOW() - INTERVAL '5 seconds';

  RETURN jsonb_build_object(
    'success', true,
    'message_id', v_message_id,
    'contact_id', v_contact_id,
    'channel_id', v_channel_id,
    'executions_before', v_executions_before,
    'executions_after', v_executions_after,
    'new_executions', v_executions_after - v_executions_before,
    'executions_created', COALESCE(v_result, '[]'::jsonb)
  );
END;
$$;

-- =====================================================
-- 4. FUNÇÃO HELPER: Ver status das automações
-- =====================================================

CREATE OR REPLACE FUNCTION get_automation_status(p_org_id UUID)
RETURNS TABLE (
  automation_id UUID,
  automation_name TEXT,
  trigger_type TEXT,
  is_active BOOLEAN,
  total_executions BIGINT,
  pending_executions BIGINT,
  running_executions BIGINT,
  completed_executions BIGINT,
  failed_executions BIGINT
)
LANGUAGE SQL
AS $$
  SELECT
    a.id AS automation_id,
    a.name AS automation_name,
    a.trigger_type,
    a.is_active,
    COUNT(e.id) AS total_executions,
    COUNT(e.id) FILTER (WHERE e.status = 'pending') AS pending_executions,
    COUNT(e.id) FILTER (WHERE e.status = 'running') AS running_executions,
    COUNT(e.id) FILTER (WHERE e.status = 'completed') AS completed_executions,
    COUNT(e.id) FILTER (WHERE e.status = 'failed') AS failed_executions
  FROM automations_crmecoup a
  LEFT JOIN automation_executions_crmecoup e ON e.automation_id = a.id
  WHERE a.org_id = p_org_id
  GROUP BY a.id, a.name, a.trigger_type, a.is_active
  ORDER BY a.created_at DESC;
$$;

-- =====================================================
-- 5. COMENTÁRIOS E EXEMPLOS DE USO
-- =====================================================

COMMENT ON FUNCTION test_automation_trigger IS
  'Cria uma mensagem de teste para disparar automações com trigger "new_message"';

COMMENT ON FUNCTION get_automation_status IS
  'Retorna status de todas as automações de uma organização';

-- Exemplos de uso:
--
-- 1. Testar trigger para uma organização:
-- SELECT test_automation_trigger('seu-org-id-aqui', 'Olá, esta é uma mensagem de teste!');
--
-- 2. Ver status das automações:
-- SELECT * FROM get_automation_status('seu-org-id-aqui');
--
-- 3. Ver execuções pendentes:
-- SELECT id, automation_id, status, trigger_data, started_at
-- FROM automation_executions_crmecoup
-- WHERE org_id = 'seu-org-id-aqui'
-- ORDER BY started_at DESC
-- LIMIT 10;
--
-- 4. Processar fila manualmente:
-- SELECT process_automation_queue_via_http();

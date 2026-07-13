-- =====================================================
-- DEBUG: DIAGNOSTICAR POR QUE TRIGGER NÃO ESTÁ FUNCIONANDO
-- Migration: 20250122000007_debug_automation_triggers.sql
-- =====================================================

-- =====================================================
-- 1. VERIFICAR SE TRIGGERS ESTÃO INSTALADOS
-- =====================================================

DO $$
BEGIN
  RAISE NOTICE '========================================';
  RAISE NOTICE '1. VERIFICANDO TRIGGERS INSTALADOS';
  RAISE NOTICE '========================================';
END $$;

SELECT
  trigger_name,
  event_object_table,
  action_timing,
  event_manipulation,
  action_statement
FROM information_schema.triggers
WHERE trigger_name LIKE '%automation%'
ORDER BY event_object_table, trigger_name;

-- =====================================================
-- 2. VERIFICAR SE FUNÇÃO DO TRIGGER EXISTE
-- =====================================================

DO $$
BEGIN
  RAISE NOTICE '========================================';
  RAISE NOTICE '2. VERIFICANDO FUNÇÕES DO TRIGGER';
  RAISE NOTICE '========================================';
END $$;

SELECT
  routine_name,
  routine_type
FROM information_schema.routines
WHERE routine_name IN (
  'trigger_automation_on_new_message',
  'trigger_automation',
  'execute_automation_immediately',
  'call_automation_executor_simple'
)
ORDER BY routine_name;

-- =====================================================
-- 3. TESTAR TRIGGER MANUALMENTE
-- =====================================================

CREATE OR REPLACE FUNCTION test_trigger_step_by_step(p_org_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_result JSONB := '{}'::JSONB;
  v_contact_id UUID;
  v_channel_id UUID;
  v_conversation_id UUID;
  v_message_id UUID;
  v_automations_count INTEGER;
  v_executions_before INTEGER;
  v_executions_after INTEGER;
BEGIN
  RAISE NOTICE '========================================';
  RAISE NOTICE '3. TESTANDO TRIGGER PASSO A PASSO';
  RAISE NOTICE 'Org ID: %', p_org_id;
  RAISE NOTICE '========================================';

  -- Passo 1: Verificar se existem automações ativas
  RAISE NOTICE '';
  RAISE NOTICE '--- PASSO 1: Verificar automações ativas ---';

  SELECT COUNT(*) INTO v_automations_count
  FROM automations_crmecoup
  WHERE org_id = p_org_id
    AND trigger_type = 'new_message'
    AND is_active = true;

  RAISE NOTICE 'Automações ativas com trigger "new_message": %', v_automations_count;

  v_result := jsonb_set(v_result, '{automations_active}', to_jsonb(v_automations_count));

  IF v_automations_count = 0 THEN
    RAISE NOTICE '⚠️  PROBLEMA: Nenhuma automação ativa encontrada!';
    RAISE NOTICE 'Verifique:';
    RAISE NOTICE '1. A automação está com is_active = true?';
    RAISE NOTICE '2. O trigger_type está como "new_message"?';
    RETURN v_result || jsonb_build_object('error', 'Nenhuma automação ativa');
  END IF;

  -- Passo 2: Buscar ou criar contato de teste
  RAISE NOTICE '';
  RAISE NOTICE '--- PASSO 2: Preparar contato de teste ---';

  SELECT id INTO v_contact_id
  FROM contacts_crmecoup
  WHERE org_id = p_org_id
  LIMIT 1;

  IF v_contact_id IS NULL THEN
    INSERT INTO contacts_crmecoup (org_id, name, phone)
    VALUES (p_org_id, 'Teste Trigger', '+5511999999999')
    RETURNING id INTO v_contact_id;
    RAISE NOTICE 'Contato criado: %', v_contact_id;
  ELSE
    RAISE NOTICE 'Contato encontrado: %', v_contact_id;
  END IF;

  v_result := jsonb_set(v_result, '{contact_id}', to_jsonb(v_contact_id));

  -- Passo 3: Buscar canal ativo
  RAISE NOTICE '';
  RAISE NOTICE '--- PASSO 3: Buscar canal ativo ---';

  SELECT id INTO v_channel_id
  FROM channels_crmecoup
  WHERE org_id = p_org_id
    AND is_active = true
  LIMIT 1;

  IF v_channel_id IS NULL THEN
    RAISE NOTICE '⚠️  PROBLEMA: Nenhum canal ativo encontrado!';
    RETURN v_result || jsonb_build_object('error', 'Nenhum canal ativo');
  END IF;

  RAISE NOTICE 'Canal encontrado: %', v_channel_id;
  v_result := jsonb_set(v_result, '{channel_id}', to_jsonb(v_channel_id));

  -- Passo 4: Criar ou buscar conversação
  RAISE NOTICE '';
  RAISE NOTICE '--- PASSO 4: Preparar conversação ---';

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
    RAISE NOTICE 'Conversação criada: %', v_conversation_id;
  ELSE
    RAISE NOTICE 'Conversação encontrada: %', v_conversation_id;
  END IF;

  v_result := jsonb_set(v_result, '{conversation_id}', to_jsonb(v_conversation_id));

  -- Passo 5: Contar execuções ANTES
  RAISE NOTICE '';
  RAISE NOTICE '--- PASSO 5: Contar execuções ANTES ---';

  SELECT COUNT(*) INTO v_executions_before
  FROM automation_executions_crmecoup
  WHERE org_id = p_org_id;

  RAISE NOTICE 'Execuções antes: %', v_executions_before;
  v_result := jsonb_set(v_result, '{executions_before}', to_jsonb(v_executions_before));

  -- Passo 6: INSERIR MENSAGEM (isso deve disparar o trigger!)
  RAISE NOTICE '';
  RAISE NOTICE '--- PASSO 6: INSERIR MENSAGEM (DISPARAR TRIGGER) ---';
  RAISE NOTICE 'Inserindo mensagem com direction = "in"...';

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
    'in', -- IMPORTANTE: mensagem recebida
    'TESTE AUTOMAÇÃO - ' || NOW()::TEXT,
    'received'
  )
  RETURNING id INTO v_message_id;

  RAISE NOTICE '✅ Mensagem inserida: %', v_message_id;
  v_result := jsonb_set(v_result, '{message_id}', to_jsonb(v_message_id));

  -- Aguardar um pouco para o trigger processar
  PERFORM pg_sleep(2);

  -- Passo 7: Contar execuções DEPOIS
  RAISE NOTICE '';
  RAISE NOTICE '--- PASSO 7: Verificar se EXECUÇÕES foram criadas ---';

  SELECT COUNT(*) INTO v_executions_after
  FROM automation_executions_crmecoup
  WHERE org_id = p_org_id;

  RAISE NOTICE 'Execuções depois: %', v_executions_after;
  RAISE NOTICE 'Diferença: % execuções', (v_executions_after - v_executions_before);

  v_result := jsonb_set(v_result, '{executions_after}', to_jsonb(v_executions_after));
  v_result := jsonb_set(v_result, '{new_executions}', to_jsonb(v_executions_after - v_executions_before));

  IF (v_executions_after - v_executions_before) = 0 THEN
    RAISE NOTICE '';
    RAISE NOTICE '❌ PROBLEMA IDENTIFICADO:';
    RAISE NOTICE 'O trigger NÃO criou execuções!';
    RAISE NOTICE '';
    RAISE NOTICE 'Verificando logs do PostgreSQL...';

    -- Tentar chamar trigger manualmente para ver o erro
    RAISE NOTICE '';
    RAISE NOTICE '--- Chamando trigger_automation manualmente ---';

    DECLARE
      v_trigger_result RECORD;
    BEGIN
      FOR v_trigger_result IN
        SELECT * FROM trigger_automation(
          'new_message',
          p_org_id,
          jsonb_build_object('message_id', v_message_id, 'body', 'teste'),
          jsonb_build_object('message', jsonb_build_object('id', v_message_id))
        )
      LOOP
        RAISE NOTICE 'Automation ID: %, Execution ID: %',
          v_trigger_result.automation_id,
          v_trigger_result.execution_id;
      END LOOP;
    EXCEPTION
      WHEN OTHERS THEN
        RAISE NOTICE '❌ ERRO ao chamar trigger_automation: %', SQLERRM;
        v_result := jsonb_set(v_result, '{trigger_error}', to_jsonb(SQLERRM));
    END;

  ELSE
    RAISE NOTICE '';
    RAISE NOTICE '✅ SUCESSO! % execução(ões) criada(s)', (v_executions_after - v_executions_before);

    -- Ver detalhes das execuções criadas
    RAISE NOTICE '';
    RAISE NOTICE '--- Detalhes das execuções criadas ---';

    DECLARE
      v_execution RECORD;
    BEGIN
      FOR v_execution IN
        SELECT
          e.id,
          e.status,
          e.error_message,
          a.name as automation_name
        FROM automation_executions_crmecoup e
        JOIN automations_crmecoup a ON a.id = e.automation_id
        WHERE e.org_id = p_org_id
        ORDER BY e.started_at DESC
        LIMIT 5
      LOOP
        RAISE NOTICE 'Execution: % | Status: % | Automation: %',
          v_execution.id,
          v_execution.status,
          v_execution.automation_name;

        IF v_execution.error_message IS NOT NULL THEN
          RAISE NOTICE '  Error: %', v_execution.error_message;
        END IF;
      END LOOP;
    END;
  END IF;

  RAISE NOTICE '';
  RAISE NOTICE '========================================';
  RAISE NOTICE 'TESTE CONCLUÍDO';
  RAISE NOTICE '========================================';

  RETURN v_result;
END;
$$;

-- =====================================================
-- 4. VERIFICAR LOGS DE EDGE FUNCTIONS (pg_net)
-- =====================================================

CREATE OR REPLACE FUNCTION check_pg_net_requests()
RETURNS TABLE(
  id BIGINT,
  created TIMESTAMPTZ,
  url TEXT,
  status_code INTEGER,
  error_msg TEXT
)
LANGUAGE SQL
AS $$
  SELECT
    id,
    created,
    url,
    status_code,
    error_msg
  FROM net._http_response
  ORDER BY created DESC
  LIMIT 20;
$$;

-- =====================================================
-- 5. FUNÇÃO PARA VER STATUS COMPLETO
-- =====================================================

CREATE OR REPLACE FUNCTION automation_diagnostic_report(p_org_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_report JSONB := '{}'::JSONB;
  v_count INTEGER;
BEGIN
  -- Automações
  SELECT COUNT(*) INTO v_count
  FROM automations_crmecoup
  WHERE org_id = p_org_id AND trigger_type = 'new_message';

  v_report := jsonb_set(v_report, '{automations_total}', to_jsonb(v_count));

  SELECT COUNT(*) INTO v_count
  FROM automations_crmecoup
  WHERE org_id = p_org_id AND trigger_type = 'new_message' AND is_active = true;

  v_report := jsonb_set(v_report, '{automations_active}', to_jsonb(v_count));

  -- Execuções
  SELECT COUNT(*) INTO v_count
  FROM automation_executions_crmecoup
  WHERE org_id = p_org_id;

  v_report := jsonb_set(v_report, '{executions_total}', to_jsonb(v_count));

  SELECT COUNT(*) INTO v_count
  FROM automation_executions_crmecoup
  WHERE org_id = p_org_id AND status = 'pending';

  v_report := jsonb_set(v_report, '{executions_pending}', to_jsonb(v_count));

  SELECT COUNT(*) INTO v_count
  FROM automation_executions_crmecoup
  WHERE org_id = p_org_id AND status = 'failed';

  v_report := jsonb_set(v_report, '{executions_failed}', to_jsonb(v_count));

  -- Triggers
  SELECT COUNT(*) INTO v_count
  FROM information_schema.triggers
  WHERE trigger_name = 'automation_trigger_new_message';

  v_report := jsonb_set(v_report, '{trigger_installed}', to_jsonb(v_count > 0));

  -- Funções
  SELECT COUNT(*) INTO v_count
  FROM information_schema.routines
  WHERE routine_name = 'execute_automation_immediately';

  v_report := jsonb_set(v_report, '{function_immediate_exists}', to_jsonb(v_count > 0));

  RETURN v_report;
END;
$$;

-- =====================================================
-- INSTRUÇÕES DE USO
-- =====================================================

COMMENT ON FUNCTION test_trigger_step_by_step IS
  'Testa o trigger de automação passo a passo, mostrando logs detalhados';

COMMENT ON FUNCTION automation_diagnostic_report IS
  'Gera relatório de diagnóstico do sistema de automações';

COMMENT ON FUNCTION check_pg_net_requests IS
  'Ver últimas requisições HTTP feitas pelo pg_net (chamadas para Edge Functions)';

/*

COMO USAR:

1. Ver relatório rápido de diagnóstico:
   SELECT * FROM automation_diagnostic_report('SEU-ORG-ID');

2. Testar trigger completo com logs detalhados:
   SELECT test_trigger_step_by_step('SEU-ORG-ID');

3. Ver requisições HTTP recentes (chamadas para automation-executor):
   SELECT * FROM check_pg_net_requests();

4. Ver execuções recentes:
   SELECT * FROM get_recent_executions('SEU-ORG-ID', 10);

5. Ver automações:
   SELECT id, name, trigger_type, is_active, execution_count
   FROM automations_crmecoup
   WHERE org_id = 'SEU-ORG-ID';

*/

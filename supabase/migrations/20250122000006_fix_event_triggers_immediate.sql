-- =====================================================
-- FIX: TRIGGERS DE EVENTO EXECUTAM IMEDIATAMENTE
-- Migration: 20250122000006_fix_event_triggers_immediate.sql
-- Description: Separa lógica de triggers de evento (imediatos) vs agendados (cron)
-- =====================================================

-- =====================================================
-- PROBLEMA IDENTIFICADO:
-- - Triggers de EVENTO (new_message, deal_stage_change, etc) devem executar IMEDIATAMENTE
-- - Triggers AGENDADOS (scheduled) devem executar via CRON a cada minuto
-- - Atualmente todos usam pg_notify que depende de worker externo
-- =====================================================

-- =====================================================
-- SOLUÇÃO:
-- 1. Triggers de evento → Chamam automation-executor DIRETAMENTE via HTTP (sem fila)
-- 2. Triggers agendados → Continuam usando cron (já está funcionando)
-- =====================================================

-- =====================================================
-- 1. FUNÇÃO PARA EXECUTAR AUTOMAÇÃO IMEDIATAMENTE
-- =====================================================
CREATE OR REPLACE FUNCTION execute_automation_immediately(
  p_automation_id UUID,
  p_org_id UUID,
  p_trigger_data JSONB,
  p_context JSONB DEFAULT '{}'::JSONB
)
RETURNS UUID -- Retorna execution_id
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_execution_id UUID;
  v_request_id BIGINT;
BEGIN
  -- Criar registro de execução
  INSERT INTO automation_executions_crmecoup (
    automation_id,
    org_id,
    trigger_data,
    context_data,
    status
  ) VALUES (
    p_automation_id,
    p_org_id,
    p_trigger_data,
    p_context,
    'pending'
  )
  RETURNING id INTO v_execution_id;

  RAISE NOTICE '[execute_automation_immediately] Created execution % for automation %',
    v_execution_id, p_automation_id;

  -- Chamar automation-executor via HTTP IMEDIATAMENTE
  BEGIN
    v_request_id := call_automation_executor_simple(
      p_automation_id,
      v_execution_id,
      p_trigger_data,
      p_context
    );

    IF v_request_id IS NOT NULL THEN
      RAISE NOTICE '[execute_automation_immediately] HTTP request % queued for immediate execution',
        v_request_id;
    ELSE
      RAISE WARNING '[execute_automation_immediately] HTTP request returned NULL';
    END IF;
  EXCEPTION
    WHEN OTHERS THEN
      RAISE WARNING '[execute_automation_immediately] Error calling executor: %', SQLERRM;

      -- Marcar como failed se não conseguiu chamar
      UPDATE automation_executions_crmecoup
      SET status = 'failed',
          error_message = 'Failed to trigger executor: ' || SQLERRM,
          completed_at = NOW()
      WHERE id = v_execution_id;
  END;

  RETURN v_execution_id;
END;
$$;

-- =====================================================
-- 2. ATUALIZAR FUNÇÃO trigger_automation PARA USAR EXECUÇÃO IMEDIATA
-- =====================================================
CREATE OR REPLACE FUNCTION trigger_automation(
  p_trigger_type TEXT,
  p_org_id UUID,
  p_trigger_data JSONB,
  p_context JSONB DEFAULT '{}'::JSONB
)
RETURNS TABLE(automation_id UUID, execution_id UUID)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_automation RECORD;
  v_execution_id UUID;
BEGIN
  RAISE NOTICE '[trigger_automation] Trigger type: %, Org: %', p_trigger_type, p_org_id;

  -- Buscar automações ativas com o trigger type
  FOR v_automation IN
    SELECT id, name
    FROM automations_crmecoup
    WHERE org_id = p_org_id
      AND trigger_type = p_trigger_type
      AND is_active = true
  LOOP
    RAISE NOTICE '[trigger_automation] Found automation: % (%)', v_automation.id, v_automation.name;

    -- Executar IMEDIATAMENTE (não usar fila)
    v_execution_id := execute_automation_immediately(
      v_automation.id,
      p_org_id,
      p_trigger_data,
      p_context
    );

    -- Retornar IDs
    automation_id := v_automation.id;
    execution_id := v_execution_id;
    RETURN NEXT;
  END LOOP;

  IF NOT FOUND THEN
    RAISE NOTICE '[trigger_automation] No active automations found for trigger type: %', p_trigger_type;
  END IF;
END;
$$;

-- =====================================================
-- 3. REMOVER TRIGGER DESNECESSÁRIO DA MIGRATION ANTERIOR
-- =====================================================
-- A migration 20250122000004 criou um trigger que tenta processar
-- TODAS as execuções imediatamente, mas isso entra em conflito
DROP TRIGGER IF EXISTS trigger_process_automation_queue ON automation_executions_crmecoup;
DROP FUNCTION IF EXISTS process_automation_queue_immediately();

-- =====================================================
-- 4. FUNÇÃO HELPER: Ver execuções recentes
-- =====================================================
CREATE OR REPLACE FUNCTION get_recent_executions(
  p_org_id UUID,
  p_limit INTEGER DEFAULT 10
)
RETURNS TABLE(
  execution_id UUID,
  automation_id UUID,
  automation_name TEXT,
  trigger_type TEXT,
  status TEXT,
  trigger_data JSONB,
  error_message TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  duration_seconds NUMERIC
)
LANGUAGE SQL
AS $$
  SELECT
    e.id AS execution_id,
    a.id AS automation_id,
    a.name AS automation_name,
    a.trigger_type,
    e.status::TEXT,
    e.trigger_data,
    e.error_message,
    e.started_at,
    e.completed_at,
    EXTRACT(EPOCH FROM (COALESCE(e.completed_at, NOW()) - e.started_at)) AS duration_seconds
  FROM automation_executions_crmecoup e
  JOIN automations_crmecoup a ON a.id = e.automation_id
  WHERE e.org_id = p_org_id
  ORDER BY e.started_at DESC
  LIMIT p_limit;
$$;

-- =====================================================
-- 5. COMENTÁRIOS
-- =====================================================
COMMENT ON FUNCTION execute_automation_immediately IS
  'Executa uma automação imediatamente chamando automation-executor via HTTP (para triggers de evento)';

COMMENT ON FUNCTION trigger_automation IS
  'Dispara automações baseadas em trigger type - ATUALIZADA para execução imediata';

COMMENT ON FUNCTION get_recent_executions IS
  'Retorna execuções recentes de automações para debug';

-- =====================================================
-- 6. RESUMO DO COMPORTAMENTO AGORA
-- =====================================================
/*

TRIGGERS DE EVENTO (new_message, deal_stage_change, new_contact, tag_added):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

1. Evento acontece (ex: nova mensagem inserida em messages_crmecoup)
   ↓
2. Trigger do banco (trigger_automation_on_new_message) dispara
   ↓
3. Chama trigger_automation('new_message', org_id, trigger_data, context)
   ↓
4. trigger_automation busca automações ativas com trigger_type = 'new_message'
   ↓
5. Para cada automação encontrada:
   ↓
6. Chama execute_automation_immediately()
   ↓
7. Cria registro em automation_executions_crmecoup (status: pending)
   ↓
8. Chama call_automation_executor_simple() via HTTP IMEDIATAMENTE
   ↓
9. automation-executor processa a automação
   ↓
10. ✅ Automação executada INSTANTANEAMENTE

TRIGGERS AGENDADOS (scheduled):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

1. Cron job executa a cada minuto (pg_cron)
   ↓
2. Chama process_scheduled_automations()
   ↓
3. Busca automações com trigger_type = 'scheduled' e is_active = true
   ↓
4. Para cada automação:
   ↓
5. Verifica se interval_minutes passou desde last_run_at
   ↓
6. Se sim:
   ↓
7. Cria registro em automation_executions_crmecoup
   ↓
8. Chama call_automation_executor_simple() via HTTP
   ↓
9. Atualiza last_run_at
   ↓
10. ✅ Automação executada NO INTERVALO CONFIGURADO

*/

-- =====================================================
-- 7. EXEMPLOS DE USO
-- =====================================================
/*

-- Ver execuções recentes:
SELECT * FROM get_recent_executions('seu-org-id-aqui', 20);

-- Ver automações ativas:
SELECT
  id,
  name,
  trigger_type,
  is_active,
  last_run_at,
  execution_count
FROM automations_crmecoup
WHERE org_id = 'seu-org-id-aqui'
ORDER BY created_at DESC;

-- Testar trigger manualmente (use a função da migration anterior):
SELECT test_automation_trigger('seu-org-id-aqui', 'Mensagem de teste!');

-- Ver logs de execução em tempo real:
SELECT
  e.started_at,
  a.name,
  a.trigger_type,
  e.status,
  e.trigger_data->>'body' as mensagem,
  e.error_message
FROM automation_executions_crmecoup e
JOIN automations_crmecoup a ON a.id = e.automation_id
WHERE e.org_id = 'seu-org-id-aqui'
ORDER BY e.started_at DESC
LIMIT 10;

*/

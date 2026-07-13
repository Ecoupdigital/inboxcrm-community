-- =====================================================
-- FIX: FILTRO DE MUDANÇA DE STAGE
-- =====================================================
-- Atualiza a função trigger_automation para verificar
-- os filtros configurados no trigger_config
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
  v_request_id BIGINT;
  v_should_trigger BOOLEAN;
BEGIN
  -- Buscar automações ativas com o trigger type
  FOR v_automation IN
    SELECT id, name, trigger_config
    FROM automations_crmecoup
    WHERE org_id = p_org_id
      AND trigger_type = p_trigger_type
      AND is_active = true
  LOOP
    v_should_trigger := TRUE;

    -- Aplicar filtros específicos baseado no tipo de trigger
    IF p_trigger_type = 'deal_stage_change' THEN
      -- Filtrar por pipeline_id se configurado
      IF v_automation.trigger_config ? 'pipeline_id'
         AND v_automation.trigger_config->>'pipeline_id' NOT IN ('', '__all__') THEN
        IF (p_context->'deal'->>'pipeline_id') != (v_automation.trigger_config->>'pipeline_id') THEN
          v_should_trigger := FALSE;
        END IF;
      END IF;

      -- Filtrar por from_stage se configurado
      IF v_should_trigger
         AND v_automation.trigger_config ? 'from_stage'
         AND v_automation.trigger_config->>'from_stage' NOT IN ('', '__all__') THEN
        IF (p_trigger_data->>'old_stage') != (v_automation.trigger_config->>'from_stage') THEN
          v_should_trigger := FALSE;
        END IF;
      END IF;

      -- Filtrar por to_stage se configurado
      IF v_should_trigger
         AND v_automation.trigger_config ? 'to_stage'
         AND v_automation.trigger_config->>'to_stage' NOT IN ('', '__all__') THEN
        IF (p_trigger_data->>'new_stage') != (v_automation.trigger_config->>'to_stage') THEN
          v_should_trigger := FALSE;
        END IF;
      END IF;
    END IF;

    -- Executar apenas se passou nos filtros
    IF v_should_trigger THEN
      -- Criar registro de execução
      INSERT INTO automation_executions_crmecoup (
        automation_id,
        org_id,
        trigger_data,
        context_data,
        status
      ) VALUES (
        v_automation.id,
        p_org_id,
        p_trigger_data,
        p_context,
        'pending'
      )
      RETURNING id INTO v_execution_id;

      RAISE NOTICE 'Created execution % for automation % (%)',
        v_execution_id, v_automation.id, v_automation.name;

      -- Chamar automation-executor via HTTP
      BEGIN
        v_request_id := call_automation_executor_simple(
          v_automation.id,
          v_execution_id,
          p_trigger_data,
          p_context
        );

        IF v_request_id IS NOT NULL THEN
          RAISE NOTICE 'HTTP request % queued for execution %', v_request_id, v_execution_id;
        END IF;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE WARNING 'Failed to call automation-executor: %. Execution will remain pending.', SQLERRM;
      END;

      -- Retornar IDs
      automation_id := v_automation.id;
      execution_id := v_execution_id;
      RETURN NEXT;
    ELSE
      RAISE NOTICE 'Automation % skipped due to filters', v_automation.name;
    END IF;
  END LOOP;
END;
$$;

-- =====================================================
-- COMENTÁRIOS
-- =====================================================
COMMENT ON FUNCTION trigger_automation IS
'Dispara automação criando execução e chamando automation-executor via webhook. Aplica filtros configurados no trigger_config.';

-- =====================================================
-- AUTOMAÇÃO: SCHEDULED TRIGGERS COM PG_CRON
-- =====================================================
-- Implementa execução automática de triggers agendados
-- usando pg_cron para chamar a cada minuto
-- =====================================================

-- =====================================================
-- 1. HABILITAR EXTENSÃO PG_CRON
-- =====================================================
CREATE EXTENSION IF NOT EXISTS pg_cron;

-- =====================================================
-- 2. FUNÇÃO MELHORADA PARA PROCESSAR SCHEDULED
-- =====================================================
CREATE OR REPLACE FUNCTION process_scheduled_automations()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_automation RECORD;
  v_count INTEGER := 0;
  v_now TIMESTAMP := NOW();
  v_execution_id UUID;
  v_request_id BIGINT;
BEGIN
  RAISE NOTICE '[process_scheduled_automations] Starting at %', v_now;

  -- Buscar automações agendadas ativas
  FOR v_automation IN
    SELECT
      id,
      name,
      org_id,
      trigger_config,
      last_run_at
    FROM automations_crmecoup
    WHERE trigger_type = 'scheduled'
      AND is_active = true
  LOOP
    RAISE NOTICE '[process_scheduled_automations] Checking automation % (%)', v_automation.id, v_automation.name;

    -- Verificar se deve executar baseado no intervalo (em minutos)
    DECLARE
      v_interval_minutes INTEGER;
      v_should_run BOOLEAN := FALSE;
    BEGIN
      -- Pegar intervalo do config (padrão: 60 minutos)
      v_interval_minutes := COALESCE(
        (v_automation.trigger_config->>'interval_minutes')::INTEGER,
        60
      );

      RAISE NOTICE '[process_scheduled_automations] Interval: % minutes, Last run: %',
        v_interval_minutes, v_automation.last_run_at;

      -- Verificar se deve executar
      IF v_automation.last_run_at IS NULL THEN
        -- Nunca executou, executar agora
        v_should_run := TRUE;
        RAISE NOTICE '[process_scheduled_automations] First run, executing';
      ELSIF v_now >= v_automation.last_run_at + (v_interval_minutes || ' minutes')::INTERVAL THEN
        -- Já passou o intervalo
        v_should_run := TRUE;
        RAISE NOTICE '[process_scheduled_automations] Interval passed, executing';
      ELSE
        RAISE NOTICE '[process_scheduled_automations] Not time yet, skipping';
      END IF;

      -- Executar se necessário
      IF v_should_run THEN
        -- Criar registro de execução
        INSERT INTO automation_executions_crmecoup (
          automation_id,
          org_id,
          trigger_data,
          context_data,
          status
        ) VALUES (
          v_automation.id,
          v_automation.org_id,
          jsonb_build_object(
            'automation_id', v_automation.id,
            'scheduled_time', v_now,
            'interval_minutes', v_interval_minutes
          ),
          '{}'::JSONB,
          'pending'
        )
        RETURNING id INTO v_execution_id;

        RAISE NOTICE '[process_scheduled_automations] Created execution %', v_execution_id;

        -- Chamar automation-executor via HTTP
        BEGIN
          v_request_id := call_automation_executor_simple(
            v_automation.id,
            v_execution_id,
            jsonb_build_object(
              'automation_id', v_automation.id,
              'scheduled_time', v_now,
              'interval_minutes', v_interval_minutes
            ),
            '{}'::JSONB
          );

          IF v_request_id IS NOT NULL THEN
            RAISE NOTICE '[process_scheduled_automations] HTTP request % queued', v_request_id;
          ELSE
            RAISE WARNING '[process_scheduled_automations] HTTP request returned NULL';
          END IF;
        EXCEPTION
          WHEN OTHERS THEN
            RAISE WARNING '[process_scheduled_automations] Error calling executor: %', SQLERRM;
        END;

        -- Atualizar last_run_at
        UPDATE automations_crmecoup
        SET last_run_at = v_now
        WHERE id = v_automation.id;

        v_count := v_count + 1;
      END IF;
    END;
  END LOOP;

  RAISE NOTICE '[process_scheduled_automations] Finished. Triggered % automations', v_count;

  RETURN jsonb_build_object(
    'success', true,
    'timestamp', v_now,
    'automations_triggered', v_count
  );
END;
$$;

-- =====================================================
-- 3. CRIAR CRON JOB PARA EXECUTAR A CADA MINUTO
-- =====================================================
-- Remove job anterior se existir (ignora se não existe)
DO $$
BEGIN
  PERFORM cron.unschedule('process-scheduled-automations');
EXCEPTION
  WHEN OTHERS THEN
    -- Ignora erro se job não existe
    NULL;
END $$;

-- Criar job para executar a cada minuto
SELECT cron.schedule(
  'process-scheduled-automations',
  '* * * * *', -- A cada minuto
  $$SELECT process_scheduled_automations()$$
);

-- =====================================================
-- 4. FUNÇÃO PARA VERIFICAR STATUS DO CRON
-- =====================================================
CREATE OR REPLACE FUNCTION check_automation_cron_status()
RETURNS TABLE(
  jobid BIGINT,
  schedule TEXT,
  command TEXT,
  nodename TEXT,
  nodeport INTEGER,
  database TEXT,
  username TEXT,
  active BOOLEAN,
  jobname TEXT
)
LANGUAGE SQL
SECURITY DEFINER
AS $$
  SELECT *
  FROM cron.job
  WHERE jobname = 'process-scheduled-automations';
$$;

-- =====================================================
-- COMENTÁRIOS
-- =====================================================
COMMENT ON FUNCTION process_scheduled_automations IS
'Processa automações agendadas verificando intervalo e executando via webhook. Chamada automaticamente pelo pg_cron.';

COMMENT ON FUNCTION check_automation_cron_status IS
'Verifica o status do cron job de automações agendadas';

-- =====================================================
-- ⚠️ INSTRUÇÕES
-- =====================================================
--
-- Esta migração configura:
-- 1. Um cron job que executa A CADA MINUTO
-- 2. Processa todas as automações com trigger_type = 'scheduled'
-- 3. Verifica o intervalo configurado em trigger_config.interval_minutes
-- 4. Executa apenas se o intervalo passou desde last_run_at
--
-- Para configurar uma automação agendada:
-- 1. Crie automação com trigger_type = 'scheduled'
-- 2. Configure trigger_config.interval_minutes (ex: 1, 5, 60)
-- 3. Ative a automação (is_active = true)
--
-- Para verificar se o cron está rodando:
-- SELECT * FROM check_automation_cron_status();
--
-- Para ver logs do cron:
-- SELECT * FROM cron.job_run_details
-- WHERE jobid IN (SELECT jobid FROM cron.job WHERE jobname = 'process-scheduled-automations')
-- ORDER BY start_time DESC LIMIT 10;
--
-- =====================================================

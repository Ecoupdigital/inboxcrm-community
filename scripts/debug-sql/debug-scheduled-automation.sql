-- =====================================================
-- DEBUG: AUTOMAÇÃO AGENDADA
-- =====================================================
-- Execute estas queries no SQL Editor do Supabase
-- =====================================================

-- 1. VERIFICAR SE O CRON JOB ESTÁ ATIVO
SELECT * FROM check_automation_cron_status();

-- 2. VERIFICAR AUTOMAÇÕES AGENDADAS
SELECT
  id,
  name,
  org_id,
  trigger_type,
  is_active,
  trigger_config,
  last_run_at,
  created_at
FROM automations_crmecoup
WHERE trigger_type = 'scheduled';

-- 3. VERIFICAR ÚLTIMAS EXECUÇÕES DO CRON
SELECT
  runid,
  jobid,
  job_pid,
  database,
  username,
  command,
  status,
  return_message,
  start_time,
  end_time
FROM cron.job_run_details
WHERE jobid IN (
  SELECT jobid
  FROM cron.job
  WHERE jobname = 'process-scheduled-automations'
)
ORDER BY start_time DESC
LIMIT 10;

-- 4. VERIFICAR EXECUÇÕES DA AUTOMAÇÃO
SELECT
  e.id,
  e.automation_id,
  a.name as automation_name,
  e.status,
  e.trigger_data,
  e.error_message,
  e.started_at,
  e.completed_at
FROM automation_executions_crmecoup e
JOIN automations_crmecoup a ON a.id = e.automation_id
WHERE a.trigger_type = 'scheduled'
ORDER BY e.started_at DESC
LIMIT 20;

-- 5. ATUALIZAR CONFIGURAÇÃO DE INTERVALO (EXEMPLO: 1 MINUTO)
-- Substitua 'YOUR_AUTOMATION_ID' pelo ID real da sua automação
/*
UPDATE automations_crmecoup
SET
  trigger_config = jsonb_build_object('interval_minutes', 1),
  last_run_at = NULL  -- Resetar para executar imediatamente
WHERE id = 'YOUR_AUTOMATION_ID';
*/

-- 6. FORÇAR EXECUÇÃO MANUAL (PARA TESTE)
SELECT process_scheduled_automations();

-- 7. VER LOGS DO POSTGRES (se disponível)
-- Isso pode não funcionar dependendo das permissões
/*
SELECT * FROM pg_stat_statements
WHERE query LIKE '%process_scheduled_automations%'
ORDER BY calls DESC;
*/

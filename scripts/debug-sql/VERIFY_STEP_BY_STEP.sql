-- =====================================================
-- VERIFICAÇÃO PASSO A PASSO
-- =====================================================
-- Execute cada query SEPARADAMENTE no SQL Editor
-- Copie e execute uma de cada vez
-- =====================================================

-- ========== QUERY 1: Verificar pg_net ==========
SELECT
  CASE
    WHEN EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net')
    THEN '✅ pg_net está habilitada'
    ELSE '❌ pg_net NÃO está habilitada - Execute: CREATE EXTENSION pg_net;'
  END as status_pg_net;


-- ========== QUERY 2: Verificar variáveis ==========
SELECT
  CASE
    WHEN current_setting('app.supabase_url', true) IS NOT NULL
    THEN '✅ app.supabase_url configurada: ' || current_setting('app.supabase_url', true)
    ELSE '❌ app.supabase_url NÃO configurada'
  END as status_url,
  CASE
    WHEN current_setting('app.supabase_service_role_key', true) IS NOT NULL
    THEN '✅ app.supabase_service_role_key configurada (secret oculto)'
    ELSE '❌ app.supabase_service_role_key NÃO configurada'
  END as status_key;


-- ========== QUERY 3: Verificar funções ==========
SELECT
  CASE
    WHEN EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'call_automation_executor')
    THEN '✅ call_automation_executor existe'
    ELSE '❌ call_automation_executor NÃO existe - Execute a migration'
  END as status_function_executor,
  CASE
    WHEN EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'trigger_automation')
    THEN '✅ trigger_automation existe'
    ELSE '❌ trigger_automation NÃO existe - Execute a migration'
  END as status_function_trigger;


-- ========== QUERY 4: Verificar trigger ==========
SELECT
  tgname as trigger_name,
  tgenabled as enabled,
  CASE
    WHEN tgenabled = 'O' THEN '✅ Trigger ativo'
    WHEN tgenabled = 'D' THEN '❌ Trigger DESABILITADO'
    ELSE '⚠️ Status desconhecido: ' || tgenabled::text
  END as status
FROM pg_trigger
WHERE tgname = 'automation_trigger_new_message';


-- ========== QUERY 5: Verificar automações ativas ==========
SELECT
  COUNT(*) as total_automacoes_ativas,
  CASE
    WHEN COUNT(*) > 0 THEN '✅ ' || COUNT(*) || ' automação(ões) ativa(s) com trigger new_message'
    ELSE '⚠️ Nenhuma automação ativa com trigger new_message'
  END as status
FROM automations_crmecoup
WHERE trigger_type = 'new_message'
  AND is_active = true;


-- ========== QUERY 6: Ver últimas execuções ==========
SELECT
  ae.id,
  ae.status,
  ae.started_at,
  ae.completed_at,
  a.name as automation_name,
  EXTRACT(EPOCH FROM (COALESCE(ae.completed_at, NOW()) - ae.started_at)) as duration_seconds,
  ae.error_message
FROM automation_executions_crmecoup ae
LEFT JOIN automations_crmecoup a ON a.id = ae.automation_id
WHERE ae.started_at > NOW() - INTERVAL '10 minutes'
ORDER BY ae.started_at DESC
LIMIT 10;

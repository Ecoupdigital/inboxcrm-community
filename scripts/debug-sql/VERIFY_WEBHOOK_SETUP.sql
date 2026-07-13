-- =====================================================
-- SCRIPT DE VERIFICAÇÃO DO WEBHOOK TRIGGER
-- =====================================================
-- Cole este script no Supabase SQL Editor e execute
-- para verificar se tudo está configurado corretamente
-- =====================================================

-- 1. Verificar extensão pg_net
SELECT
  CASE
    WHEN EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net')
    THEN '✅ pg_net está habilitada'
    ELSE '❌ pg_net NÃO está habilitada - Execute: CREATE EXTENSION pg_net;'
  END as status_pg_net;

-- 2. Verificar variáveis de configuração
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

-- 3. Verificar se funções existem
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

-- 4. Verificar trigger na tabela messages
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

-- 5. Verificar automações ativas com trigger new_message
SELECT
  COUNT(*) as total_automacoes_ativas,
  CASE
    WHEN COUNT(*) > 0 THEN '✅ ' || COUNT(*) || ' automação(ões) ativa(s) com trigger new_message'
    ELSE '⚠️ Nenhuma automação ativa com trigger new_message'
  END as status
FROM automations_crmecoup
WHERE trigger_type = 'new_message'
  AND is_active = true;

-- 6. Ver últimas execuções (últimos 10 minutos)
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

-- 7. Verificar requisições HTTP recentes (se pg_net estiver habilitada)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    RAISE NOTICE 'Verificando requisições HTTP...';
  END IF;
END $$;

-- Tentar ver requisições (a estrutura pode variar)
SELECT
  'ℹ️ Para ver requisições HTTP, verifique os logs da Edge Function automation-executor' as info;

-- Alternativa: Ver requests do pg_net (se disponível)
-- Nota: A estrutura exata depende da versão do pg_net
-- Descomente se quiser tentar ver:
-- SELECT * FROM net._http_response LIMIT 5;

-- =====================================================
-- RESULTADO ESPERADO
-- =====================================================
-- Se tudo estiver OK, você deve ver:
-- ✅ pg_net está habilitada
-- ✅ app.supabase_url configurada
-- ✅ app.supabase_service_role_key configurada
-- ✅ call_automation_executor existe
-- ✅ trigger_automation existe
-- ✅ Trigger ativo
-- ✅ X automação(ões) ativa(s)
-- E execuções recentes (se houver mensagens)
-- =====================================================

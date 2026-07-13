-- =====================================================
-- SCRIPT DE DIAGNÓSTICO - AUTOMAÇÕES
-- Execute este script para verificar se tudo está configurado
-- =====================================================

-- 1. Verificar se triggers SQL existem
SELECT
  tgname AS trigger_name,
  tgrelid::regclass AS table_name,
  tgenabled AS enabled
FROM pg_trigger
WHERE tgname LIKE 'automation%'
ORDER BY tgname;

-- Esperado:
-- automation_trigger_new_message | messages_crmecoup | O
-- automation_trigger_deal_stage_change | deals_crmecoup | O
-- automation_trigger_new_contact | contacts_crmecoup | O

-- =====================================================

-- 2. Verificar se funções existem
SELECT
  proname AS function_name,
  pronargs AS num_args
FROM pg_proc
WHERE proname LIKE 'trigger_automation%'
   OR proname LIKE 'increment_automation%'
   OR proname LIKE 'process_scheduled%'
ORDER BY proname;

-- Esperado:
-- increment_automation_stats
-- process_scheduled_automations
-- trigger_automation
-- trigger_automation_on_new_message
-- trigger_automation_on_deal_stage_change
-- trigger_automation_on_new_contact
-- trigger_automation_webhook

-- =====================================================

-- 3. Ver automações ativas
SELECT
  id,
  name,
  trigger_type,
  is_active,
  created_at
FROM automations_crmecoup
ORDER BY created_at DESC;

-- =====================================================

-- 4. Ver últimas execuções
SELECT
  ae.id,
  ae.automation_id,
  a.name AS automation_name,
  ae.status,
  ae.started_at,
  ae.completed_at,
  ae.completed_nodes,
  ae.failed_nodes,
  ae.error_message
FROM automation_executions_crmecoup ae
LEFT JOIN automations_crmecoup a ON a.id = ae.automation_id
ORDER BY ae.started_at DESC
LIMIT 10;

-- =====================================================

-- 5. TESTE MANUAL: Disparar automação manualmente
-- Substitua 'ORG_ID_AQUI' pelo seu org_id real

/*
SELECT trigger_automation(
  'new_message',                    -- trigger_type
  'ORG_ID_AQUI'::UUID,             -- org_id (SUBSTITUA!)
  '{"message_id": "test", "body": "teste"}'::JSONB,  -- trigger_data
  '{"contact": {"name": "Teste"}}'::JSONB            -- context
);
*/

-- =====================================================

-- 6. TESTE: Inserir mensagem de teste (dispara trigger automaticamente)
-- ATENÇÃO: Só execute se tiver certeza! Isso cria uma mensagem real.

/*
INSERT INTO messages_crmecoup (
  org_id,
  contact_id,
  channel_id,
  direction,
  body,
  status
) VALUES (
  'ORG_ID_AQUI'::UUID,        -- SUBSTITUA!
  'CONTACT_ID_AQUI'::UUID,     -- SUBSTITUA!
  'CHANNEL_ID_AQUI'::UUID,     -- SUBSTITUA!
  'in',                        -- direção: in (recebida)
  'Teste de automação',
  'delivered'
);
*/

-- =====================================================

-- 7. Ver logs do PostgreSQL (erros de triggers)
-- Execute no terminal:
-- sudo tail -f /var/log/postgresql/postgresql-*.log

-- Ou no Supabase Studio:
-- Settings > Database > Logs

-- =====================================================

-- 8. Verificar RLS (Row Level Security)
SELECT
  schemaname,
  tablename,
  rowsecurity
FROM pg_tables
WHERE tablename LIKE '%automation%'
  AND schemaname = 'public';

-- =====================================================

-- 9. Testar se função trigger_automation funciona
DO $$
DECLARE
  v_result RECORD;
BEGIN
  -- Buscar org_id de uma org existente
  FOR v_result IN
    SELECT trigger_automation(
      'new_message',
      (SELECT id FROM organizations_crmecoup LIMIT 1),
      '{"test": true}'::JSONB,
      '{}'::JSONB
    )
  LOOP
    RAISE NOTICE 'Automation ID: %, Execution ID: %', v_result.automation_id, v_result.execution_id;
  END LOOP;

  RAISE NOTICE 'Função trigger_automation executou com sucesso!';
END $$;

-- =====================================================

-- 10. Verificar se há automações ativas para o trigger type correto
SELECT
  id,
  name,
  trigger_type,
  is_active,
  org_id
FROM automations_crmecoup
WHERE trigger_type = 'new_message'
  AND is_active = true;

-- Se retornar vazio, a automação não está ativa ou não é do tipo correto!

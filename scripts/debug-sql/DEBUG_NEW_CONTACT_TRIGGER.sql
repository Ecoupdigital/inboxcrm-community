-- =====================================================
-- DIAGNÓSTICO: Trigger "Novo Contato" não está funcionando
-- Execute este script no Supabase SQL Editor
-- =====================================================

-- ============== PASSO 1: VERIFICAR TRIGGER SQL ==============
SELECT
  tgname AS trigger_name,
  tgrelid::regclass AS table_name,
  tgenabled AS enabled,
  tgisinternal AS is_internal
FROM pg_trigger
WHERE tgname = 'automation_trigger_new_contact';

-- Resultado esperado:
-- trigger_name: automation_trigger_new_contact
-- table_name: contacts_crmecoup
-- enabled: O (significa "enabled")
--
-- Se retornar VAZIO: O trigger não existe! Execute a migration.
-- Se enabled != 'O': O trigger está desabilitado!


-- ============== PASSO 2: VERIFICAR FUNÇÃO DO TRIGGER ==============
SELECT
  proname AS function_name,
  pronargs AS num_args,
  pg_get_functiondef(oid) AS definition
FROM pg_proc
WHERE proname = 'trigger_automation_on_new_contact';

-- Se retornar VAZIO: A função não existe! Execute a migration.


-- ============== PASSO 3: VERIFICAR AUTOMAÇÃO ATIVA ==============
SELECT
  id,
  name,
  trigger_type,
  is_active,
  org_id,
  trigger_config,
  created_at
FROM automations_crmecoup
WHERE trigger_type = 'new_contact'
ORDER BY created_at DESC;

-- Se retornar VAZIO: Você não tem uma automação com trigger_type='new_contact'!
-- Se is_active = false: A automação existe mas está DESATIVADA!
-- IMPORTANTE: Copie o org_id para usar nos próximos passos


-- ============== PASSO 4: VER EXECUÇÕES (últimas 10) ==============
SELECT
  ae.id AS execution_id,
  ae.automation_id,
  a.name AS automation_name,
  ae.status,
  ae.started_at,
  ae.completed_at,
  ae.completed_nodes,
  ae.failed_nodes,
  ae.error_message,
  ae.trigger_data
FROM automation_executions_crmecoup ae
LEFT JOIN automations_crmecoup a ON a.id = ae.automation_id
WHERE a.trigger_type = 'new_contact'
ORDER BY ae.started_at DESC
LIMIT 10;

-- Se retornar VAZIO: A automação NUNCA foi executada!
-- Se houver execuções mas status='failed': Veja o error_message


-- ============== PASSO 5: VER LOGS DE NÓS (detalhado) ==============
SELECT
  ane.execution_id,
  ane.node_id,
  an.node_type,
  an.node_subtype,
  ane.status,
  ane.started_at,
  ane.completed_at,
  ane.duration_ms,
  ane.error_message,
  ane.output_data
FROM automation_node_executions_crmecoup ane
LEFT JOIN automation_nodes_crmecoup an ON an.id = ane.node_id
WHERE ane.execution_id IN (
  SELECT id FROM automation_executions_crmecoup
  WHERE automation_id IN (
    SELECT id FROM automations_crmecoup WHERE trigger_type = 'new_contact'
  )
  ORDER BY started_at DESC
  LIMIT 5
)
ORDER BY ane.started_at DESC;

-- Mostra quais nós executaram e quais falharam


-- ============== PASSO 6: VERIFICAR CONTATOS CRIADOS RECENTEMENTE ==============
SELECT
  id,
  name,
  phone,
  email,
  org_id,
  created_at
FROM contacts_crmecoup
ORDER BY created_at DESC
LIMIT 5;

-- Verifique se o contato de teste que você criou está aqui
-- IMPORTANTE: Copie o org_id para comparar com a automação


-- ============== PASSO 7: TESTE MANUAL DA FUNÇÃO TRIGGER ==============
-- ATENÇÃO: Substitua 'SEU_ORG_ID_AQUI' pelo org_id real da sua organização!

/*
SELECT trigger_automation(
  'new_contact',                          -- trigger_type
  'SEU_ORG_ID_AQUI'::UUID,               -- org_id (SUBSTITUA!)
  jsonb_build_object(
    'contact_id', gen_random_uuid(),
    'name', 'Teste Manual',
    'phone', '+5511999999999',
    'email', 'teste@exemplo.com',
    'timestamp', now()
  ),
  jsonb_build_object(
    'contact', jsonb_build_object(
      'id', gen_random_uuid(),
      'name', 'Teste Manual',
      'phone', '+5511999999999'
    )
  )
);
*/

-- Se retornar uma linha com automation_id e execution_id: FUNCIONA!
-- Se retornar VAZIO: Não há automação ativa com esse trigger_type para esse org_id


-- ============== PASSO 8: TESTE COMPLETO - INSERIR CONTATO REAL ==============
-- ATENÇÃO: Isso vai CRIAR UM CONTATO DE TESTE real no banco!
-- Substitua SEU_ORG_ID_AQUI pelo org_id da sua organização

/*
INSERT INTO contacts_crmecoup (
  org_id,
  name,
  phone,
  email
) VALUES (
  'SEU_ORG_ID_AQUI'::UUID,    -- SUBSTITUA!
  'Contato Teste Automação',
  '+5511987654321',
  'teste-automacao@exemplo.com'
)
RETURNING id, name, created_at;
*/

-- Depois de executar, IMEDIATAMENTE execute o PASSO 4 novamente para ver se criou uma execução!


-- ============== PASSO 9: VERIFICAR SE PG_NOTIFY ESTÁ FUNCIONANDO ==============
-- Teste se o sistema de notificação funciona

DO $$
BEGIN
  PERFORM pg_notify(
    'automation_queue',
    json_build_object(
      'test', true,
      'automation_id', gen_random_uuid(),
      'execution_id', gen_random_uuid(),
      'trigger_type', 'new_contact'
    )::text
  );
  RAISE NOTICE 'pg_notify enviado com sucesso!';
END $$;

-- Se não der erro: pg_notify está funcionando
-- IMPORTANTE: A edge function automation-worker precisa estar escutando!


-- ============== PASSO 10: VERIFICAR RLS (Row Level Security) ==============
-- Políticas RLS podem estar bloqueando

SELECT
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual,
  with_check
FROM pg_policies
WHERE tablename IN ('automations_crmecoup', 'automation_executions_crmecoup', 'contacts_crmecoup')
ORDER BY tablename, policyname;

-- Verifique se há políticas restritivas que impedem a execução


-- ============== RESUMO DOS PROBLEMAS COMUNS ==============
/*
PROBLEMA 1: Trigger SQL não existe
SOLUÇÃO: Execute a migration 20250118000001_automation_triggers.sql

PROBLEMA 2: Automação não está ativa (is_active = false)
SOLUÇÃO: Ative a automação na UI ou execute:
  UPDATE automations_crmecoup SET is_active = true WHERE trigger_type = 'new_contact';

PROBLEMA 3: org_id do contato é diferente do org_id da automação
SOLUÇÃO: Verifique se o contato criado está na mesma organização da automação

PROBLEMA 4: Edge function automation-worker não está rodando
SOLUÇÃO: Deploy da function:
  supabase functions deploy automation-worker

PROBLEMA 5: pg_notify não está sendo processado
SOLUÇÃO: A automation-worker precisa estar escutando. Verifique logs da edge function.

PROBLEMA 6: RLS bloqueando
SOLUÇÃO: Revise as políticas RLS ou use service_role key para testes

PROBLEMA 7: Automação sem nós conectados
SOLUÇÃO: Verifique se há nós (nodes) e arestas (edges) configurados:
  SELECT * FROM automation_nodes_crmecoup WHERE automation_id = 'SEU_AUTOMATION_ID';
  SELECT * FROM automation_edges_crmecoup WHERE automation_id = 'SEU_AUTOMATION_ID';
*/


-- ============== PRÓXIMOS PASSOS ==============
/*
1. Execute cada query acima em ordem
2. Anote os resultados de cada passo
3. Identifique qual passo está falhando
4. Aplique a solução correspondente
5. Execute o PASSO 8 para criar um contato de teste
6. Verifique no PASSO 4 se a execução apareceu

Se ainda não funcionar, verifique:
- Logs da edge function automation-worker no Supabase Dashboard
- Logs da edge function automation-executor
- Console do navegador ao criar o contato
*/

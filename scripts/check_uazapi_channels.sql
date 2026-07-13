-- =====================================================
-- Verificar Canais UAZApi e seus Identificadores
-- =====================================================
-- Execute este SQL no Supabase SQL Editor para ver
-- todos os canais UAZApi e verificar os identificadores

-- 1. Listar todos os canais UAZApi com detalhes
SELECT
  id,
  org_id,
  provider,
  is_active,
  config_json->>'token' as token_no_config,
  config_json->>'instance_name' as instance_name_no_config,
  config_json
FROM channels_crmecoup
WHERE provider = 'UazAPI'
ORDER BY created_at DESC;

-- =====================================================
-- O que procurar nos resultados:
-- =====================================================
--
-- Para a organização "teste", você deve ver:
-- - token_no_config: "9901de2c-a6a2-4b50-ae75-73585703b8bf"
-- - instance_name_no_config: "Comercial Ecoup"
--
-- Se esses valores estiverem NULL ou diferentes, o webhook
-- não conseguirá encontrar o canal correto!
--
-- =====================================================

-- 2. Verificar organizações (para referência)
SELECT
  id as org_id,
  name as org_name,
  created_at
FROM organizations_crmecoup
ORDER BY created_at DESC;

-- =====================================================
-- SOLUÇÃO se o token ou instance_name estiverem errados:
-- =====================================================
--
-- Copie o ID do canal que precisa corrigir e execute:
--
-- UPDATE channels_crmecoup
-- SET config_json = jsonb_set(
--   jsonb_set(
--     config_json,
--     '{token}',
--     '"9901de2c-a6a2-4b50-ae75-73585703b8bf"'
--   ),
--   '{instance_name}',
--   '"Comercial Ecoup"'
-- )
-- WHERE id = 'COLE_O_ID_DO_CANAL_AQUI';
--
-- =====================================================

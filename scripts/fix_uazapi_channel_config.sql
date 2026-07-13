-- =====================================================
-- Corrigir Config JSON do Canal UAZApi
-- =====================================================
-- Use este SQL para atualizar o config_json do canal
-- com os identificadores corretos do webhook

-- PASSO 1: Identifique o ID do canal que precisa corrigir
-- Execute o check_uazapi_channels.sql primeiro

-- PASSO 2: Substitua 'SEU_CANAL_ID_AQUI' pelo ID real do canal
-- e execute o UPDATE abaixo:

-- =====================================================
-- OPÇÃO 1: Atualizar canal da org "teste" (mais comum)
-- =====================================================

-- Encontrar canal da org "teste" automaticamente
DO $$
DECLARE
  v_org_id UUID;
  v_channel_id UUID;
BEGIN
  -- Buscar org "teste"
  SELECT id INTO v_org_id
  FROM organizations_crmecoup
  WHERE LOWER(name) LIKE '%teste%'
  LIMIT 1;

  IF v_org_id IS NULL THEN
    RAISE NOTICE '❌ Organização "teste" não encontrada!';
    RETURN;
  END IF;

  RAISE NOTICE '✅ Organização "teste" encontrada: %', v_org_id;

  -- Buscar canal UAZApi dessa org
  SELECT id INTO v_channel_id
  FROM channels_crmecoup
  WHERE org_id = v_org_id
    AND provider = 'UazAPI'
  LIMIT 1;

  IF v_channel_id IS NULL THEN
    RAISE NOTICE '❌ Canal UAZApi não encontrado na org "teste"!';
    RETURN;
  END IF;

  RAISE NOTICE '✅ Canal encontrado: %', v_channel_id;

  -- Atualizar config_json com identificadores corretos
  UPDATE channels_crmecoup
  SET config_json = jsonb_set(
    jsonb_set(
      COALESCE(config_json, '{}'::jsonb),
      '{token}',
      '"9901de2c-a6a2-4b50-ae75-73585703b8bf"'
    ),
    '{instance_name}',
    '"Comercial Ecoup"'
  )
  WHERE id = v_channel_id;

  RAISE NOTICE '✅ Canal atualizado com sucesso!';
  RAISE NOTICE 'Token: 9901de2c-a6a2-4b50-ae75-73585703b8bf';
  RAISE NOTICE 'Instance Name: Comercial Ecoup';
END $$;

-- =====================================================
-- OPÇÃO 2: Atualizar canal específico por ID (manual)
-- =====================================================

-- Descomente e substitua o ID abaixo:
/*
UPDATE channels_crmecoup
SET config_json = jsonb_set(
  jsonb_set(
    COALESCE(config_json, '{}'::jsonb),
    '{token}',
    '"9901de2c-a6a2-4b50-ae75-73585703b8bf"'
  ),
  '{instance_name}',
  '"Comercial Ecoup"'
)
WHERE id = 'COLE_O_ID_DO_CANAL_AQUI';
*/

-- =====================================================
-- VERIFICAR após executar:
-- =====================================================

SELECT
  id,
  org_id,
  config_json->>'token' as token,
  config_json->>'instance_name' as instance_name,
  config_json
FROM channels_crmecoup
WHERE provider = 'UazAPI'
ORDER BY created_at DESC;

-- =====================================================
-- O resultado deve mostrar:
-- - token: "9901de2c-a6a2-4b50-ae75-73585703b8bf"
-- - instance_name: "Comercial Ecoup"
-- =====================================================

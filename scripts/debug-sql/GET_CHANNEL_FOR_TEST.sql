-- =====================================================
-- QUERY PARA PEGAR CHANNEL_ID PARA TESTES
-- =====================================================
-- Use este script para encontrar um channel_id válido
-- para usar no manual trigger da automação
-- =====================================================

-- 1. Ver todos os channels ativos da sua organização
SELECT
  id as channel_id,
  type as channel_type,
  provider,
  is_active,
  config_json->>'token' as has_token,
  config_json->>'base_url' as base_url
FROM channels_crmecoup
WHERE is_active = true
ORDER BY created_at DESC;

-- 2. Ver channels com conversations recentes
SELECT
  c.id as channel_id,
  c.type as channel_type,
  c.provider,
  COUNT(conv.id) as total_conversations,
  MAX(conv.last_message_at) as last_message
FROM channels_crmecoup c
LEFT JOIN conversations_crmecoup conv ON conv.channel_id = c.id
WHERE c.is_active = true
GROUP BY c.id, c.type, c.provider
ORDER BY last_message DESC NULLS LAST;

-- 3. Ver contatos com conversations ativas
SELECT
  cont.id as contact_id,
  cont.name,
  cont.phone,
  cont.external_id,
  conv.id as conversation_id,
  conv.channel_id,
  ch.type as channel_type,
  ch.provider,
  conv.last_message_at
FROM contacts_crmecoup cont
INNER JOIN conversations_crmecoup conv ON conv.contact_id = cont.id
INNER JOIN channels_crmecoup ch ON ch.id = conv.channel_id
WHERE ch.is_active = true
ORDER BY conv.last_message_at DESC
LIMIT 10;

-- =====================================================
-- COMO USAR NO MANUAL TRIGGER
-- =====================================================
-- Depois de rodar as queries acima, copie um channel_id
-- e channel_type e use no Context Data do dialog:
--
-- {
--   "channel_id": "COLE_O_CHANNEL_ID_AQUI",
--   "channel_type": "whatsapp",
--   "contact": {
--     "phone": "+5511999999999",
--     "name": "Contato Teste"
--   }
-- }
-- =====================================================

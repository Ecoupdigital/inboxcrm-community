-- Adiciona coluna metadata_json em messages_crmecoup
-- Usada por whatsapp-cloud-webhook pra armazenar metadata Meta (wa_id, message_id,
-- timestamp, type, etc) e por reactions/edits processing.

ALTER TABLE messages_crmecoup
  ADD COLUMN IF NOT EXISTS metadata_json JSONB;

CREATE INDEX IF NOT EXISTS idx_messages_metadata_wa_id
  ON messages_crmecoup ((metadata_json->>'wa_id'))
  WHERE metadata_json IS NOT NULL;

COMMENT ON COLUMN messages_crmecoup.metadata_json IS
  'Metadata do provedor (WhatsApp Cloud API: wa_id, message_id, type, timestamp; outros providers podem usar tambem).';

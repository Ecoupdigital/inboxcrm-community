-- ECO-124 Fase 1: mídia em templates de mensagem (envio em SESSÃO, dentro da janela 24h).
-- Aditivo: colunas nullable. Templates só-texto existentes seguem intactos.
-- Mídia fica no bucket `media-files` sob `templates/{org_id}/...`; a coluna guarda a
-- URL no formato público do bucket (referência estável), mas o ENVIO ao provedor usa
-- signed URL gerada na hora (ver src/lib/channel-media-capabilities.ts + media-signed-url).
-- Fora da janela de 24h, mídia continua exigindo HSM aprovado (whatsapp_cloud_templates /
-- gupshup-template-send) — NÃO é este fluxo (Fase 2).

ALTER TABLE message_templates_crmecoup
  ADD COLUMN IF NOT EXISTS media_url TEXT,
  ADD COLUMN IF NOT EXISTS media_type TEXT,
  ADD COLUMN IF NOT EXISTS media_mime TEXT,
  ADD COLUMN IF NOT EXISTS media_filename TEXT,
  ADD COLUMN IF NOT EXISTS media_size BIGINT;

-- Consistência: se tem mídia, precisa de tipo + mime.
ALTER TABLE message_templates_crmecoup
  DROP CONSTRAINT IF EXISTS message_templates_media_consistency;
ALTER TABLE message_templates_crmecoup
  ADD CONSTRAINT message_templates_media_consistency CHECK (
    media_url IS NULL OR (media_type IS NOT NULL AND media_mime IS NOT NULL)
  );

-- Tipos canônicos suportados em template de sessão (sem sticker; HSM é outro fluxo).
ALTER TABLE message_templates_crmecoup
  DROP CONSTRAINT IF EXISTS message_templates_media_type_valid;
ALTER TABLE message_templates_crmecoup
  ADD CONSTRAINT message_templates_media_type_valid CHECK (
    media_type IS NULL OR media_type IN ('image', 'video', 'audio', 'document')
  );

COMMENT ON COLUMN message_templates_crmecoup.media_url IS 'URL (formato público do bucket media-files) do anexo do template; envio ao provedor usa signed URL';
COMMENT ON COLUMN message_templates_crmecoup.media_type IS 'image | video | audio | document (canônico)';
COMMENT ON COLUMN message_templates_crmecoup.media_mime IS 'MIME real do arquivo (ex: image/png, application/pdf)';
COMMENT ON COLUMN message_templates_crmecoup.media_filename IS 'Nome original do arquivo (filename de documento no envio)';
COMMENT ON COLUMN message_templates_crmecoup.media_size IS 'Tamanho em bytes (validação de limite por canal)';

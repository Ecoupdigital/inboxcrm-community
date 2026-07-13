-- Colunas pra retry/status de download de midia (whatsapp-cloud-media-fetch)
-- A funcao whatsapp-cloud-media-fetch tentava atualizar media_download_failed/
-- _attempts/_next_retry_at e silenciosamente falhava por nao existirem.
-- Resultado: imagens inbound nunca chegavam (media_url ficava null).

ALTER TABLE messages_crmecoup
  ADD COLUMN IF NOT EXISTS media_download_failed BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS media_download_attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS media_download_next_retry_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_messages_media_retry
  ON messages_crmecoup (media_download_next_retry_at)
  WHERE media_download_failed = true
    AND media_download_attempts < 5;

COMMENT ON COLUMN messages_crmecoup.media_download_failed IS
  'Whatsapp Cloud media-fetch falhou no download. Cron retry-media-download tenta novamente ate 5x.';

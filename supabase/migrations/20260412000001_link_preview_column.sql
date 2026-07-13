-- Fase 12: Link Preview - campo JSONB para metadata OG em mensagens
-- Armazena {url, title, description, image, site_name, fetched_at}

ALTER TABLE messages_crmecoup
  ADD COLUMN IF NOT EXISTS link_preview JSONB NULL;

COMMENT ON COLUMN messages_crmecoup.link_preview IS 'OG metadata de links na mensagem. Formato: [{"url":"...","title":"...","description":"...","image":"...","site_name":"...","fetched_at":"ISO8601"}]. NULL = sem links ou nao processada ainda.';

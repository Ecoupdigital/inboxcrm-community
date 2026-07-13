-- Fase 11: Internal notes (notas privadas)
-- Adiciona coluna private para distinguir notas internas de mensagens enviadas

ALTER TABLE messages_crmecoup
  ADD COLUMN IF NOT EXISTS private BOOLEAN NOT NULL DEFAULT false;

-- Indice parcial para queries que filtram notas internas
CREATE INDEX IF NOT EXISTS idx_messages_private
  ON messages_crmecoup (conversation_id, private)
  WHERE private = true;

COMMENT ON COLUMN messages_crmecoup.private IS 'TRUE = nota interna visivel apenas para membros da org. Nao e enviada via provider (WhatsApp/Instagram).';

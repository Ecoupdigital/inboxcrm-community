-- Fase 5: Campos para acoes de mensagem (reply, react, forward, edit, delete)
-- Adiciona 6 colunas em messages_crmecoup para paridade com WhatsApp Web

-- 1. Reply / Quote
ALTER TABLE messages_crmecoup
  ADD COLUMN IF NOT EXISTS reply_to_id UUID NULL REFERENCES messages_crmecoup(id) ON DELETE SET NULL;

ALTER TABLE messages_crmecoup
  ADD COLUMN IF NOT EXISTS reply_to_message_id TEXT NULL;

-- 2. Reacoes (array agregado de {emoji, sender_id, sender_name, timestamp})
ALTER TABLE messages_crmecoup
  ADD COLUMN IF NOT EXISTS reactions JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 3. Edicao
ALTER TABLE messages_crmecoup
  ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ NULL;

ALTER TABLE messages_crmecoup
  ADD COLUMN IF NOT EXISTS edit_history JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 4. Encaminhamento (marca mensagem como "Encaminhada")
ALTER TABLE messages_crmecoup
  ADD COLUMN IF NOT EXISTS is_forwarded BOOLEAN NOT NULL DEFAULT false;

-- Indice para hidratar reply_to_id quando reply_to_message_id chega antes da msg citada no DB
CREATE INDEX IF NOT EXISTS idx_messages_reply_to_message_id
  ON messages_crmecoup (reply_to_message_id)
  WHERE reply_to_message_id IS NOT NULL;

-- Indice para navegar "mensagens que respondem a X"
CREATE INDEX IF NOT EXISTS idx_messages_reply_to_id
  ON messages_crmecoup (reply_to_id)
  WHERE reply_to_id IS NOT NULL;

-- Comentarios para auditoria / devs futuros
COMMENT ON COLUMN messages_crmecoup.reply_to_id IS 'FK local para a mensagem citada (reply/quote). NULL quando a msg citada ainda nao esta no DB ou quando nao ha reply.';
COMMENT ON COLUMN messages_crmecoup.reply_to_message_id IS 'ID da mensagem citada no provider (WhatsApp messageid). Usado para hidratar reply_to_id quando a msg citada chegar via webhook.';
COMMENT ON COLUMN messages_crmecoup.reactions IS 'Array de reacoes agregadas: [{"emoji": "👍", "sender_id": "uuid-or-jid", "sender_name": "Nome", "timestamp": 1234567890}]. Uma reacao por sender (nova substitui).';
COMMENT ON COLUMN messages_crmecoup.edited_at IS 'Timestamp da ultima edicao. NULL = nao editada.';
COMMENT ON COLUMN messages_crmecoup.edit_history IS 'Historico de edicoes: [{"previous_body": "texto antigo", "edited_at": "2026-04-11T12:00:00Z"}]. Para auditoria.';
COMMENT ON COLUMN messages_crmecoup.is_forwarded IS 'TRUE se a mensagem foi encaminhada (recebida com flag forwarded ou enviada com forward:true).';

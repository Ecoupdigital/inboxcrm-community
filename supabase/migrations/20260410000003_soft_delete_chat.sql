-- Soft delete para conversas e mensagens
-- Permite "excluir" preservando historico e auditoria

-- Adicionar coluna deleted_at em conversations_crmecoup
ALTER TABLE conversations_crmecoup
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

-- Adicionar coluna deleted_at em messages_crmecoup
ALTER TABLE messages_crmecoup
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

-- Indices parciais para consultas rapidas de itens nao deletados
-- (muito mais eficiente que indice em toda a tabela)
CREATE INDEX IF NOT EXISTS idx_conversations_not_deleted
  ON conversations_crmecoup (org_id, last_message_at DESC NULLS LAST)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_messages_not_deleted
  ON messages_crmecoup (conversation_id, created_at DESC)
  WHERE deleted_at IS NULL;

-- Indice cursor-based para paginacao de mensagens
CREATE INDEX IF NOT EXISTS idx_messages_conversation_created
  ON messages_crmecoup (conversation_id, created_at DESC)
  WHERE deleted_at IS NULL;

-- Indice para idempotencia via provider_message_id
CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_provider_id_unique
  ON messages_crmecoup (conversation_id, provider_message_id)
  WHERE provider_message_id IS NOT NULL;

COMMENT ON COLUMN conversations_crmecoup.deleted_at IS 'Soft delete timestamp. NULL = ativa, NOT NULL = excluida mas preservada para auditoria';
COMMENT ON COLUMN messages_crmecoup.deleted_at IS 'Soft delete timestamp. NULL = ativa, NOT NULL = excluida mas preservada para auditoria';

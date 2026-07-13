-- Fase 12: Rich conversation status
-- Expande status de 3 para 5 estados, adiciona priority, waiting_since, first_reply_at, snoozed_until

-- 1. Novos campos
ALTER TABLE conversations_crmecoup
  ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'medium';

ALTER TABLE conversations_crmecoup
  ADD COLUMN IF NOT EXISTS waiting_since TIMESTAMPTZ NULL;

ALTER TABLE conversations_crmecoup
  ADD COLUMN IF NOT EXISTS first_reply_at TIMESTAMPTZ NULL;

ALTER TABLE conversations_crmecoup
  ADD COLUMN IF NOT EXISTS snoozed_until TIMESTAMPTZ NULL;

-- 2. Indices para queries comuns
CREATE INDEX IF NOT EXISTS idx_conversations_priority
  ON conversations_crmecoup (priority)
  WHERE priority IN ('high', 'urgent');

CREATE INDEX IF NOT EXISTS idx_conversations_snoozed_until
  ON conversations_crmecoup (snoozed_until)
  WHERE snoozed_until IS NOT NULL AND status = 'snoozed';

CREATE INDEX IF NOT EXISTS idx_conversations_waiting_since
  ON conversations_crmecoup (waiting_since)
  WHERE waiting_since IS NOT NULL;

-- 3. Atualizar status constraint (remover a antiga se existir, criar nova)
DO $$
BEGIN
  -- Tentar dropar constraint existente (ignora se nao existir)
  BEGIN
    ALTER TABLE conversations_crmecoup DROP CONSTRAINT IF EXISTS conversations_crmecoup_status_check;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  -- Adicionar nova constraint com 5 estados (assigned mantido para retrocompatibilidade)
  ALTER TABLE conversations_crmecoup
    ADD CONSTRAINT conversations_crmecoup_status_check
    CHECK (status IN ('open', 'assigned', 'pending', 'resolved', 'snoozed', 'closed'));
END;
$$;

-- 4. Adicionar priority CHECK constraint
DO $$
BEGIN
  BEGIN
    ALTER TABLE conversations_crmecoup DROP CONSTRAINT IF EXISTS conversations_crmecoup_priority_check;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  ALTER TABLE conversations_crmecoup
    ADD CONSTRAINT conversations_crmecoup_priority_check
    CHECK (priority IN ('low', 'medium', 'high', 'urgent'));
END;
$$;

-- 5. Adicionar message_type a messages_crmecoup para activity messages
ALTER TABLE messages_crmecoup
  ADD COLUMN IF NOT EXISTS message_type TEXT NOT NULL DEFAULT 'message';

DO $$
BEGIN
  BEGIN
    ALTER TABLE messages_crmecoup DROP CONSTRAINT IF EXISTS messages_crmecoup_message_type_check;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  ALTER TABLE messages_crmecoup
    ADD CONSTRAINT messages_crmecoup_message_type_check
    CHECK (message_type IN ('message', 'activity', 'system'));
END;
$$;

CREATE INDEX IF NOT EXISTS idx_messages_message_type
  ON messages_crmecoup (message_type)
  WHERE message_type != 'message';

-- 6. Comentarios
COMMENT ON COLUMN conversations_crmecoup.priority IS 'Prioridade: low, medium, high, urgent. Default: medium.';
COMMENT ON COLUMN conversations_crmecoup.waiting_since IS 'Timestamp de quando o cliente enviou a ultima msg sem resposta do agente. NULL = agente ja respondeu.';
COMMENT ON COLUMN conversations_crmecoup.first_reply_at IS 'Timestamp da primeira resposta do agente na conversa. Para metricas de first response time.';
COMMENT ON COLUMN conversations_crmecoup.snoozed_until IS 'Data/hora em que a conversa snoozed deve reaparecer. NULL = nao snoozed.';
COMMENT ON COLUMN messages_crmecoup.message_type IS 'Tipo: message (normal), activity (status change, assignment), system (automatico).';

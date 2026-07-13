-- Add is_read column to conversations table
ALTER TABLE conversations_crmecoup
ADD COLUMN is_read BOOLEAN NOT NULL DEFAULT false;

-- Create index for performance on read status queries
CREATE INDEX idx_conversations_is_read ON conversations_crmecoup(is_read, org_id);

-- Comment explaining the column
COMMENT ON COLUMN conversations_crmecoup.is_read IS 'Indica se a conversa foi lida pelo usuário. Usado para indicadores visuais (negrito)';

-- Mark existing conversations as read by default (to avoid breaking existing UI)
UPDATE conversations_crmecoup
SET is_read = true
WHERE assignee_id IS NOT NULL;

-- Add conversation_key column to conversations_crmecoup table
ALTER TABLE conversations_crmecoup
ADD COLUMN IF NOT EXISTS conversation_key TEXT;

-- Create index for faster lookups by conversation_key
CREATE INDEX IF NOT EXISTS idx_conversations_conversation_key
ON conversations_crmecoup(conversation_key)
WHERE conversation_key IS NOT NULL;

-- Add unique constraint to prevent duplicate conversation keys per org
CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_key_org_unique
ON conversations_crmecoup(org_id, conversation_key)
WHERE conversation_key IS NOT NULL;

-- Add platform column to conversations_crmecoup table
ALTER TABLE conversations_crmecoup
ADD COLUMN IF NOT EXISTS platform TEXT;

-- Create index for filtering by platform
CREATE INDEX IF NOT EXISTS idx_conversations_platform
ON conversations_crmecoup(platform)
WHERE platform IS NOT NULL;

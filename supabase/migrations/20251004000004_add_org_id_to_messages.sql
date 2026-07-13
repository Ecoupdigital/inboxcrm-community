-- Add org_id column to messages_crmecoup table
ALTER TABLE messages_crmecoup
ADD COLUMN IF NOT EXISTS org_id UUID REFERENCES organizations_crmecoup(id);

-- Create index for faster lookups by org_id
CREATE INDEX IF NOT EXISTS idx_messages_org_id
ON messages_crmecoup(org_id)
WHERE org_id IS NOT NULL;

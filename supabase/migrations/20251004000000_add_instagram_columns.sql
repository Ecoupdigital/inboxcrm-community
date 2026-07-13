-- Add Instagram columns to contacts_crmecoup table
ALTER TABLE contacts_crmecoup
ADD COLUMN IF NOT EXISTS instagram_id TEXT,
ADD COLUMN IF NOT EXISTS instagram_username TEXT;

-- Create index for faster lookups by instagram_id
CREATE INDEX IF NOT EXISTS idx_contacts_instagram_id ON contacts_crmecoup(instagram_id) WHERE instagram_id IS NOT NULL;

-- Add unique constraint to prevent duplicate Instagram contacts per org
CREATE UNIQUE INDEX IF NOT EXISTS idx_contacts_instagram_id_org_unique
ON contacts_crmecoup(org_id, instagram_id)
WHERE instagram_id IS NOT NULL;

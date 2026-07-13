-- Add contact_id column to messages_crmecoup table
ALTER TABLE messages_crmecoup
ADD COLUMN IF NOT EXISTS contact_id UUID REFERENCES contacts_crmecoup(id);

-- Create index for faster lookups by contact_id
CREATE INDEX IF NOT EXISTS idx_messages_contact_id
ON messages_crmecoup(contact_id)
WHERE contact_id IS NOT NULL;

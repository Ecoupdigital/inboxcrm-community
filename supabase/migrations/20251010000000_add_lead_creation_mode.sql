-- Migration: Add Lead Creation Mode Configuration
-- Description: Adds configuration to control automatic vs manual lead creation from conversations
-- Date: 2025-10-10

-- Add lead_creation_mode column to organizations table
ALTER TABLE organizations_crmecoup
ADD COLUMN IF NOT EXISTS lead_creation_mode TEXT DEFAULT 'automatic'
CHECK (lead_creation_mode IN ('automatic', 'manual'));

-- Add index for performance
CREATE INDEX IF NOT EXISTS idx_organizations_lead_creation_mode
ON organizations_crmecoup(lead_creation_mode);

-- Add comment to document the feature
COMMENT ON COLUMN organizations_crmecoup.lead_creation_mode IS
'Controla se leads são criados automaticamente (automatic) ou manualmente (manual) a partir de conversas.
Automatic: Deal é criado automaticamente quando conversa é iniciada (comportamento padrão).
Manual: Usuário deve criar lead manualmente através da interface do CustomerProfile.';

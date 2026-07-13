-- Migration: Add helper column and function for API key encryption management
-- The actual encryption happens in Edge Functions (AES-256-GCM via Web Crypto).
-- This migration adds a flag column to track encryption status.

-- Add column to track encryption status
ALTER TABLE ai_configurations_crmecoup
  ADD COLUMN IF NOT EXISTS is_key_encrypted BOOLEAN DEFAULT false;

-- Comment for documentation
COMMENT ON COLUMN ai_configurations_crmecoup.is_key_encrypted IS
  'True when api_key_encrypted contains an AES-256-GCM encrypted value (format: enc:v1:base64). False for legacy plaintext values.';

-- Utility: mark key as encrypted (admin use after running encrypt-existing-keys)
CREATE OR REPLACE FUNCTION mark_key_encrypted(p_config_id UUID)
RETURNS void AS $$
BEGIN
  UPDATE ai_configurations_crmecoup
  SET is_key_encrypted = true
  WHERE id = p_config_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

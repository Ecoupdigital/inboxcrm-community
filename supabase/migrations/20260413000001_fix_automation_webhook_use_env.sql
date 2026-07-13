-- Fix: Remove hardcoded service role key from call_automation_executor_simple
-- Credentials are now stored in app_config_internal table (RLS-protected, no policies = API-invisible)
-- Only SECURITY DEFINER functions can read it.

-- 1. Config table for internal secrets (not accessible via Supabase API)
CREATE TABLE IF NOT EXISTS app_config_internal (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE app_config_internal ENABLE ROW LEVEL SECURITY;
-- No policies = no API access. Only SECURITY DEFINER functions can SELECT.

-- 2. Insert config values (use ON CONFLICT for idempotency)
-- NOTE: After rotating credentials, UPDATE this table:
--   UPDATE app_config_internal SET value = 'new-key' WHERE key = 'service_role_key';
INSERT INTO app_config_internal (key, value) VALUES
  ('supabase_url', 'https://YOUR_PROJECT_REF.supabase.co')
ON CONFLICT (key) DO NOTHING;

-- service_role_key must be inserted manually via SQL Editor:
--   INSERT INTO app_config_internal (key, value) VALUES ('service_role_key', 'your-key-here')
--   ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

-- 3. Updated function reads from table instead of current_setting
CREATE OR REPLACE FUNCTION call_automation_executor_simple(
  p_automation_id UUID,
  p_execution_id UUID,
  p_trigger_data JSONB,
  p_context JSONB
)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_request_id BIGINT;
  v_supabase_url TEXT;
  v_service_role_key TEXT;
BEGIN
  SELECT value INTO v_service_role_key FROM app_config_internal WHERE key = 'service_role_key';
  SELECT value INTO v_supabase_url FROM app_config_internal WHERE key = 'supabase_url';

  IF v_supabase_url IS NULL OR v_supabase_url = '' THEN
    RAISE WARNING 'supabase_url not found in app_config_internal';
    RETURN NULL;
  END IF;

  IF v_service_role_key IS NULL OR v_service_role_key = '' THEN
    RAISE WARNING 'service_role_key not found in app_config_internal';
    RETURN NULL;
  END IF;

  SELECT net.http_post(
    url := v_supabase_url || '/functions/v1/automation-executor',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_service_role_key
    ),
    body := jsonb_build_object(
      'automation_id', p_automation_id,
      'execution_id', p_execution_id,
      'trigger_data', p_trigger_data,
      'context', p_context
    )
  ) INTO v_request_id;

  RETURN v_request_id;
END;
$$;

COMMENT ON FUNCTION call_automation_executor_simple IS
'Calls automation-executor via pg_net. Reads credentials from app_config_internal table (RLS-protected).';

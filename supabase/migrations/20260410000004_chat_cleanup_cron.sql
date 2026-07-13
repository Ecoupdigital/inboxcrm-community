-- Schedule chat-cleanup edge function to run daily at 03:00 UTC
-- Removes soft-deleted conversations and messages older than 90 days.

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- Store the CRON_SECRET in Supabase Vault so pg_cron can read it without leaking it in SQL.
-- (populated by a separate step — `SELECT vault.create_secret('<secret>', 'cron_secret');`)

-- Unschedule any existing job with the same name (idempotent)
DO $$
BEGIN
  PERFORM cron.unschedule('chat-cleanup-daily')
  WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'chat-cleanup-daily');
EXCEPTION
  WHEN others THEN NULL;
END $$;

-- Schedule the cleanup job.
-- Fetches the cron_secret from Supabase Vault on each run.
SELECT cron.schedule(
  'chat-cleanup-daily',
  '0 3 * * *', -- every day at 03:00 UTC
  $$
  SELECT net.http_post(
    url := 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/chat-cleanup',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1)
    ),
    body := '{}'::jsonb
  );
  $$
);

COMMENT ON EXTENSION pg_cron IS 'Scheduled task runner. Used by chat-cleanup-daily for soft delete retention.';

BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE OR REPLACE FUNCTION invoke_wacl_templates_sync_cron()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_supabase_url TEXT;
  v_cron_secret TEXT;
BEGIN
  SELECT decrypted_secret INTO v_supabase_url FROM vault.decrypted_secrets WHERE name = 'project_url' LIMIT 1;
  SELECT decrypted_secret INTO v_cron_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1;
  IF v_supabase_url IS NULL OR v_cron_secret IS NULL THEN
    RAISE WARNING '[wacl-templates-sync-cron] missing project_url or cron_secret in vault';
    RETURN;
  END IF;
  PERFORM net.http_post(
    url := v_supabase_url || '/functions/v1/whatsapp-cloud-templates-sync',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_cron_secret),
    body := '{}'::jsonb
  );
END;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'wacl-templates-sync-cron') THEN
    PERFORM cron.unschedule('wacl-templates-sync-cron');
  END IF;
END;
$$;

SELECT cron.schedule('wacl-templates-sync-cron', '0 */6 * * *', $$SELECT invoke_wacl_templates_sync_cron()$$);

COMMIT;

-- Fase 76-05 (trigger): pg_cron chama process-scheduled-messages 1x/min.
-- A edge function só envia para orgs com flag scheduled_send ON (default OFF = nada envia).

CREATE OR REPLACE FUNCTION trigger_scheduled_messages()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_supabase_url TEXT := current_setting('app.supabase_url', true);
  v_service_role_key TEXT := current_setting('app.service_role_key', true);
BEGIN
  IF v_supabase_url IS NULL OR v_service_role_key IS NULL THEN
    RAISE WARNING 'trigger_scheduled_messages: app.supabase_url/service_role_key não configurados';
    RETURN;
  END IF;
  PERFORM net.http_post(
    url := v_supabase_url || '/functions/v1/process-scheduled-messages',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_service_role_key),
    body := '{}'::jsonb
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION trigger_scheduled_messages() FROM PUBLIC, anon;

-- pg_cron 1x/min (idempotente)
SELECT cron.unschedule('process-scheduled-messages') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname='process-scheduled-messages');
SELECT cron.schedule('process-scheduled-messages', '* * * * *', 'SELECT trigger_scheduled_messages()');

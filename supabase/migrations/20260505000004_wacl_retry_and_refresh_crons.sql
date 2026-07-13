BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- ============================================================
-- Funcao: invoke_wacl_retry_failed_events
-- Chama a edge function retry-failed-webhook-events via pg_net
-- Executado a cada 5 minutos
-- ============================================================
CREATE OR REPLACE FUNCTION invoke_wacl_retry_failed_events()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_url TEXT;
  v_secret TEXT;
BEGIN
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'project_url' LIMIT 1;
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1;
  IF v_url IS NULL OR v_secret IS NULL THEN
    RAISE WARNING '[wacl-retry-failed-events] missing project_url or cron_secret in vault';
    RETURN;
  END IF;
  PERFORM net.http_post(
    url := v_url || '/functions/v1/retry-failed-webhook-events',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    body := '{}'::jsonb
  );
END;
$$;

-- ============================================================
-- Funcao: invoke_wacl_refresh_tokens
-- Chama a edge function whatsapp-cloud-refresh-tokens via pg_net
-- Executado uma vez por dia as 3am UTC
-- ============================================================
CREATE OR REPLACE FUNCTION invoke_wacl_refresh_tokens()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_url TEXT;
  v_secret TEXT;
BEGIN
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'project_url' LIMIT 1;
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1;
  IF v_url IS NULL OR v_secret IS NULL THEN
    RAISE WARNING '[wacl-refresh-tokens] missing project_url or cron_secret in vault';
    RETURN;
  END IF;
  PERFORM net.http_post(
    url := v_url || '/functions/v1/whatsapp-cloud-refresh-tokens',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    body := '{}'::jsonb
  );
END;
$$;

-- ============================================================
-- Agendamento: wacl-retry-failed-events (a cada 5 minutos)
-- ============================================================
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'wacl-retry-failed-events') THEN
    PERFORM cron.unschedule('wacl-retry-failed-events');
  END IF;
END;
$$;

SELECT cron.schedule('wacl-retry-failed-events', '*/5 * * * *', $$SELECT invoke_wacl_retry_failed_events()$$);

-- ============================================================
-- Agendamento: wacl-refresh-tokens (diario as 3am UTC)
-- ============================================================
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'wacl-refresh-tokens') THEN
    PERFORM cron.unschedule('wacl-refresh-tokens');
  END IF;
END;
$$;

SELECT cron.schedule('wacl-refresh-tokens', '0 3 * * *', $$SELECT invoke_wacl_refresh_tokens()$$);

COMMENT ON FUNCTION invoke_wacl_retry_failed_events() IS
  'Cron a cada 5 min. Chama retry-failed-webhook-events para reprocessar eventos whatsapp_cloud com erro (max 5 tentativas, depois abandoned).';

COMMENT ON FUNCTION invoke_wacl_refresh_tokens() IS
  'Cron diario 3am UTC. Chama whatsapp-cloud-refresh-tokens para renovar User Access Tokens proximos da expiracao (< 7 dias restantes).';

COMMIT;

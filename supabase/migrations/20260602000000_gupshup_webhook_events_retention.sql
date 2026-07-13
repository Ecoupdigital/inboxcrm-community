-- 20260602000000_gupshup_webhook_events_retention.sql
-- Fase 52-06: retention pg_cron pra gupshup_webhook_events_crmecoup
--
-- Politica:
--   - Eventos PROCESSED (processed=true) ha mais de 30 dias sao apagados
--   - Eventos FAILED (processed=false) sao preservados indefinidamente
--     pra audit/debug futuro (RLS so permite SELECT pra owner/admin)
--
-- Schedule: dia 1 de cada mes as 03:00 UTC (low traffic window)
--
-- Tabela criada em 20260526000000_whatsapp_gupshup_provider.sql:
--   gupshup_webhook_events_crmecoup (id, channel_id, org_id, event_type,
--     gupshup_message_id, payload_json, processed, processing_status,
--     error_message, retry_count, received_at, processed_at, ...)

-- Garantir extensao pg_cron habilitada (idempotente)
CREATE EXTENSION IF NOT EXISTS pg_cron;

-- Remove job antigo se existir (re-aplicacao da migration)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'gupshup-events-cleanup') THEN
    PERFORM cron.unschedule('gupshup-events-cleanup');
  END IF;
END $$;

-- Agenda job: dia 1 de cada mes as 03:00 UTC
SELECT cron.schedule(
  'gupshup-events-cleanup',
  '0 3 1 * *',
  $cron$
    DELETE FROM public.gupshup_webhook_events_crmecoup
    WHERE received_at < NOW() - INTERVAL '30 days'
      AND processed = true;
  $cron$
);

COMMENT ON EXTENSION pg_cron IS
  'pg_cron: scheduled cleanup de gupshup_webhook_events_crmecoup (Fase 52-06) + outros jobs do projeto';

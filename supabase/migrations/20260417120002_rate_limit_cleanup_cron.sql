-- ============================================================================
-- Migration: Rate Limit Cleanup Cron -- Fase 21
-- ============================================================================
-- Job diario (03:10 UTC) deleta buckets > 24h. Roda logo apos janelas de
-- maintenance tipicas pra nao competir I/O.
-- Ref: WL-21-05 / RESEARCH 2.3 cleanup
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pg_cron;

-- Idempotente: remove job anterior se ja existe
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'rate_limit_counters_cleanup') THEN
    PERFORM cron.unschedule('rate_limit_counters_cleanup');
  END IF;
END $$;

SELECT cron.schedule(
  'rate_limit_counters_cleanup',
  '10 3 * * *',
  $cron$
  DELETE FROM public.rate_limit_counters_crmecoup
  WHERE bucket_start < (now() - interval '24 hours');
  $cron$
);

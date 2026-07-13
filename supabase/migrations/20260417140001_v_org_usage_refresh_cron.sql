-- ============================================================================
-- Migration: v_org_usage Refresh Cron — Fase 21
-- ============================================================================
-- Refresh CONCURRENTLY hourly. Nao bloqueia SELECT durante refresh.
-- Ref: WL-21-08 / RESEARCH 3.7
-- Data: 2026-04-17
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_cron;

-- Idempotent: unschedule se ja existia
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'v_org_usage_refresh') THEN
    PERFORM cron.unschedule('v_org_usage_refresh');
    RAISE NOTICE 'v_org_usage_refresh: unscheduled previous job';
  END IF;
END $$;

-- Agendamento hourly (minuto 0) — REFRESH CONCURRENTLY nao bloqueia leitura
SELECT cron.schedule(
  'v_org_usage_refresh',
  '0 * * * *',
  $cron$REFRESH MATERIALIZED VIEW CONCURRENTLY public.v_org_usage_crmecoup;$cron$
);

-- Post-check: job agendado
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM cron.job
    WHERE jobname = 'v_org_usage_refresh'
    AND schedule = '0 * * * *'
  ) THEN
    RAISE EXCEPTION 'Post-check failed: v_org_usage_refresh not scheduled';
  END IF;

  RAISE NOTICE 'v_org_usage_refresh: scheduled at 0 * * * * (hourly)';
END $$;

COMMIT;

-- ============================================================================
-- Migration: Audit Log Retention Cron -- Fase 21 (Plano 21-04)
-- ============================================================================
-- Job diario 03:00 UTC que:
--   1. Cria particao do proximo-proximo mes (idempotente -- pula se ja existe)
--   2. Remove particoes > 365 dias via drop_old_audit_partitions()
-- Retencao LGPD: 365 dias (RESEARCH 2.2 item 5).
-- Ref: WL-21-04
-- Data: 2026-04-17
-- ============================================================================

BEGIN;

-- Garantir pg_cron instalado (ja deveria estar, mas idempotente)
CREATE EXTENSION IF NOT EXISTS pg_cron;

-- Remover job anterior se existe (idempotencia pra re-exec da migration)
SELECT cron.unschedule('audit_log_daily_maintenance')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'audit_log_daily_maintenance');

-- Agendar job diario 03:00 UTC
-- Cria particao do mes+2 pra garantir buffer (se rodar dia 31, o mes+1 ja existe pelo bootstrap)
SELECT cron.schedule(
  'audit_log_daily_maintenance',
  '0 3 * * *',
  $cron$
  SELECT public.create_audit_partition(
    (date_trunc('month', now()) + interval '2 months')::date
  );
  SELECT public.drop_old_audit_partitions();
  $cron$
);

-- ========================================================================
-- POST-CHECK FAIL-FAST
-- ========================================================================

DO $$
DECLARE
  v_job_exists boolean;
  v_job_active boolean;
  v_schedule text;
BEGIN
  SELECT EXISTS(SELECT 1 FROM cron.job WHERE jobname = 'audit_log_daily_maintenance')
    INTO v_job_exists;
  IF NOT v_job_exists THEN
    RAISE EXCEPTION 'POST-CHECK FAIL: audit_log_daily_maintenance job nao registrado';
  END IF;

  SELECT active, schedule INTO v_job_active, v_schedule
  FROM cron.job WHERE jobname = 'audit_log_daily_maintenance';

  IF NOT v_job_active THEN
    RAISE EXCEPTION 'POST-CHECK FAIL: audit_log_daily_maintenance job nao esta ativo';
  END IF;

  IF v_schedule IS DISTINCT FROM '0 3 * * *' THEN
    RAISE EXCEPTION 'POST-CHECK FAIL: schedule = % (esperado 0 3 * * *)', v_schedule;
  END IF;

  RAISE NOTICE 'POST-CHECK OK: job agendado (active=%, schedule=%)', v_job_active, v_schedule;
END $$;

COMMIT;

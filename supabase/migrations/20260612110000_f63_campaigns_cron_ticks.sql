-- ============================================================================
-- Migration: Crons do motor de campanhas — Fase 63 / Onda 2
-- ============================================================================
-- ATENÇÃO: Aplicar SOMENTE APÓS o deploy da nova Edge Function campaigns-process.
--
-- 1. campaigns-process-tick: 1x/min chama process_batch via HTTP (x-cron-secret).
--    Processa campanhas 'running' com mensagens queued em lotes de ~50s.
-- 2. campaigns-scheduler-tick: 1x/min dispara start_campaign das campanhas scheduled
--    com scheduled_at vencido (via dispatch_due_scheduled_campaigns — 63-01).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- ============================================================
-- Job 1: campaigns-process-tick (worker de lotes HTTP)
-- ============================================================

-- Unschedule idempotente
DO $$
BEGIN
  PERFORM cron.unschedule('campaigns-process-tick')
  WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'campaigns-process-tick');
EXCEPTION
  WHEN others THEN NULL;
END $$;

SELECT cron.schedule(
  'campaigns-process-tick',
  '* * * * *',
  $$
  SELECT net.http_post(
    url := 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/campaigns-process',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1)
    ),
    body := '{"action":"process_batch"}'::jsonb,
    timeout_milliseconds := 120000
  );
  $$
);

-- ============================================================
-- Job 2: campaigns-scheduler-tick (dispara scheduled vencidas)
-- ============================================================

-- Unschedule idempotente
DO $$
BEGIN
  PERFORM cron.unschedule('campaigns-scheduler-tick')
  WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'campaigns-scheduler-tick');
EXCEPTION
  WHEN others THEN NULL;
END $$;

SELECT cron.schedule(
  'campaigns-scheduler-tick',
  '* * * * *',
  'SELECT dispatch_due_scheduled_campaigns()'
);

-- ============================================================
-- Verificacao pos-install: ambos os jobs devem existir e estar ativos
-- ============================================================
DO $$
DECLARE
  v_tick_active    boolean;
  v_tick_schedule  text;
  v_sched_active   boolean;
  v_sched_schedule text;
BEGIN
  SELECT active, schedule INTO v_tick_active, v_tick_schedule
  FROM cron.job WHERE jobname = 'campaigns-process-tick';

  IF v_tick_active IS NULL THEN
    RAISE EXCEPTION 'campaigns-process-tick job nao foi criado';
  END IF;

  IF NOT v_tick_active THEN
    RAISE EXCEPTION 'campaigns-process-tick job criado inativo (active=false)';
  END IF;

  SELECT active, schedule INTO v_sched_active, v_sched_schedule
  FROM cron.job WHERE jobname = 'campaigns-scheduler-tick';

  IF v_sched_active IS NULL THEN
    RAISE EXCEPTION 'campaigns-scheduler-tick job nao foi criado';
  END IF;

  IF NOT v_sched_active THEN
    RAISE EXCEPTION 'campaigns-scheduler-tick job criado inativo (active=false)';
  END IF;

  RAISE NOTICE 'campaigns-process-tick OK (schedule=%, active=%)', v_tick_schedule, v_tick_active;
  RAISE NOTICE 'campaigns-scheduler-tick OK (schedule=%, active=%)', v_sched_schedule, v_sched_active;
END$$;

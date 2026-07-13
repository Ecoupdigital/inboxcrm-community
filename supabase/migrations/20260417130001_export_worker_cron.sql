-- ============================================================================
-- Migration: Export Worker Cron — Fase 21
-- ============================================================================
-- Agenda chamada HTTP da Edge Function export-org-data-worker a cada 1min.
-- Cada execucao processa no maximo 1 job (fila FIFO via claim_export_job RPC).
-- CRON_SECRET lido do vault (mesma pattern de chat-cleanup).
-- Ref: WL-21-06 / RESEARCH 3.5
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- Unschedule idempotente
DO $$
BEGIN
  PERFORM cron.unschedule('export-org-data-worker-tick')
  WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'export-org-data-worker-tick');
EXCEPTION
  WHEN others THEN NULL;
END $$;

-- Agenda a cada 1min.
-- Fire-and-forget: pg_net.http_post e assincrono; se worker nao responder rapido,
-- proximo tick dispara de novo. Worker e idempotente (claim_export_job FOR UPDATE SKIP LOCKED).
SELECT cron.schedule(
  'export-org-data-worker-tick',
  '* * * * *',  -- every minute
  $$
  SELECT net.http_post(
    url := 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/export-org-data-worker',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1)
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
  $$
);

-- Verificacao pos-install
DO $$
DECLARE
  v_job_active boolean;
  v_schedule text;
BEGIN
  SELECT active, schedule INTO v_job_active, v_schedule
  FROM cron.job WHERE jobname = 'export-org-data-worker-tick';

  IF v_job_active IS NULL THEN
    RAISE EXCEPTION 'export-org-data-worker-tick job nao foi criado';
  END IF;

  IF NOT v_job_active THEN
    RAISE EXCEPTION 'export-org-data-worker-tick job criado inativo (active=false)';
  END IF;

  RAISE NOTICE 'export-org-data-worker-tick scheduled OK (schedule=%, active=%)', v_schedule, v_job_active;
END$$;

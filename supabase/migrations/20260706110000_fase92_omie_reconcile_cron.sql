-- Fase 92 Plano 03: cron de reconciliacao/retry da integracao Omie (5 em 5 minutos).
-- Padrao hibrido A+B (docs/standalone/CRON_JOBS.md, ver campaigns-scheduler-tick em
-- 20260612100000/20260612110000): url de app_config_internal, secret do Vault
-- (cron_secret), net.http_post com header x-cron-secret. Early exit barato:
-- sem integracao Omie ativa, a funcao nao faz nenhuma chamada HTTP.

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE OR REPLACE FUNCTION public.invoke_omie_sync_reconcile()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_url text;
  v_secret text;
BEGIN
  -- Early exit: sem nenhuma org com integracao Omie ativa, nao faz HTTP.
  IF NOT EXISTS (SELECT 1 FROM public.omie_integrations_crmecoup WHERE is_active = true) THEN
    RETURN;
  END IF;

  SELECT value INTO v_url FROM app_config_internal WHERE key = 'supabase_url';
  SELECT decrypted_secret INTO v_secret
    FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1;

  IF v_url IS NULL OR v_secret IS NULL THEN
    RAISE WARNING 'invoke_omie_sync_reconcile: config ausente (app_config_internal.supabase_url ou vault cron_secret)';
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := v_url || '/functions/v1/omie-sync',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    body := jsonb_build_object('mode', 'reconcile'),
    timeout_milliseconds := 30000
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.invoke_omie_sync_reconcile() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invoke_omie_sync_reconcile() TO service_role;

-- ============================================================
-- Job: omie-sync-reconcile (5 em 5 minutos)
-- ============================================================

-- Unschedule idempotente (mesmo padrao de 20260612110000).
DO $$
BEGIN
  PERFORM cron.unschedule('omie-sync-reconcile')
  WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'omie-sync-reconcile');
EXCEPTION
  WHEN others THEN NULL;
END $$;

SELECT cron.schedule(
  'omie-sync-reconcile',
  '*/5 * * * *',
  'SELECT public.invoke_omie_sync_reconcile()'
);

-- ============================================================
-- Verificacao pos-install: job deve existir e estar ativo
-- ============================================================
DO $$
DECLARE
  v_active   boolean;
  v_schedule text;
BEGIN
  SELECT active, schedule INTO v_active, v_schedule
  FROM cron.job WHERE jobname = 'omie-sync-reconcile';

  IF v_active IS NULL THEN
    RAISE EXCEPTION 'omie-sync-reconcile job nao foi criado';
  END IF;

  IF NOT v_active THEN
    RAISE EXCEPTION 'omie-sync-reconcile job criado inativo (active=false)';
  END IF;

  RAISE NOTICE 'omie-sync-reconcile OK (schedule=%, active=%)', v_schedule, v_active;
END $$;

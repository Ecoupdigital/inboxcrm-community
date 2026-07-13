-- Fase 93 Plano 04: cron do import incremental diario do Omie (alimenta o RFM).
-- MODULO B2B/PINCBAR-ONLY. NUNCA aplicar no SaaS (YOUR_PROJECT_REF).
-- Deploy SO na instancia ExampleCorp (YOUR_PROJECT_REF) via psql + INSERT em
-- schema_migrations, owner-gated (ver 93-06 runbook). Tudo aditivo, flag OFF
-- ate a integracao Omie estar ativa (early-exit abaixo).
--
-- Padrao hibrido A+B (gabarito 20260706110000_fase92_omie_reconcile_cron.sql):
-- url de app_config_internal, secret do Vault (cron_secret), net.http_post
-- com header x-cron-secret. Early exit barato: sem integracao Omie ativa, a
-- funcao nao faz nenhuma chamada HTTP.
--
-- Roda 05:15, ANTES do recompute RFM de 93-03 (05:30), pra pedido lancado
-- direto no Omie (fora do CRM) entrar no RFM do mesmo dia.

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE OR REPLACE FUNCTION public.invoke_omie_incremental_import()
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
    RAISE WARNING 'invoke_omie_incremental_import: config ausente (app_config_internal.supabase_url ou vault cron_secret)';
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := v_url || '/functions/v1/omie-import',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    body := jsonb_build_object('mode', 'incremental'),
    timeout_milliseconds := 55000
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.invoke_omie_incremental_import() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invoke_omie_incremental_import() TO service_role;

-- ============================================================
-- Job: omie-incremental-import (diario, 05:15)
-- ============================================================

-- Unschedule idempotente (mesmo padrao de 20260706110000).
DO $$
BEGIN
  PERFORM cron.unschedule('omie-incremental-import')
  WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'omie-incremental-import');
EXCEPTION
  WHEN others THEN NULL;
END $$;

SELECT cron.schedule(
  'omie-incremental-import',
  '15 5 * * *',
  'SELECT public.invoke_omie_incremental_import()'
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
  FROM cron.job WHERE jobname = 'omie-incremental-import';

  IF v_active IS NULL THEN
    RAISE EXCEPTION 'omie-incremental-import job nao foi criado';
  END IF;

  IF NOT v_active THEN
    RAISE EXCEPTION 'omie-incremental-import job criado inativo (active=false)';
  END IF;

  RAISE NOTICE 'omie-incremental-import OK (schedule=%, active=%)', v_schedule, v_active;
END $$;

-- ============================================================================
-- Migration: Storage Bytes Cron — Fase 22 (Plano 22-02)
-- ============================================================================
-- Funcao recalculate_storage_bytes() + pg_cron daily 03:20 UTC.
-- Usa heuristica RESEARCH 5.3: storage.objects.name LIKE '%/<org_id>/%'
-- Ref: WL-22-04 / RESEARCH 4.2
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pg_cron;

CREATE OR REPLACE FUNCTION public.recalculate_storage_bytes()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_period char(7) := to_char(now(), 'YYYY-MM');
  r record;
BEGIN
  FOR r IN
    SELECT o.id AS org_id,
           COALESCE((
             SELECT SUM((obj.metadata->>'size')::bigint)
             FROM storage.objects obj
             WHERE obj.name LIKE '%/' || o.id::text || '/%'
                OR obj.name LIKE o.id::text || '/%'
           ), 0) AS total_bytes
    FROM public.organizations_crmecoup o
    WHERE o.billing_status != 'canceled'
  LOOP
    INSERT INTO public.usage_counters_crmecoup(org_id, period, metric, value, last_updated)
    VALUES (r.org_id, v_period, 'storage_bytes', r.total_bytes, now())
    ON CONFLICT (org_id, period, metric)
    DO UPDATE SET value = EXCLUDED.value, last_updated = now();
  END LOOP;

  RAISE NOTICE 'recalculate_storage_bytes() atualizou usage_counters para %', v_period;
EXCEPTION WHEN OTHERS THEN
  -- Nao bloquear outras operations em caso de erro (storage.objects indisponivel, etc)
  RAISE WARNING 'recalculate_storage_bytes falhou: %', SQLERRM;
END;
$$;

REVOKE ALL ON FUNCTION public.recalculate_storage_bytes() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recalculate_storage_bytes() TO service_role;

-- Cron job idempotente
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'storage_bytes_recalc_daily') THEN
    PERFORM cron.unschedule('storage_bytes_recalc_daily');
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'storage_bytes_recalc_daily',
  '20 3 * * *',  -- 03:20 UTC daily
  $$SELECT public.recalculate_storage_bytes()$$
);

-- Post-check
DO $$
DECLARE v_func_exists boolean; v_job_active boolean;
BEGIN
  SELECT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'recalculate_storage_bytes') INTO v_func_exists;
  IF NOT v_func_exists THEN RAISE EXCEPTION 'Funcao nao criada'; END IF;

  SELECT active INTO v_job_active FROM cron.job WHERE jobname = 'storage_bytes_recalc_daily';
  IF v_job_active IS NOT TRUE THEN RAISE EXCEPTION 'Cron job inativo ou nao criado'; END IF;

  RAISE NOTICE 'Post-check 22-02 migration 3 (storage cron): OK';
END $$;

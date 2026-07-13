-- =====================================================================
-- Fase 24 Plano 24-08: pg_cron REFRESH MATERIALIZED VIEW CONCURRENTLY
-- Refresh diario 04:30 UTC da v_admin_reseller_mrr_monthly.
-- =====================================================================
BEGIN;

CREATE OR REPLACE FUNCTION public.v_admin_reseller_mrr_monthly_refresh()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_catalog
AS $$ BEGIN
  REFRESH MATERIALIZED VIEW CONCURRENTLY public.v_admin_reseller_mrr_monthly;
END; $$;

REVOKE ALL ON FUNCTION public.v_admin_reseller_mrr_monthly_refresh() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.v_admin_reseller_mrr_monthly_refresh() TO service_role;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname='v-admin-reseller-mrr-monthly-refresh') THEN
    PERFORM cron.unschedule('v-admin-reseller-mrr-monthly-refresh');
  END IF;
END $$;

SELECT cron.schedule(
  'v-admin-reseller-mrr-monthly-refresh',
  '30 4 * * *',
  $$ SELECT public.v_admin_reseller_mrr_monthly_refresh(); $$
);

DO $$ DECLARE v int; BEGIN
  SELECT COUNT(*) INTO v FROM cron.job WHERE jobname='v-admin-reseller-mrr-monthly-refresh' AND active=true;
  IF v != 1 THEN RAISE EXCEPTION 'Cron not scheduled'; END IF;
END $$;

COMMIT;

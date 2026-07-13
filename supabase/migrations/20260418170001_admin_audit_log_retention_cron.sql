-- =====================================================================
-- Fase 24 Plano 24-05: admin_audit_log retention 365d
-- =====================================================================
-- Cron diario 03:30 UTC deleta linhas created_at < NOW() - 365d.
-- Justificativa: LGPD + bounded storage. Audit eventos mais antigos que
-- 1 ano sao arquivados fora do banco (export manual pelo super_admin se
-- necessario antes do delete).
-- =====================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.admin_audit_log_retention()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_deleted int;
BEGIN
  DELETE FROM public.admin_audit_log_crmecoup
   WHERE created_at < NOW() - INTERVAL '365 days';
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF v_deleted > 0 THEN
    RAISE NOTICE 'admin_audit_log_retention: deleted % rows older than 365d', v_deleted;
  END IF;
  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_audit_log_retention()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_audit_log_retention()
  TO service_role;

COMMENT ON FUNCTION public.admin_audit_log_retention() IS
  'Fase 24-05: DELETE linhas > 365d de admin_audit_log_crmecoup. Schedulado via pg_cron admin-audit-log-retention 03:30 UTC diario.';

-- Unschedule previous (idempotent) + schedule novo
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'admin-audit-log-retention') THEN
    PERFORM cron.unschedule('admin-audit-log-retention');
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'cron.unschedule failed (non-fatal): %', SQLERRM;
END $$;

SELECT cron.schedule(
  'admin-audit-log-retention',
  '30 3 * * *',
  $cron$ SELECT public.admin_audit_log_retention(); $cron$
);

-- Post-check
DO $$
DECLARE v_c int;
BEGIN
  SELECT COUNT(*) INTO v_c
    FROM cron.job
   WHERE jobname = 'admin-audit-log-retention'
     AND active  = true;
  IF v_c != 1 THEN
    RAISE EXCEPTION 'cron admin-audit-log-retention not scheduled (active count=%)', v_c;
  END IF;
  RAISE NOTICE 'Post-check 24-05 retention cron: OK (1 active job scheduled)';
END $$;

COMMIT;

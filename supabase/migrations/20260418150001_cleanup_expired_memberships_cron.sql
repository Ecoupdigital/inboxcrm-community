-- =====================================================================
-- Fase 24 Plano 24-03: pg_cron cleanup-expired-memberships (5 min)
-- =====================================================================
-- Remove memberships com expires_at < NOW (impersonation expirada).
-- Roda a cada 5 min, SECURITY DEFINER, restricted ao service_role.
--
-- Ref: WL-24-03 / 24-CONTEXT.md
-- =====================================================================
BEGIN;

CREATE OR REPLACE FUNCTION public.cleanup_expired_memberships()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE v_deleted int;
BEGIN
  DELETE FROM public.memberships_crmecoup
  WHERE expires_at IS NOT NULL
    AND expires_at < (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF v_deleted > 0 THEN
    RAISE NOTICE 'cleanup_expired_memberships: deleted % rows', v_deleted;
  END IF;
  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_expired_memberships() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_memberships() TO service_role;

-- Schedule: every 5 minutes. Idempotent: unschedule se ja existe.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cleanup-expired-memberships') THEN
    PERFORM cron.unschedule('cleanup-expired-memberships');
  END IF;
  PERFORM cron.schedule(
    'cleanup-expired-memberships',
    '*/5 * * * *',
    $sql$ SELECT public.cleanup_expired_memberships(); $sql$
  );
END $$;

-- Post-check
DO $$
DECLARE v_count int;
BEGIN
  SELECT COUNT(*) INTO v_count FROM cron.job
  WHERE jobname = 'cleanup-expired-memberships' AND active = true;
  IF v_count != 1 THEN RAISE EXCEPTION 'cron cleanup-expired-memberships not scheduled'; END IF;
END $$;

COMMIT;

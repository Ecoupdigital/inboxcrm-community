-- ============================================================================
-- Migration 23-08: reseller_impersonation_log + email_invalid
-- ============================================================================
-- Fase 23 (Plano 23-08): hardening extras
-- - Tabela reseller_impersonation_log_crmecoup (substitui console.info de 22-09)
-- - Coluna email_invalid em organizations_crmecoup (flip via resend-webhook em
--   bounce permanente — monitoring-only, nao auto-suspend)
-- - Retention 180d via pg_cron (alinhado com LGPD)
-- ============================================================================

BEGIN;

-- 1. Tabela reseller_impersonation_log_crmecoup
CREATE TABLE IF NOT EXISTS public.reseller_impersonation_log_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  actor_org_id UUID REFERENCES public.organizations_crmecoup(id) ON DELETE SET NULL,
  impersonated_org_id UUID NOT NULL REFERENCES public.organizations_crmecoup(id) ON DELETE CASCADE,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ DEFAULT NULL,
  reason TEXT DEFAULT NULL,
  ip TEXT DEFAULT NULL,
  user_agent TEXT DEFAULT NULL,
  metadata_jsonb JSONB DEFAULT '{}'::jsonb
);

COMMENT ON TABLE public.reseller_impersonation_log_crmecoup IS
  'Audit trail persistente para impersonacao de clientes por resellers/super_admins. Retention 180d via cron cleanup-impersonation-log.';

CREATE INDEX IF NOT EXISTS idx_rimp_actor
  ON public.reseller_impersonation_log_crmecoup (actor_user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_rimp_impersonated
  ON public.reseller_impersonation_log_crmecoup (impersonated_org_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_rimp_started
  ON public.reseller_impersonation_log_crmecoup (started_at DESC);

-- 2. RLS
ALTER TABLE public.reseller_impersonation_log_crmecoup ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "rimp_super_admin_all" ON public.reseller_impersonation_log_crmecoup;
CREATE POLICY "rimp_super_admin_all"
  ON public.reseller_impersonation_log_crmecoup
  FOR ALL
  TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()))
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

DROP POLICY IF EXISTS "rimp_actor_select" ON public.reseller_impersonation_log_crmecoup;
CREATE POLICY "rimp_actor_select"
  ON public.reseller_impersonation_log_crmecoup
  FOR SELECT
  TO authenticated
  USING (actor_user_id = auth.uid());

DROP POLICY IF EXISTS "rimp_actor_insert" ON public.reseller_impersonation_log_crmecoup;
CREATE POLICY "rimp_actor_insert"
  ON public.reseller_impersonation_log_crmecoup
  FOR INSERT
  TO authenticated
  WITH CHECK (actor_user_id = auth.uid());

DROP POLICY IF EXISTS "rimp_actor_update" ON public.reseller_impersonation_log_crmecoup;
CREATE POLICY "rimp_actor_update"
  ON public.reseller_impersonation_log_crmecoup
  FOR UPDATE
  TO authenticated
  USING (actor_user_id = auth.uid())
  WITH CHECK (actor_user_id = auth.uid());

-- 3. Coluna email_invalid em organizations_crmecoup (resend-webhook flip)
ALTER TABLE public.organizations_crmecoup
  ADD COLUMN IF NOT EXISTS email_invalid BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN public.organizations_crmecoup.email_invalid IS
  'True quando Resend reporta bounce permanente (hard) ou complaint no email do owner/reseller_admin. Nao suspende auto — flag monitoring-only para manual review.';

-- 4. Cron retention 180d
CREATE OR REPLACE FUNCTION public.cleanup_impersonation_log()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM public.reseller_impersonation_log_crmecoup
  WHERE started_at < NOW() - INTERVAL '180 days';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.cleanup_impersonation_log() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_impersonation_log() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cleanup-impersonation-log') THEN
    PERFORM cron.unschedule('cleanup-impersonation-log');
  END IF;
  PERFORM cron.schedule(
    'cleanup-impersonation-log',
    '0 4 * * *',
    $sql$ SELECT public.cleanup_impersonation_log(); $sql$
  );
END $$;

-- Post-check
DO $$
DECLARE
  v_p int;
  v_c int;
  v_col int;
BEGIN
  SELECT count(*) INTO v_p
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'reseller_impersonation_log_crmecoup';
  IF v_p < 4 THEN
    RAISE EXCEPTION 'Expected 4 RLS policies on reseller_impersonation_log_crmecoup, got %', v_p;
  END IF;

  SELECT count(*) INTO v_col
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'organizations_crmecoup'
    AND column_name = 'email_invalid';
  IF v_col != 1 THEN
    RAISE EXCEPTION 'Expected email_invalid column on organizations_crmecoup';
  END IF;

  SELECT count(*) INTO v_c
  FROM cron.job
  WHERE jobname = 'cleanup-impersonation-log' AND active = true;
  IF v_c != 1 THEN
    RAISE EXCEPTION 'cron cleanup-impersonation-log not active';
  END IF;

  RAISE NOTICE 'Post-check 23-08: OK (4+ policies, email_invalid column, cron active)';
END $$;

COMMIT;

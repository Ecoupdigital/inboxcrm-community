-- =====================================================================
-- Fase 24 Plano 24-03: expires_at em memberships (impersonation temp)
-- =====================================================================
-- Contexto:
--   super_admin precisa impersonar reseller por tempo limitado (60min).
--   Solucao: INSERT membership com role=reseller_admin + expires_at (unix ms).
--   Cron cleanup-expired-memberships (migration B) apaga linhas expiradas
--   a cada 5 min.
--
--   expires_at IS NULL  => membership permanente (comportamento atual)
--   expires_at < NOW_ms => elegivel para cleanup
--
-- Ref: WL-24-03 / 24-CONTEXT.md > Decisoes > Acoes executivas > impersonate
-- =====================================================================
BEGIN;

ALTER TABLE public.memberships_crmecoup
  ADD COLUMN IF NOT EXISTS expires_at BIGINT NULL;

COMMENT ON COLUMN public.memberships_crmecoup.expires_at IS
  'Unix epoch ms. Se nao-null, membership e temporario (ex: super_admin impersonando reseller). Cron cleanup-expired-memberships remove onde expires_at < NOW_ms.';

CREATE INDEX IF NOT EXISTS idx_memberships_expires_at
  ON public.memberships_crmecoup (expires_at)
  WHERE expires_at IS NOT NULL;

-- Post-check fail-fast
DO $$
DECLARE v_col_exists BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='memberships_crmecoup' AND column_name='expires_at'
  ) INTO v_col_exists;
  IF NOT v_col_exists THEN RAISE EXCEPTION 'expires_at column missing'; END IF;
END $$;

COMMIT;

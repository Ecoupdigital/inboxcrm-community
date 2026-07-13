-- ============================================================================
-- Migration 23-05: account_status_jsonb em organizations_crmecoup
-- ============================================================================
-- Shape: { documentation: {status, updated_at, rejected_reason?}, commercialInfo: {...},
--         bankAccountInfo: {...}, general: {status, updated_at} }
-- Atualizada via webhooks ACCOUNT_STATUS_* em asaas-subaccount-webhook.
--
-- Obs.: A coluna account_status_jsonb ja foi criada em 23-03
-- (20260418100000_asaas_subaccount_created_at.sql) como preparacao.
-- Esta migration usa IF NOT EXISTS e e idempotente; adiciona apenas o index GIN
-- que estava faltando pra queries eficientes sobre o JSONB.
-- ============================================================================

BEGIN;

-- Ja criada em 23-03, mas garantimos idempotencia
ALTER TABLE public.organizations_crmecoup
  ADD COLUMN IF NOT EXISTS account_status_jsonb JSONB DEFAULT '{}'::jsonb NOT NULL;

COMMENT ON COLUMN public.organizations_crmecoup.account_status_jsonb IS
  'Status granular KYC da subconta Asaas. Chaves: documentation, commercialInfo, bankAccountInfo, general. Cada {status, updated_at, rejected_reason?}. Atualizado via webhooks ACCOUNT_STATUS_*.';

-- Index GIN pra queries tipo `account_status_jsonb->'documentation'->>'status' = 'APPROVED'`
CREATE INDEX IF NOT EXISTS idx_organizations_account_status_gin
  ON public.organizations_crmecoup USING gin (account_status_jsonb);

-- Post-check
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='organizations_crmecoup' AND column_name='account_status_jsonb'
  ) THEN
    RAISE EXCEPTION 'Post-check failed: account_status_jsonb column missing';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname='public' AND tablename='organizations_crmecoup' AND indexname='idx_organizations_account_status_gin'
  ) THEN
    RAISE EXCEPTION 'Post-check failed: idx_organizations_account_status_gin missing';
  END IF;
  RAISE NOTICE 'Post-check 23-05: OK';
END $$;

COMMIT;

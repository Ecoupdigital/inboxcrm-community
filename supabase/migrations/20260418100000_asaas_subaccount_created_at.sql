-- ============================================================================
-- Fase 23 / Plano 23-03: Track when Asaas subaccount was provisioned
-- ============================================================================
-- Adiciona:
--   - asaas_subaccount_created_at TIMESTAMPTZ: timestamp de provisionamento,
--     usado pelo Edge Function asaas-kyc-status pra aplicar delay 15s grace
--     (Asaas roda validacao Receita Federal automatica nos primeiros ~10-15s
--      pos POST /v3/accounts; chamar GET /myAccount/documents nesse periodo
--      pode retornar docs PENDING que sumirao apos a validacao).
--   - account_status_jsonb JSONB: snapshot do objeto accountStatus retornado
--     pela Asaas, atualizado via webhooks ACCOUNT_STATUS_*. Estrutura:
--       {
--         documentation: { status, updated_at, rejected_reason? },
--         commercialInfo: { status, updated_at, rejected_reason? },
--         bankAccountInfo: { status, updated_at, rejected_reason? },
--         general: { status, updated_at }
--       }
--     Usado pela UI de KYC (23-04) e pelo bloqueio de rota /app/client-payments (23-07).
-- ============================================================================

BEGIN;

ALTER TABLE public.organizations_crmecoup
  ADD COLUMN IF NOT EXISTS asaas_subaccount_created_at TIMESTAMPTZ DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS account_status_jsonb JSONB DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.organizations_crmecoup.asaas_subaccount_created_at IS
  'Fase 23: timestamp de quando a subconta Asaas foi criada (POST /v3/accounts). Usado pra aplicar delay 15s grace pre-consulta KYC (Receita Federal validation).';

COMMENT ON COLUMN public.organizations_crmecoup.account_status_jsonb IS
  'Fase 23: snapshot do accountStatus da subconta Asaas. Atualizado via webhooks ACCOUNT_STATUS_*. Shape: { documentation, commercialInfo, bankAccountInfo, general } cada um com { status, updated_at, rejected_reason? }.';

-- Backfill best-effort: orgs que ja tem subaccount_id assumem creation ha >>15s
-- (ja passaram pela grace; queries KYC nao devem ficar bloqueadas)
UPDATE public.organizations_crmecoup
SET asaas_subaccount_created_at = NOW() - INTERVAL '1 hour'
WHERE asaas_subaccount_id IS NOT NULL
  AND asaas_subaccount_created_at IS NULL;

-- Post-check fail-fast
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'organizations_crmecoup'
      AND column_name = 'asaas_subaccount_created_at'
  ) THEN
    RAISE EXCEPTION 'Post-check failed: asaas_subaccount_created_at column missing';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'organizations_crmecoup'
      AND column_name = 'account_status_jsonb'
  ) THEN
    RAISE EXCEPTION 'Post-check failed: account_status_jsonb column missing';
  END IF;
  RAISE NOTICE 'Post-check 23-03: OK (asaas_subaccount_created_at + account_status_jsonb columns exist)';
END $$;

COMMIT;

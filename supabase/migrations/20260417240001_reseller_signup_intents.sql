-- ============================================================================
-- Migration: reseller_signup_intents_crmecoup -- Fase 22 (Plano 22-08)
-- ============================================================================
-- Tabela que persiste intencoes de signup reseller (form publico) enquanto
-- aguardamos PAYMENT_CONFIRMED do paymentLink criado na Asaas.
--
-- Fluxo:
--   1. Aluno POST /reseller-signup -> insere row status='pending' + paymentLink
--   2. Aluno paga no Asaas -> webhook PAYMENT_CONFIRMED com externalReference=reseller_signup_<id>
--   3. asaas-webhook branch de provisioning: cria auth.user + org reseller + membership + subconta
--   4. UPDATE intent status='provisioned' + provisioned_org_id
--
-- RLS: super_admin-only (tabela contem PII nao-ainda-persistida em org estruturada).
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.reseller_signup_intents_crmecoup (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL,
  cpf_cnpj text NOT NULL,
  phone text,
  plan_slug text NOT NULL,
  payment_link_id text,
  payment_link_url text,
  asaas_customer_id text,
  asaas_payment_id text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','paid','provisioned','failed','expired')),
  provisioned_org_id uuid REFERENCES public.organizations_crmecoup(id) ON DELETE SET NULL,
  error text,
  ip_address inet,
  user_agent text,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '1 hour'),
  paid_at timestamptz,
  provisioned_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.reseller_signup_intents_crmecoup IS
  'Fase 22-08: intencoes de signup reseller aguardando pagamento. Provisioning ocorre via asaas-webhook PAYMENT_CONFIRMED com externalReference=reseller_signup_<id>.';

CREATE INDEX IF NOT EXISTS idx_reseller_signup_intents_email
  ON public.reseller_signup_intents_crmecoup (email);
CREATE INDEX IF NOT EXISTS idx_reseller_signup_intents_status
  ON public.reseller_signup_intents_crmecoup (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reseller_signup_intents_payment_id
  ON public.reseller_signup_intents_crmecoup (asaas_payment_id)
  WHERE asaas_payment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_reseller_signup_intents_payment_link
  ON public.reseller_signup_intents_crmecoup (payment_link_id)
  WHERE payment_link_id IS NOT NULL;

ALTER TABLE public.reseller_signup_intents_crmecoup ENABLE ROW LEVEL SECURITY;

-- super_admin full access (le/escreve); inserts reais vem de service_role via Edge Function.
DROP POLICY IF EXISTS reseller_intents_super_admin ON public.reseller_signup_intents_crmecoup;
CREATE POLICY reseller_intents_super_admin
  ON public.reseller_signup_intents_crmecoup
  AS PERMISSIVE FOR ALL TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()))
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

-- Explicitamente nega SELECT pra authenticated nao super_admin (PII leak guard).
DROP POLICY IF EXISTS reseller_intents_no_authenticated ON public.reseller_signup_intents_crmecoup;
CREATE POLICY reseller_intents_no_authenticated
  ON public.reseller_signup_intents_crmecoup
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()));

-- Post-check fail-fast
DO $$
DECLARE
  v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'reseller_signup_intents_crmecoup';
  IF v_count < 2 THEN
    RAISE EXCEPTION 'Post-check 22-08-m1: esperava >=2 policies, encontrou %', v_count;
  END IF;
  RAISE NOTICE 'Post-check 22-08-m1: OK (% policies em reseller_signup_intents_crmecoup)', v_count;
END $$;

COMMIT;

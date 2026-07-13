-- =====================================================================
-- Fase 24 Plano 24-04: reseller_master_payments_crmecoup
-- Historico de cobrancas da ASSINATURA MASTER do reseller (R$197/497/1497).
-- NAO confundir com client_payments_crmecoup (cobrancas que os resellers
-- fazem aos clientes finais deles via subconta Asaas).
-- =====================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.reseller_master_payments_crmecoup (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id                  UUID NOT NULL REFERENCES public.organizations_crmecoup(id) ON DELETE CASCADE,
  asaas_payment_id        TEXT NOT NULL UNIQUE,
  asaas_subscription_id   TEXT NULL,
  event                   TEXT NOT NULL CHECK (event IN (
    'PAYMENT_CONFIRMED','PAYMENT_RECEIVED','PAYMENT_OVERDUE',
    'PAYMENT_REFUNDED','PAYMENT_CHARGEBACK_REQUESTED','PAYMENT_RESTORED'
  )),
  status                  TEXT NOT NULL CHECK (status IN (
    'PENDING','CONFIRMED','RECEIVED','OVERDUE','REFUNDED','CHARGEBACK'
  )),
  value_cents             BIGINT NOT NULL,
  net_value_cents         BIGINT NULL,
  due_date                DATE NULL,
  paid_at                 TIMESTAMPTZ NULL,
  invoice_url             TEXT NULL,
  raw_payload             JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.reseller_master_payments_crmecoup IS
  'Fase 24-04: historico de cobrancas da assinatura MASTER do reseller. Populado por asaas-webhook quando payment.subscription == org.asaas_subscription_id.';

-- Indices
CREATE INDEX IF NOT EXISTS idx_rmp_org_id_created ON public.reseller_master_payments_crmecoup (org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rmp_subscription_id ON public.reseller_master_payments_crmecoup (asaas_subscription_id) WHERE asaas_subscription_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_rmp_status ON public.reseller_master_payments_crmecoup (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rmp_paid_at ON public.reseller_master_payments_crmecoup (paid_at DESC) WHERE paid_at IS NOT NULL;

-- RLS
ALTER TABLE public.reseller_master_payments_crmecoup ENABLE ROW LEVEL SECURITY;

-- Super admin ALL (padrao canonico Fase 21)
DROP POLICY IF EXISTS rmp_super_admin_all ON public.reseller_master_payments_crmecoup;
CREATE POLICY rmp_super_admin_all ON public.reseller_master_payments_crmecoup
  AS PERMISSIVE
  FOR ALL
  TO authenticated
  USING (public.is_super_admin_crmecoup(auth.uid()))
  WITH CHECK (public.is_super_admin_crmecoup(auth.uid()));

-- Reseller owner pode ler proprios payments (tenant canon)
-- IMPORTANTE: membership.expires_at IS NULL evita que impersonations ativas
-- (superadmin assumindo sessao) vejam payments do reseller — so owners permanentes.
DROP POLICY IF EXISTS rmp_reseller_owner_select ON public.reseller_master_payments_crmecoup;
CREATE POLICY rmp_reseller_owner_select ON public.reseller_master_payments_crmecoup
  AS PERMISSIVE
  FOR SELECT
  TO authenticated
  USING (
    org_id IN (
      SELECT org_id FROM public.memberships_crmecoup
      WHERE user_id = auth.uid()
        AND role = 'owner'
        AND expires_at IS NULL
    )
  );

-- No INSERT/UPDATE/DELETE via authenticated — so service role (asaas-webhook)
DROP POLICY IF EXISTS rmp_no_insert ON public.reseller_master_payments_crmecoup;
CREATE POLICY rmp_no_insert ON public.reseller_master_payments_crmecoup
  AS RESTRICTIVE
  FOR INSERT
  TO authenticated
  WITH CHECK (false);

DROP POLICY IF EXISTS rmp_no_update ON public.reseller_master_payments_crmecoup;
CREATE POLICY rmp_no_update ON public.reseller_master_payments_crmecoup
  AS RESTRICTIVE
  FOR UPDATE
  TO authenticated
  USING (false);

DROP POLICY IF EXISTS rmp_no_delete ON public.reseller_master_payments_crmecoup;
CREATE POLICY rmp_no_delete ON public.reseller_master_payments_crmecoup
  AS RESTRICTIVE
  FOR DELETE
  TO authenticated
  USING (false);

-- Trigger updated_at
CREATE OR REPLACE FUNCTION public.rmp_set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$;

DROP TRIGGER IF EXISTS tg_rmp_updated_at ON public.reseller_master_payments_crmecoup;
CREATE TRIGGER tg_rmp_updated_at
  BEFORE UPDATE ON public.reseller_master_payments_crmecoup
  FOR EACH ROW EXECUTE FUNCTION public.rmp_set_updated_at();

-- Post-check
DO $$
DECLARE v_p int; v_i int;
BEGIN
  SELECT COUNT(*) INTO v_p FROM pg_policies WHERE schemaname='public' AND tablename='reseller_master_payments_crmecoup';
  IF v_p < 5 THEN RAISE EXCEPTION 'Expected >=5 RLS policies, got %', v_p; END IF;
  SELECT COUNT(*) INTO v_i FROM pg_indexes WHERE schemaname='public' AND tablename='reseller_master_payments_crmecoup';
  IF v_i < 4 THEN RAISE EXCEPTION 'Expected >=4 indexes, got %', v_i; END IF;
  RAISE NOTICE 'Post-check 24-04 (reseller_master_payments): OK (policies=%, indexes=%)', v_p, v_i;
END $$;

COMMIT;

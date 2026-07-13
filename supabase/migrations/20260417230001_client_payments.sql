-- ============================================================================
-- Migration: client_payments_crmecoup -- Fase 22 (Plano 22-06)
-- ============================================================================
-- Registra cobrancas feitas PELOS RESELLERS aos clientes finais via subconta.
-- RLS: org_isolation (cliente final ve os proprios) + reseller_sees_children
-- (reseller ve cobrancas criadas na filha).
-- Ref: WL-22-08 / RESEARCH 6
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.client_payments_crmecoup (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations_crmecoup(id) ON DELETE CASCADE,  -- cliente final (end_customer)
  reseller_org_id uuid REFERENCES public.organizations_crmecoup(id) ON DELETE SET NULL,  -- reseller que criou (pode diferir caso admin do cliente cobre)
  contact_id uuid REFERENCES public.contacts_crmecoup(id) ON DELETE SET NULL,
  created_by_user_id uuid,  -- auth user que clicou em "criar cobranca"
  asaas_customer_id text,
  asaas_payment_id text UNIQUE,  -- preenchido apos POST /v3/payments retornar 200
  external_reference text UNIQUE,  -- 'client_payment_<uuid>'
  value_cents integer NOT NULL CHECK (value_cents > 0),
  net_value_cents integer,  -- populado pelo webhook se marketplace split ativo
  billing_type text NOT NULL
    CHECK (billing_type IN ('UNDEFINED','PIX','BOLETO','CREDIT_CARD','TRANSFER','DEPOSIT')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','confirmed','received','overdue','refunded','chargeback','canceled')),
  due_date date NOT NULL,
  description text,
  invoice_url text,
  bank_slip_url text,
  pix_qr_code text,
  pix_copy_paste text,
  discount_value_cents integer,
  fine_percent numeric(5,2),
  interest_percent numeric(5,2),
  paid_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_client_payments_org ON public.client_payments_crmecoup (org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_client_payments_reseller ON public.client_payments_crmecoup (reseller_org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_client_payments_status ON public.client_payments_crmecoup (status);
CREATE INDEX IF NOT EXISTS idx_client_payments_asaas_payment ON public.client_payments_crmecoup (asaas_payment_id) WHERE asaas_payment_id IS NOT NULL;

COMMENT ON TABLE public.client_payments_crmecoup IS
  'Fase 22: cobrancas feitas pelo reseller ao cliente final via subconta Asaas. Dinheiro cai na conta do reseller; nos apenas rastreamos.';

ALTER TABLE public.client_payments_crmecoup ENABLE ROW LEVEL SECURITY;

-- SELECT: admin do cliente final ve proprios
DROP POLICY IF EXISTS client_payments_select_org ON public.client_payments_crmecoup;
CREATE POLICY client_payments_select_org
  ON public.client_payments_crmecoup
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (org_id = (SELECT get_current_org_id()));

-- SELECT: reseller ve payments das filhas (usa helper SECURITY DEFINER que bypassa RLS de organizations)
DROP POLICY IF EXISTS client_payments_reseller_children ON public.client_payments_crmecoup;
CREATE POLICY client_payments_reseller_children
  ON public.client_payments_crmecoup
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (user_is_reseller_parent_of(org_id));

-- INSERT: bloqueado pra authenticated (so service_role via Edge Function)
DROP POLICY IF EXISTS client_payments_no_insert ON public.client_payments_crmecoup;
CREATE POLICY client_payments_no_insert
  ON public.client_payments_crmecoup
  AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (false);

-- UPDATE: bloqueado pra authenticated (webhooks fazem via service_role)
DROP POLICY IF EXISTS client_payments_no_update ON public.client_payments_crmecoup;
CREATE POLICY client_payments_no_update
  ON public.client_payments_crmecoup
  AS PERMISSIVE FOR UPDATE TO authenticated
  USING (false);

DROP POLICY IF EXISTS client_payments_super_admin ON public.client_payments_crmecoup;
CREATE POLICY client_payments_super_admin
  ON public.client_payments_crmecoup
  AS PERMISSIVE FOR ALL TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()))
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

-- Trigger updated_at
CREATE OR REPLACE FUNCTION public.client_payments_touch() RETURNS trigger
LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at := now(); RETURN NEW; END $$;

DROP TRIGGER IF EXISTS tg_client_payments_updated_at ON public.client_payments_crmecoup;
CREATE TRIGGER tg_client_payments_updated_at
  BEFORE UPDATE ON public.client_payments_crmecoup
  FOR EACH ROW EXECUTE FUNCTION public.client_payments_touch();

-- Post-check
DO $$
DECLARE
  v_table_exists boolean;
  v_policies int;
  v_indexes int;
BEGIN
  SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name='client_payments_crmecoup') INTO v_table_exists;
  IF NOT v_table_exists THEN RAISE EXCEPTION 'Tabela client_payments_crmecoup nao criada'; END IF;

  SELECT count(*) INTO v_policies FROM pg_policies WHERE tablename='client_payments_crmecoup';
  IF v_policies < 4 THEN RAISE EXCEPTION 'Esperava >=4 policies em client_payments_crmecoup, encontrou %', v_policies; END IF;

  SELECT count(*) INTO v_indexes FROM pg_indexes WHERE tablename='client_payments_crmecoup';
  IF v_indexes < 4 THEN RAISE EXCEPTION 'Esperava >=4 indexes, encontrou %', v_indexes; END IF;

  RAISE NOTICE 'Post-check 22-06-m1 (client_payments): OK (policies=%, indexes=%)', v_policies, v_indexes;
END $$;

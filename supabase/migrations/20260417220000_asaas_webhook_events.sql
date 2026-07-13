-- ============================================================================
-- Migration: asaas_webhook_events_crmecoup (dedupe) — Fase 22 (Plano 22-04)
-- ============================================================================
-- Armazena TODOS os eventos de webhook (master + subcontas) pra dedupe via
-- UNIQUE(event, payment_id). Tambem serve de audit trail de pagamentos.
-- Ref: WL-22-06 + WL-22-08 / RESEARCH 2.4
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.asaas_webhook_events_crmecoup (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event text NOT NULL,  -- PAYMENT_CONFIRMED, PAYMENT_RECEIVED, etc
  payment_id text NOT NULL,  -- Asaas payment.id
  subaccount_id text,  -- NULL pra eventos da master; preenchido pra subcontas (22-08)
  org_id uuid REFERENCES public.organizations_crmecoup(id) ON DELETE SET NULL,
  raw_payload jsonb NOT NULL,
  processing_status text NOT NULL DEFAULT 'pending'
    CHECK (processing_status IN ('pending','processed','failed','duplicate')),
  processed_at timestamptz,
  error text,
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event, payment_id)
);

CREATE INDEX IF NOT EXISTS idx_asaas_webhook_events_status
  ON public.asaas_webhook_events_crmecoup (processing_status, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_asaas_webhook_events_org
  ON public.asaas_webhook_events_crmecoup (org_id, received_at DESC) WHERE org_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_asaas_webhook_events_subaccount
  ON public.asaas_webhook_events_crmecoup (subaccount_id, received_at DESC) WHERE subaccount_id IS NOT NULL;

COMMENT ON TABLE public.asaas_webhook_events_crmecoup IS
  'Fase 22: dedupe e audit de webhooks Asaas. UNIQUE(event, payment_id) garante idempotencia do receiver.';

ALTER TABLE public.asaas_webhook_events_crmecoup ENABLE ROW LEVEL SECURITY;

-- Pra authenticated: read own org events + super_admin
DROP POLICY IF EXISTS asaas_events_select_org ON public.asaas_webhook_events_crmecoup;
CREATE POLICY asaas_events_select_org
  ON public.asaas_webhook_events_crmecoup
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (org_id = (SELECT get_current_org_id()));

DROP POLICY IF EXISTS asaas_events_reseller_children ON public.asaas_webhook_events_crmecoup;
CREATE POLICY asaas_events_reseller_children
  ON public.asaas_webhook_events_crmecoup
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (user_is_reseller_parent_of(org_id));

DROP POLICY IF EXISTS asaas_events_super_admin ON public.asaas_webhook_events_crmecoup;
CREATE POLICY asaas_events_super_admin
  ON public.asaas_webhook_events_crmecoup
  AS PERMISSIVE FOR ALL TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()))
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

-- INSERT/UPDATE/DELETE bloqueado pra authenticated (so service_role da Edge Function)
DROP POLICY IF EXISTS asaas_events_no_insert ON public.asaas_webhook_events_crmecoup;
CREATE POLICY asaas_events_no_insert
  ON public.asaas_webhook_events_crmecoup
  AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (false);

-- Post-check
DO $$
DECLARE v_table_exists boolean; v_policies int; v_indexes int;
BEGIN
  SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name='asaas_webhook_events_crmecoup') INTO v_table_exists;
  IF NOT v_table_exists THEN RAISE EXCEPTION 'Tabela nao criada'; END IF;
  SELECT count(*) INTO v_policies FROM pg_policies WHERE tablename='asaas_webhook_events_crmecoup';
  IF v_policies < 4 THEN RAISE EXCEPTION 'Esperava >=4 policies, encontrou %', v_policies; END IF;
  SELECT count(*) INTO v_indexes FROM pg_indexes WHERE tablename='asaas_webhook_events_crmecoup';
  IF v_indexes < 4 THEN RAISE EXCEPTION 'Esperava >=4 indexes (PK + 3 named), encontrou %', v_indexes; END IF;
  RAISE NOTICE 'Post-check 22-04-m1: OK (table=%, policies=%, indexes=%)', v_table_exists, v_policies, v_indexes;
END $$;

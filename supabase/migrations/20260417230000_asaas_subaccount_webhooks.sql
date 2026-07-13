-- ============================================================================
-- Migration: asaas_subaccount_webhooks_crmecoup -- Fase 22 (Plano 22-05)
-- ============================================================================
-- Armazena 1 webhook por subconta com authToken unico encriptado.
-- Usado pelo asaas-subaccount-webhook (22-08) pra validar eventos entrantes.
-- Ref: WL-22-07 / RESEARCH 5 + 6
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.asaas_subaccount_webhooks_crmecoup (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL UNIQUE REFERENCES public.organizations_crmecoup(id) ON DELETE CASCADE,
  subaccount_id text NOT NULL UNIQUE,
  asaas_webhook_id text,  -- id do webhook no Asaas (retornado pelo POST /webhooks)
  webhook_auth_token_encrypted text NOT NULL,  -- AES-256-GCM (enc:v1:)
  events_subscribed text[] NOT NULL DEFAULT ARRAY['PAYMENT_CONFIRMED','PAYMENT_RECEIVED','PAYMENT_OVERDUE','PAYMENT_REFUNDED','PAYMENT_CHARGEBACK_REQUESTED','PAYMENT_RESTORED']::text[],
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','error')),
  last_ping_at timestamptz,
  error_count int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_asaas_subaccount_webhooks_subaccount
  ON public.asaas_subaccount_webhooks_crmecoup (subaccount_id);

COMMENT ON TABLE public.asaas_subaccount_webhooks_crmecoup IS
  'Fase 22: 1 webhook config por subconta (tabela RLS-isolada; token encriptado). Usado por asaas-subaccount-webhook (22-08) pra validar eventos.';

ALTER TABLE public.asaas_subaccount_webhooks_crmecoup ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sub_webhooks_select_org ON public.asaas_subaccount_webhooks_crmecoup;
CREATE POLICY sub_webhooks_select_org
  ON public.asaas_subaccount_webhooks_crmecoup
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (org_id = (SELECT get_current_org_id()));

DROP POLICY IF EXISTS sub_webhooks_super_admin ON public.asaas_subaccount_webhooks_crmecoup;
CREATE POLICY sub_webhooks_super_admin
  ON public.asaas_subaccount_webhooks_crmecoup
  AS PERMISSIVE FOR ALL TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()))
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

-- Write bloqueado pra authenticated (so service_role da Edge Function)
DROP POLICY IF EXISTS sub_webhooks_no_insert ON public.asaas_subaccount_webhooks_crmecoup;
CREATE POLICY sub_webhooks_no_insert
  ON public.asaas_subaccount_webhooks_crmecoup
  AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (false);

-- Trigger updated_at
CREATE OR REPLACE FUNCTION public.asaas_subaccount_webhooks_touch() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;

DROP TRIGGER IF EXISTS tg_asaas_subaccount_webhooks_updated_at ON public.asaas_subaccount_webhooks_crmecoup;
CREATE TRIGGER tg_asaas_subaccount_webhooks_updated_at
  BEFORE UPDATE ON public.asaas_subaccount_webhooks_crmecoup
  FOR EACH ROW EXECUTE FUNCTION public.asaas_subaccount_webhooks_touch();

-- Post-check
DO $$
DECLARE
  v_exists boolean;
  v_policy_count int;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_name='asaas_subaccount_webhooks_crmecoup'
      AND table_schema='public'
  ) INTO v_exists;
  IF NOT v_exists THEN
    RAISE EXCEPTION 'Post-check 22-05-m1 FAIL: tabela nao criada';
  END IF;

  SELECT count(*) INTO v_policy_count
  FROM pg_policies
  WHERE schemaname='public' AND tablename='asaas_subaccount_webhooks_crmecoup';
  IF v_policy_count < 3 THEN
    RAISE EXCEPTION 'Post-check 22-05-m1 FAIL: esperado >=3 policies, obteve %', v_policy_count;
  END IF;

  RAISE NOTICE 'Post-check 22-05-m1: OK (tabela + % policies RLS)', v_policy_count;
END $$;

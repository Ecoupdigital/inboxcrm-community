-- ============================================================================
-- Migration: Hierarquia Reseller + schema billing -- Fase 22 (Plano 22-01)
-- ============================================================================
-- Adiciona 10 colunas em organizations_crmecoup + trigger depth + FK pra
-- plans_ecoup (stub) + CHECK constraints + indices + role reseller_admin em
-- memberships CHECK (preserva owner/admin/agent/member/viewer legacy).
-- Idempotente: ADD COLUMN IF NOT EXISTS, DROP TRIGGER IF EXISTS, etc.
-- Ref: WL-22-01 / RESEARCH 3.1 + 3.3
-- Data: 2026-04-17 (bloco 20XXXX pos-140001 para evitar colisao)
-- Desvio Regra 3: role CHECK preserva 'agent' (2 rows existentes em prod)
--   alem de adicionar 'member' (nome nominal do plano). Lista final:
--   owner|admin|agent|member|viewer|reseller_admin.
-- ============================================================================

BEGIN;

-- ========================================================================
-- SECAO 0: Criar plans_ecoup (stub vazio; populado em 22-02)
-- ========================================================================
CREATE TABLE IF NOT EXISTS public.plans_ecoup (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  audience text NOT NULL DEFAULT 'reseller'
    CHECK (audience IN ('reseller','end_customer','platform')),
  base_price_cents integer NOT NULL DEFAULT 0 CHECK (base_price_cents >= 0),
  client_allowance integer,  -- null = unlimited
  overage_per_client_cents integer,  -- null = no overage charging
  limits_jsonb jsonb NOT NULL DEFAULT '{}'::jsonb,
  features_jsonb jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.plans_ecoup IS
  'Fase 22: planos de subscription reseller (Starter/Pro/Unlimited). Populado em migration 22-02.';

-- RLS: plans e leitura publica pra authenticated (todos veem plans disponiveis)
ALTER TABLE public.plans_ecoup ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS plans_select_authenticated ON public.plans_ecoup;
CREATE POLICY plans_select_authenticated
  ON public.plans_ecoup
  AS PERMISSIVE
  FOR SELECT
  TO authenticated
  USING (is_active = true);

DROP POLICY IF EXISTS plans_super_admin_all ON public.plans_ecoup;
CREATE POLICY plans_super_admin_all
  ON public.plans_ecoup
  AS PERMISSIVE
  FOR ALL
  TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()))
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

-- ========================================================================
-- SECAO 1: Adicionar colunas em organizations_crmecoup
-- ========================================================================
ALTER TABLE public.organizations_crmecoup
  ADD COLUMN IF NOT EXISTS parent_org_id uuid REFERENCES public.organizations_crmecoup(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS org_type text NOT NULL DEFAULT 'end_customer'
    CHECK (org_type IN ('platform','reseller','end_customer')),
  ADD COLUMN IF NOT EXISTS plan_id uuid REFERENCES public.plans_ecoup(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS billing_status text NOT NULL DEFAULT 'trial'
    CHECK (billing_status IN ('trial','active','overdue','suspended','canceled')),
  ADD COLUMN IF NOT EXISTS asaas_customer_id text,
  ADD COLUMN IF NOT EXISTS asaas_subscription_id text,
  ADD COLUMN IF NOT EXISTS asaas_subaccount_id text,
  ADD COLUMN IF NOT EXISTS asaas_subaccount_api_key_encrypted text,
  ADD COLUMN IF NOT EXISTS asaas_wallet_id text,
  ADD COLUMN IF NOT EXISTS branding_config_jsonb jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.organizations_crmecoup.parent_org_id IS
  'Fase 22: se org_type=end_customer e parent_org_id IS NOT NULL, parent tem que ser reseller. Enforced via trigger enforce_org_hierarchy_depth.';

COMMENT ON COLUMN public.organizations_crmecoup.asaas_subaccount_api_key_encrypted IS
  'AES-256-GCM via _shared/crypto.ts (enc:v1: prefix). Usada pra cobrar clientes finais da subconta do reseller.';

CREATE INDEX IF NOT EXISTS idx_organizations_parent_org_id
  ON public.organizations_crmecoup (parent_org_id) WHERE parent_org_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_organizations_org_type
  ON public.organizations_crmecoup (org_type);
CREATE INDEX IF NOT EXISTS idx_organizations_billing_status
  ON public.organizations_crmecoup (billing_status) WHERE billing_status != 'active';
CREATE INDEX IF NOT EXISTS idx_organizations_asaas_customer_id
  ON public.organizations_crmecoup (asaas_customer_id) WHERE asaas_customer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_organizations_asaas_subscription_id
  ON public.organizations_crmecoup (asaas_subscription_id) WHERE asaas_subscription_id IS NOT NULL;

-- ========================================================================
-- SECAO 2: Trigger enforce_org_hierarchy_depth (max 2 niveis)
-- ========================================================================
CREATE OR REPLACE FUNCTION public.enforce_org_hierarchy_depth()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_parent_parent uuid;
  v_parent_type text;
BEGIN
  IF NEW.parent_org_id IS NULL THEN
    RETURN NEW;
  END IF;
  -- Evitar parent_org_id = id (self-parent)
  IF NEW.parent_org_id = NEW.id THEN
    RAISE EXCEPTION 'Org cannot be its own parent (id=%)', NEW.id
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT parent_org_id, org_type INTO v_parent_parent, v_parent_type
  FROM public.organizations_crmecoup WHERE id = NEW.parent_org_id;
  -- Parent tem que existir
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parent org % nao existe', NEW.parent_org_id
      USING ERRCODE = 'foreign_key_violation';
  END IF;
  -- Parent nao pode ter parent (max 2 niveis)
  IF v_parent_parent IS NOT NULL THEN
    RAISE EXCEPTION 'Hierarquia maxima: 2 niveis (reseller -> end_customer). Tentou criar neto de %', NEW.parent_org_id
      USING ERRCODE = 'check_violation';
  END IF;
  -- Parent tem que ser reseller (ou platform)
  IF v_parent_type NOT IN ('reseller','platform') THEN
    RAISE EXCEPTION 'Parent org % nao e reseller/platform (org_type=%)', NEW.parent_org_id, v_parent_type
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tg_enforce_org_hierarchy_depth ON public.organizations_crmecoup;
CREATE TRIGGER tg_enforce_org_hierarchy_depth
  BEFORE INSERT OR UPDATE OF parent_org_id ON public.organizations_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_org_hierarchy_depth();

-- ========================================================================
-- SECAO 3: Role reseller_admin em memberships CHECK
-- ========================================================================
-- Preserva valores legacy ja usados em prod: owner (1), admin (2), agent (2).
-- Adiciona 'member' (nome nominal do RESEARCH 3.3) + 'viewer' (nunca usado
-- ainda em prod mas presente no plano) + 'reseller_admin' (novo).
ALTER TABLE public.memberships_crmecoup
  DROP CONSTRAINT IF EXISTS memberships_role_check;
ALTER TABLE public.memberships_crmecoup
  DROP CONSTRAINT IF EXISTS memberships_crmecoup_role_check;
ALTER TABLE public.memberships_crmecoup
  ADD CONSTRAINT memberships_crmecoup_role_check
  CHECK (role IN ('owner','admin','agent','member','viewer','reseller_admin'));

-- ========================================================================
-- SECAO 4: Helper SQL function: user_is_reseller_parent_of
-- Usada pelas policies aditivas do 22-01 (nao OR, nova policy separada)
-- ========================================================================
CREATE OR REPLACE FUNCTION public.user_is_reseller_parent_of(p_child_org_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.organizations_crmecoup o
    WHERE o.id = p_child_org_id
      AND o.parent_org_id = (SELECT get_current_org_id())
  );
$$;

GRANT EXECUTE ON FUNCTION public.user_is_reseller_parent_of(uuid) TO authenticated;

COMMENT ON FUNCTION public.user_is_reseller_parent_of(uuid) IS
  'Fase 22: retorna true se o current_org_id e o parent_org_id do p_child_org_id. Usado em policies RLS aditivas (reseller_sees_children).';

-- ========================================================================
-- SECAO 5: Post-check fail-fast
-- ========================================================================
DO $$
DECLARE
  v_cols_added int;
  v_trigger_exists boolean;
  v_role_check_has_reseller boolean;
  v_role_check_has_agent boolean;
  v_plans_exists boolean;
  v_fn_exists boolean;
BEGIN
  -- 5.1 todas as 10 colunas existem em organizations_crmecoup
  SELECT count(*) INTO v_cols_added
  FROM information_schema.columns
  WHERE table_name = 'organizations_crmecoup'
    AND column_name IN ('parent_org_id','org_type','plan_id','billing_status',
                        'asaas_customer_id','asaas_subscription_id','asaas_subaccount_id',
                        'asaas_subaccount_api_key_encrypted','asaas_wallet_id','branding_config_jsonb');
  IF v_cols_added <> 10 THEN
    RAISE EXCEPTION 'Post-check failed: esperava 10 colunas novas em organizations, encontrou %', v_cols_added;
  END IF;

  -- 5.2 trigger existe
  SELECT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'tg_enforce_org_hierarchy_depth')
    INTO v_trigger_exists;
  IF NOT v_trigger_exists THEN
    RAISE EXCEPTION 'Post-check failed: trigger tg_enforce_org_hierarchy_depth nao criado';
  END IF;

  -- 5.3 role check tem reseller_admin (novo) e preserva agent (legacy)
  SELECT pg_get_constraintdef(oid) LIKE '%reseller_admin%' INTO v_role_check_has_reseller
  FROM pg_constraint
  WHERE conname = 'memberships_crmecoup_role_check';
  IF NOT COALESCE(v_role_check_has_reseller, false) THEN
    RAISE EXCEPTION 'Post-check failed: memberships role CHECK nao aceita reseller_admin';
  END IF;

  SELECT pg_get_constraintdef(oid) LIKE '%agent%' INTO v_role_check_has_agent
  FROM pg_constraint
  WHERE conname = 'memberships_crmecoup_role_check';
  IF NOT COALESCE(v_role_check_has_agent, false) THEN
    RAISE EXCEPTION 'Post-check failed: memberships role CHECK nao preservou agent (legacy)';
  END IF;

  -- 5.4 plans_ecoup criada
  SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'plans_ecoup')
    INTO v_plans_exists;
  IF NOT v_plans_exists THEN
    RAISE EXCEPTION 'Post-check failed: plans_ecoup nao criada';
  END IF;

  -- 5.5 helper function existe
  SELECT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE p.proname = 'user_is_reseller_parent_of' AND n.nspname = 'public'
  ) INTO v_fn_exists;
  IF NOT v_fn_exists THEN
    RAISE EXCEPTION 'Post-check failed: user_is_reseller_parent_of(uuid) nao criada';
  END IF;

  RAISE NOTICE 'Post-check 22-01 migration 1: OK (10 colunas, trigger, role CHECK[owner|admin|agent|member|viewer|reseller_admin], plans_ecoup stub, fn user_is_reseller_parent_of)';
END $$;

COMMIT;

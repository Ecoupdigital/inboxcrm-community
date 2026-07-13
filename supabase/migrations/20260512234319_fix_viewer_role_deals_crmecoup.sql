-- Fase 34-03: Fix viewer role UPDATE/DELETE em deals_crmecoup
--
-- Issue #3: viewer (read-only) consegue UPDATE e DELETE em deals_crmecoup
-- por causa de policy duplicada "Users can update/delete org deals" que usa
-- user_has_org_access_crmecoup (sem role check), criada ao lado das policies
-- corretas (deals_update/deals_delete) que ja filtram por role. Policies sao
-- OR'd, entao a permissiva libera viewer.
--
-- Fix: dropar TODAS as policies UPDATE/DELETE existentes e recriar apenas as
-- com role check correto.
--
-- super_admin_full_access (FOR ALL) e mantida intacta porque cobre via
-- is_super_admin_crmecoup. deals_reseller_sees_children e SELECT-only.

DO $$
DECLARE
  p RECORD;
BEGIN
  FOR p IN
    SELECT polname FROM pg_policy
    WHERE polrelid = 'public.deals_crmecoup'::regclass
      AND polcmd IN ('w', 'd')  -- UPDATE='w', DELETE='d'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.deals_crmecoup', p.polname);
    RAISE NOTICE 'Dropped policy: %', p.polname;
  END LOOP;
END $$;

-- UPDATE: owner, admin, agent + super_admin + reseller pai
CREATE POLICY deals_update_role_check ON public.deals_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

-- DELETE: owner, admin + super_admin + reseller pai (agent NAO pode deletar)
CREATE POLICY deals_delete_role_check ON public.deals_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

-- Validacao pos-migration: garantir que existem exatamente 1 policy UPDATE
-- e 1 DELETE (alem de super_admin_full_access que e FOR ALL = polcmd='*')
DO $$
DECLARE
  v_update_count int;
  v_delete_count int;
BEGIN
  SELECT count(*) INTO v_update_count
  FROM pg_policy
  WHERE polrelid = 'public.deals_crmecoup'::regclass AND polcmd = 'w';

  SELECT count(*) INTO v_delete_count
  FROM pg_policy
  WHERE polrelid = 'public.deals_crmecoup'::regclass AND polcmd = 'd';

  IF v_update_count <> 1 THEN
    RAISE EXCEPTION 'Esperado 1 policy UPDATE em deals_crmecoup, encontrado %', v_update_count;
  END IF;
  IF v_delete_count <> 1 THEN
    RAISE EXCEPTION 'Esperado 1 policy DELETE em deals_crmecoup, encontrado %', v_delete_count;
  END IF;
  RAISE NOTICE 'Validacao OK: 1 UPDATE + 1 DELETE policy';
END $$;

COMMENT ON POLICY deals_update_role_check ON public.deals_crmecoup IS
  'Fase 34-03: viewer nao pode UPDATE. owner/admin/agent + super_admin + reseller_pai.';
COMMENT ON POLICY deals_delete_role_check ON public.deals_crmecoup IS
  'Fase 34-03: viewer/agent nao podem DELETE. owner/admin + super_admin + reseller_pai.';

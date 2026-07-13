-- Fase 35 P1 fix (Issue #6): ai_configurations members SELECT
--
-- Problema:
--   Policies atuais bloqueiam SELECT pra membership.role NOT IN ('owner','admin').
--   Member/viewer da propria org nao ve a config de IA — frontend AI Hub mostra "sem config".
--
-- Solucao:
--   Substituir a policy SELECT por uma que permita qualquer membership ativa na org,
--   mantendo INSERT/UPDATE/DELETE restritos a owner/admin (+ super_admin / reseller-parent).
--   Plaintext de api_key continua protegido pela camada de encryption (Fase 29 AES-256-GCM,
--   so descriptografada via edge function `decrypt-ai-config`). Members podem ler row
--   sem nunca ver plaintext.
--
-- Estrategia de migration:
--   1. DROP policies antigas redundantes / duplicadas
--   2. CREATE policies novas com nomes canonicos
--   3. Manter `super_admin_full_access` (PERMISSIVE FOR ALL) como bypass global

BEGIN;

-- DROP policies antigas (geracao 1 — "Owners and admins..." em ingles)
DROP POLICY IF EXISTS "Owners and admins can delete AI configs" ON public.ai_configurations_crmecoup;
DROP POLICY IF EXISTS "Owners and admins can insert AI configs" ON public.ai_configurations_crmecoup;
DROP POLICY IF EXISTS "Owners and admins can update AI configs" ON public.ai_configurations_crmecoup;
DROP POLICY IF EXISTS "Super admins can delete ai configs" ON public.ai_configurations_crmecoup;
DROP POLICY IF EXISTS "Super admins can insert ai configs" ON public.ai_configurations_crmecoup;
DROP POLICY IF EXISTS "Super admins can read all ai configs" ON public.ai_configurations_crmecoup;
DROP POLICY IF EXISTS "Super admins can update ai configs" ON public.ai_configurations_crmecoup;

-- DROP policies antigas (geracao 2 — ai_configs_*)
DROP POLICY IF EXISTS ai_configs_select_admin_only ON public.ai_configurations_crmecoup;
DROP POLICY IF EXISTS ai_configs_insert_admin ON public.ai_configurations_crmecoup;
DROP POLICY IF EXISTS ai_configs_update_admin ON public.ai_configurations_crmecoup;
DROP POLICY IF EXISTS ai_configs_delete_admin ON public.ai_configurations_crmecoup;

-- DROP policies novas (idempotencia caso ja existam de execucao anterior)
DROP POLICY IF EXISTS ai_config_select_org_members ON public.ai_configurations_crmecoup;
DROP POLICY IF EXISTS ai_config_insert_org_admins ON public.ai_configurations_crmecoup;
DROP POLICY IF EXISTS ai_config_update_org_admins ON public.ai_configurations_crmecoup;
DROP POLICY IF EXISTS ai_config_delete_org_admins ON public.ai_configurations_crmecoup;

-- SELECT: qualquer membership na org (member/viewer/admin/owner) + super_admin + reseller-parent
CREATE POLICY ai_config_select_org_members ON public.ai_configurations_crmecoup
  FOR SELECT
  USING (
    user_has_org_access_crmecoup(auth.uid(), org_id)
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

-- INSERT: owner/admin + super_admin
CREATE POLICY ai_config_insert_org_admins ON public.ai_configurations_crmecoup
  FOR INSERT
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
  );

-- UPDATE: owner/admin + super_admin
CREATE POLICY ai_config_update_org_admins ON public.ai_configurations_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
  );

-- DELETE: owner/admin + super_admin
CREATE POLICY ai_config_delete_org_admins ON public.ai_configurations_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
  );

COMMIT;

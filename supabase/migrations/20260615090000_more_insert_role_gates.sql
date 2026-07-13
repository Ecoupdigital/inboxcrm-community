-- SECURITY (completa #256): fecha a classe "INSERT permissivo / UPDATE role-gated" nas 6 tabelas
-- restantes que o up-revisor (revisão de #250-256) achou com o mesmo padrão de
-- conversation_sla_config/boosts (#256): INSERT = user_has_org_access (any-member), UPDATE/DELETE
-- = role-gated. Non-admin não podia MODIFICAR mas podia CRIAR.
--
-- Cada INSERT passa a espelhar o UPDATE da própria tabela. Hoje o PROD só tem owner/admin/agent/
-- reseller_admin (0 viewer/member) e os UPDATE já incluem agent (onde aplicável) → ZERO mudança p/
-- usuários reais; bloqueia viewer/member (future-proof). Boosts/rules são criados server-side
-- (service role bypassa); pipelines/stages/sla via Settings (<AdminRoute>).

-- owner/admin/agent (espelha UPDATE: crm_rules, macros, pipeline_rules) ---------
DROP POLICY IF EXISTS crm_rules_insert ON public.crm_rules_crmecoup;
CREATE POLICY crm_rules_insert ON public.crm_rules_crmecoup
  FOR INSERT WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent']) OR is_super_admin_crmecoup(auth.uid()));

DROP POLICY IF EXISTS macros_insert ON public.macros_crmecoup;
CREATE POLICY macros_insert ON public.macros_crmecoup
  FOR INSERT WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent']) OR is_super_admin_crmecoup(auth.uid()));

DROP POLICY IF EXISTS pipeline_rules_insert ON public.pipeline_rules_crmecoup;
CREATE POLICY pipeline_rules_insert ON public.pipeline_rules_crmecoup
  FOR INSERT WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent']) OR is_super_admin_crmecoup(auth.uid()));

-- owner/admin (espelha UPDATE: pipelines, sla_policies, stages) -----------------
DROP POLICY IF EXISTS pipelines_insert ON public.pipelines_crmecoup;
CREATE POLICY pipelines_insert ON public.pipelines_crmecoup
  FOR INSERT WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin']) OR is_super_admin_crmecoup(auth.uid()));

DROP POLICY IF EXISTS sla_policies_insert ON public.sla_policies_crmecoup;
CREATE POLICY sla_policies_insert ON public.sla_policies_crmecoup
  FOR INSERT WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin']) OR is_super_admin_crmecoup(auth.uid()));

DROP POLICY IF EXISTS stages_insert ON public.stages_crmecoup;
CREATE POLICY stages_insert ON public.stages_crmecoup
  FOR INSERT WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin']) OR is_super_admin_crmecoup(auth.uid()));

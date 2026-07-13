-- =====================================================
-- Fase 38-01: Estender _reseller_sees_children em 5 tabelas
-- =====================================================
-- Reseller A precisa SELECT em rows de child orgs A1/A2 nas 5 tabelas abaixo
-- pra que UPDATE/DELETE policies (que ja incluem user_is_reseller_parent_of)
-- consigam efetivamente afetar rows. Sem SELECT visibility, RLS marca a row como
-- invisivel e UPDATE/DELETE viram no-op (row count zero).
--
-- Padrao replicado de policies _reseller_sees_children ja existentes em deals,
-- channels, conversations, contacts, messages (fase 22).
-- =====================================================

-- activities_crmecoup
DROP POLICY IF EXISTS activities_reseller_sees_children ON public.activities_crmecoup;
CREATE POLICY activities_reseller_sees_children
  ON public.activities_crmecoup
  FOR SELECT
  TO authenticated
  USING (user_is_reseller_parent_of(org_id));

-- tags_crmecoup
DROP POLICY IF EXISTS tags_reseller_sees_children ON public.tags_crmecoup;
CREATE POLICY tags_reseller_sees_children
  ON public.tags_crmecoup
  FOR SELECT
  TO authenticated
  USING (user_is_reseller_parent_of(org_id));

-- pipelines_crmecoup
DROP POLICY IF EXISTS pipelines_reseller_sees_children ON public.pipelines_crmecoup;
CREATE POLICY pipelines_reseller_sees_children
  ON public.pipelines_crmecoup
  FOR SELECT
  TO authenticated
  USING (user_is_reseller_parent_of(org_id));

-- stages_crmecoup
DROP POLICY IF EXISTS stages_reseller_sees_children ON public.stages_crmecoup;
CREATE POLICY stages_reseller_sees_children
  ON public.stages_crmecoup
  FOR SELECT
  TO authenticated
  USING (user_is_reseller_parent_of(org_id));

-- ai_agents_crmecoup
-- (mantemos a policy permissiva "Users can view their org agents" via memberships,
--  apenas adicionamos a paralela do reseller — PERMISSIVE faz OR entre policies)
DROP POLICY IF EXISTS ai_agents_reseller_sees_children ON public.ai_agents_crmecoup;
CREATE POLICY ai_agents_reseller_sees_children
  ON public.ai_agents_crmecoup
  FOR SELECT
  TO authenticated
  USING (user_is_reseller_parent_of(org_id));

COMMENT ON POLICY activities_reseller_sees_children ON public.activities_crmecoup IS
  'Fase 38: reseller pai enxerga activities de child orgs (necessario pra UPDATE/DELETE policies funcionarem)';
COMMENT ON POLICY tags_reseller_sees_children ON public.tags_crmecoup IS
  'Fase 38: reseller pai enxerga tags de child orgs';
COMMENT ON POLICY pipelines_reseller_sees_children ON public.pipelines_crmecoup IS
  'Fase 38: reseller pai enxerga pipelines de child orgs';
COMMENT ON POLICY stages_reseller_sees_children ON public.stages_crmecoup IS
  'Fase 38: reseller pai enxerga stages de child orgs';
COMMENT ON POLICY ai_agents_reseller_sees_children ON public.ai_agents_crmecoup IS
  'Fase 38: reseller pai enxerga ai_agents de child orgs';

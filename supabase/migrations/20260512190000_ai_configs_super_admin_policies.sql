-- Policies super_admin pra ai_configurations_crmecoup.
-- Antes: so owner/admin via memberships podiam ler/escrever configs AI.
-- Super_admin sem membership na org via painel admin nao via configs e
-- recebia array vazio apos salvar (save via service-role passava, mas
-- loadConfigs do frontend via client JWT bloqueava na RLS).

DROP POLICY IF EXISTS "Super admins can read all ai configs" ON ai_configurations_crmecoup;
CREATE POLICY "Super admins can read all ai configs"
  ON ai_configurations_crmecoup
  FOR SELECT
  USING (is_super_admin_crmecoup(auth.uid()));

DROP POLICY IF EXISTS "Super admins can insert ai configs" ON ai_configurations_crmecoup;
CREATE POLICY "Super admins can insert ai configs"
  ON ai_configurations_crmecoup
  FOR INSERT
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

DROP POLICY IF EXISTS "Super admins can update ai configs" ON ai_configurations_crmecoup;
CREATE POLICY "Super admins can update ai configs"
  ON ai_configurations_crmecoup
  FOR UPDATE
  USING (is_super_admin_crmecoup(auth.uid()))
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

DROP POLICY IF EXISTS "Super admins can delete ai configs" ON ai_configurations_crmecoup;
CREATE POLICY "Super admins can delete ai configs"
  ON ai_configurations_crmecoup
  FOR DELETE
  USING (is_super_admin_crmecoup(auth.uid()));

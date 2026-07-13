-- Fix CRITICAL: AI API keys were readable by ALL org members (including agents)
-- Now restricted to admin/owner only

DROP POLICY IF EXISTS "Users can view AI configs from their orgs" ON ai_configurations_crmecoup;
DROP POLICY IF EXISTS "ai_configs_select" ON ai_configurations_crmecoup;
DROP POLICY IF EXISTS "ai_configs_org_isolation" ON ai_configurations_crmecoup;

CREATE POLICY "ai_configs_select_admin_only" ON ai_configurations_crmecoup
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM memberships_crmecoup m
      WHERE m.org_id = ai_configurations_crmecoup.org_id
      AND m.user_id = auth.uid()
      AND m.role IN ('owner', 'admin')
    )
  );

DROP POLICY IF EXISTS "Users can manage AI configs from their orgs" ON ai_configurations_crmecoup;
DROP POLICY IF EXISTS "ai_configs_insert" ON ai_configurations_crmecoup;
DROP POLICY IF EXISTS "ai_configs_update" ON ai_configurations_crmecoup;
DROP POLICY IF EXISTS "ai_configs_delete" ON ai_configurations_crmecoup;

CREATE POLICY "ai_configs_insert_admin" ON ai_configurations_crmecoup
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM memberships_crmecoup m
      WHERE m.org_id = ai_configurations_crmecoup.org_id
      AND m.user_id = auth.uid()
      AND m.role IN ('owner', 'admin')
    )
  );

CREATE POLICY "ai_configs_update_admin" ON ai_configurations_crmecoup
  FOR UPDATE USING (
    EXISTS (
      SELECT 1 FROM memberships_crmecoup m
      WHERE m.org_id = ai_configurations_crmecoup.org_id
      AND m.user_id = auth.uid()
      AND m.role IN ('owner', 'admin')
    )
  );

CREATE POLICY "ai_configs_delete_admin" ON ai_configurations_crmecoup
  FOR DELETE USING (
    EXISTS (
      SELECT 1 FROM memberships_crmecoup m
      WHERE m.org_id = ai_configurations_crmecoup.org_id
      AND m.user_id = auth.uid()
      AND m.role IN ('owner', 'admin')
    )
  );

-- Fix: Viewer role should be read-only on tags and campaigns tables
-- Extends the pattern from 20260414000002_viewer_readonly_core_tables.sql
-- Split ALL/permissive policies into:
--   SELECT: any org member (viewer can read)
--   INSERT/UPDATE/DELETE: agent, admin, owner only (viewer cannot write)

-- ============================================
-- TAGS
-- ============================================
-- Drop all known write policies (from various migrations)
DROP POLICY IF EXISTS "tags_insert" ON tags_crmecoup;
DROP POLICY IF EXISTS "tags_update" ON tags_crmecoup;
DROP POLICY IF EXISTS "tags_delete" ON tags_crmecoup;
DROP POLICY IF EXISTS "tags_insert_tenant" ON tags_crmecoup;
DROP POLICY IF EXISTS "tags_update_tenant" ON tags_crmecoup;
DROP POLICY IF EXISTS "tags_delete_tenant" ON tags_crmecoup;
DROP POLICY IF EXISTS "tags_insert_super_admin" ON tags_crmecoup;
DROP POLICY IF EXISTS "tags_update_super_admin" ON tags_crmecoup;
DROP POLICY IF EXISTS "tags_delete_super_admin" ON tags_crmecoup;
-- Drop and recreate select to use the same pattern as core tables
DROP POLICY IF EXISTS "tags_select" ON tags_crmecoup;

CREATE POLICY "tags_select" ON tags_crmecoup
  FOR SELECT USING (
    user_has_org_access_crmecoup(auth.uid(), org_id)
  );

CREATE POLICY "tags_insert" ON tags_crmecoup
  FOR INSERT WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin', 'agent'])
  );

CREATE POLICY "tags_update" ON tags_crmecoup
  FOR UPDATE USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin', 'agent'])
  );

CREATE POLICY "tags_delete" ON tags_crmecoup
  FOR DELETE USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin', 'agent'])
  );

-- ============================================
-- CAMPAIGNS
-- ============================================
-- Drop all known policies (except reseller which is SELECT-only and stays)
DROP POLICY IF EXISTS "Users can access org campaigns" ON campaigns_crmecoup;
DROP POLICY IF EXISTS "Users can access current org campaigns" ON campaigns_crmecoup;
DROP POLICY IF EXISTS "Users can manage their campaigns" ON campaigns_crmecoup;
DROP POLICY IF EXISTS "Users can create campaigns without org" ON campaigns_crmecoup;
DROP POLICY IF EXISTS "campaigns_select" ON campaigns_crmecoup;
DROP POLICY IF EXISTS "campaigns_insert" ON campaigns_crmecoup;
DROP POLICY IF EXISTS "campaigns_update" ON campaigns_crmecoup;
DROP POLICY IF EXISTS "campaigns_delete" ON campaigns_crmecoup;

CREATE POLICY "campaigns_select" ON campaigns_crmecoup
  FOR SELECT USING (
    user_has_org_access_crmecoup(auth.uid(), org_id)
  );

CREATE POLICY "campaigns_insert" ON campaigns_crmecoup
  FOR INSERT WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin', 'agent'])
  );

CREATE POLICY "campaigns_update" ON campaigns_crmecoup
  FOR UPDATE USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin', 'agent'])
  );

CREATE POLICY "campaigns_delete" ON campaigns_crmecoup
  FOR DELETE USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin', 'agent'])
  );

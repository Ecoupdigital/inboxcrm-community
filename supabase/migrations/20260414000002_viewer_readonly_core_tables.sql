-- Fix: Viewer role should be read-only on core operational tables
-- Split ALL/permissive policies into:
--   SELECT: any org member (viewer can read)
--   INSERT/UPDATE/DELETE: agent, admin, owner only (viewer cannot write)

-- ============================================
-- CONTACTS
-- ============================================
DROP POLICY IF EXISTS "Users can manage contacts from their orgs" ON contacts_crmecoup;
DROP POLICY IF EXISTS "contacts_org_isolation" ON contacts_crmecoup;
DROP POLICY IF EXISTS "contacts_select" ON contacts_crmecoup;
DROP POLICY IF EXISTS "contacts_insert" ON contacts_crmecoup;
DROP POLICY IF EXISTS "contacts_update" ON contacts_crmecoup;
DROP POLICY IF EXISTS "contacts_delete" ON contacts_crmecoup;

CREATE POLICY "contacts_select" ON contacts_crmecoup
  FOR SELECT USING (
    current_setting('app.current_org_id', true)::uuid = org_id
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
  );

CREATE POLICY "contacts_insert" ON contacts_crmecoup
  FOR INSERT WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin', 'agent'])
  );

CREATE POLICY "contacts_update" ON contacts_crmecoup
  FOR UPDATE USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin', 'agent'])
  );

CREATE POLICY "contacts_delete" ON contacts_crmecoup
  FOR DELETE USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin', 'agent'])
  );

-- ============================================
-- DEALS
-- ============================================
DROP POLICY IF EXISTS "Users can view deals from their orgs" ON deals_crmecoup;
DROP POLICY IF EXISTS "Users can create deals in their orgs" ON deals_crmecoup;
DROP POLICY IF EXISTS "Users can update deals in their orgs" ON deals_crmecoup;
DROP POLICY IF EXISTS "Users can delete deals in their orgs" ON deals_crmecoup;
DROP POLICY IF EXISTS "deals_select" ON deals_crmecoup;
DROP POLICY IF EXISTS "deals_insert" ON deals_crmecoup;
DROP POLICY IF EXISTS "deals_update" ON deals_crmecoup;
DROP POLICY IF EXISTS "deals_delete" ON deals_crmecoup;

CREATE POLICY "deals_select" ON deals_crmecoup
  FOR SELECT USING (
    current_setting('app.current_org_id', true)::uuid = org_id
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
  );

CREATE POLICY "deals_insert" ON deals_crmecoup
  FOR INSERT WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin', 'agent'])
  );

CREATE POLICY "deals_update" ON deals_crmecoup
  FOR UPDATE USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin', 'agent'])
  );

CREATE POLICY "deals_delete" ON deals_crmecoup
  FOR DELETE USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin', 'agent'])
  );

-- ============================================
-- CONVERSATIONS
-- ============================================
DROP POLICY IF EXISTS "Users can manage conversations from their orgs" ON conversations_crmecoup;
DROP POLICY IF EXISTS "conversations_org_isolation" ON conversations_crmecoup;
DROP POLICY IF EXISTS "conversations_select" ON conversations_crmecoup;
DROP POLICY IF EXISTS "conversations_insert" ON conversations_crmecoup;
DROP POLICY IF EXISTS "conversations_update" ON conversations_crmecoup;
DROP POLICY IF EXISTS "conversations_delete" ON conversations_crmecoup;

CREATE POLICY "conversations_select" ON conversations_crmecoup
  FOR SELECT USING (
    current_setting('app.current_org_id', true)::uuid = org_id
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
  );

CREATE POLICY "conversations_insert" ON conversations_crmecoup
  FOR INSERT WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin', 'agent'])
  );

CREATE POLICY "conversations_update" ON conversations_crmecoup
  FOR UPDATE USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin', 'agent'])
  );

CREATE POLICY "conversations_delete" ON conversations_crmecoup
  FOR DELETE USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin', 'agent'])
  );

-- ============================================
-- MESSAGES
-- ============================================
DROP POLICY IF EXISTS "Users can manage messages from their orgs" ON messages_crmecoup;
DROP POLICY IF EXISTS "messages_org_isolation" ON messages_crmecoup;
DROP POLICY IF EXISTS "messages_select" ON messages_crmecoup;
DROP POLICY IF EXISTS "messages_insert" ON messages_crmecoup;
DROP POLICY IF EXISTS "messages_update" ON messages_crmecoup;
DROP POLICY IF EXISTS "messages_delete" ON messages_crmecoup;

CREATE POLICY "messages_select" ON messages_crmecoup
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM conversations_crmecoup c
      WHERE c.id = messages_crmecoup.conversation_id
      AND current_setting('app.current_org_id', true)::uuid = c.org_id
      AND user_has_org_access_crmecoup(auth.uid(), c.org_id)
    )
  );

CREATE POLICY "messages_insert" ON messages_crmecoup
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM conversations_crmecoup c
      WHERE c.id = messages_crmecoup.conversation_id
      AND user_has_org_role_crmecoup(c.org_id, ARRAY['owner', 'admin', 'agent'])
    )
  );

CREATE POLICY "messages_update" ON messages_crmecoup
  FOR UPDATE USING (
    EXISTS (
      SELECT 1 FROM conversations_crmecoup c
      WHERE c.id = messages_crmecoup.conversation_id
      AND user_has_org_role_crmecoup(c.org_id, ARRAY['owner', 'admin', 'agent'])
    )
  );

CREATE POLICY "messages_delete" ON messages_crmecoup
  FOR DELETE USING (
    EXISTS (
      SELECT 1 FROM conversations_crmecoup c
      WHERE c.id = messages_crmecoup.conversation_id
      AND user_has_org_role_crmecoup(c.org_id, ARRAY['owner', 'admin', 'agent'])
    )
  );

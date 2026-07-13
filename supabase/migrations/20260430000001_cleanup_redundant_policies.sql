-- ============================================================
-- Cleanup redundant RLS policies on core tables
-- Issue 3 from comparative audit
-- ============================================================

-- contacts_crmecoup: remove ALL policy (covered by SELECT + INSERT + UPDATE + DELETE)
DROP POLICY IF EXISTS "Users can access current org contacts" ON contacts_crmecoup;

-- conversations_crmecoup: remove ALL + duplicate INSERT
DROP POLICY IF EXISTS "Users can access current org conversations" ON conversations_crmecoup;
DROP POLICY IF EXISTS "Users can create conversations" ON conversations_crmecoup;

-- deals_crmecoup: remove duplicate CRUD policies (covered by deals_select/insert/update/delete)
DROP POLICY IF EXISTS "Users can delete org deals" ON deals_crmecoup;
DROP POLICY IF EXISTS "Users can insert org deals" ON deals_crmecoup;
DROP POLICY IF EXISTS "Users can update org deals" ON deals_crmecoup;

-- Result: contacts 6→5, conversations 7→5, deals 8→5 policies each

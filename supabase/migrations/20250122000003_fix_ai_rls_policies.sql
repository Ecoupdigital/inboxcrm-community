-- =====================================================
-- FIX AI RLS POLICIES
-- Migration: 20250122000003_fix_ai_rls_policies.sql
-- Description: Simplificar políticas RLS para funcionar com memberships_crmecoup
-- =====================================================

-- =====================================================
-- 1. REMOVER POLÍTICAS ANTIGAS
-- =====================================================

-- ai_configurations_crmecoup
DROP POLICY IF EXISTS "Users can view their org AI configurations" ON ai_configurations_crmecoup;
DROP POLICY IF EXISTS "Admins can manage AI configurations" ON ai_configurations_crmecoup;

-- knowledge_base_crmecoup
DROP POLICY IF EXISTS "Users can view their org knowledge base" ON knowledge_base_crmecoup;
DROP POLICY IF EXISTS "Users with permissions can manage knowledge base" ON knowledge_base_crmecoup;

-- =====================================================
-- 2. CRIAR POLÍTICAS SIMPLIFICADAS
-- =====================================================

-- ai_configurations_crmecoup - SELECT
CREATE POLICY "Users can view AI configs from their orgs"
  ON ai_configurations_crmecoup FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM memberships_crmecoup
      WHERE memberships_crmecoup.org_id = ai_configurations_crmecoup.org_id
      AND memberships_crmecoup.user_id = auth.uid()
    )
  );

-- ai_configurations_crmecoup - INSERT
CREATE POLICY "Owners and admins can insert AI configs"
  ON ai_configurations_crmecoup FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM memberships_crmecoup
      WHERE memberships_crmecoup.org_id = ai_configurations_crmecoup.org_id
      AND memberships_crmecoup.user_id = auth.uid()
      AND memberships_crmecoup.role IN ('owner', 'admin')
    )
  );

-- ai_configurations_crmecoup - UPDATE
CREATE POLICY "Owners and admins can update AI configs"
  ON ai_configurations_crmecoup FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM memberships_crmecoup
      WHERE memberships_crmecoup.org_id = ai_configurations_crmecoup.org_id
      AND memberships_crmecoup.user_id = auth.uid()
      AND memberships_crmecoup.role IN ('owner', 'admin')
    )
  );

-- ai_configurations_crmecoup - DELETE
CREATE POLICY "Owners and admins can delete AI configs"
  ON ai_configurations_crmecoup FOR DELETE
  USING (
    EXISTS (
      SELECT 1 FROM memberships_crmecoup
      WHERE memberships_crmecoup.org_id = ai_configurations_crmecoup.org_id
      AND memberships_crmecoup.user_id = auth.uid()
      AND memberships_crmecoup.role IN ('owner', 'admin')
    )
  );

-- knowledge_base_crmecoup - SELECT
CREATE POLICY "Users can view knowledge base from their orgs"
  ON knowledge_base_crmecoup FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM memberships_crmecoup
      WHERE memberships_crmecoup.org_id = knowledge_base_crmecoup.org_id
      AND memberships_crmecoup.user_id = auth.uid()
    )
  );

-- knowledge_base_crmecoup - INSERT
CREATE POLICY "Users can insert knowledge base in their orgs"
  ON knowledge_base_crmecoup FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM memberships_crmecoup
      WHERE memberships_crmecoup.org_id = knowledge_base_crmecoup.org_id
      AND memberships_crmecoup.user_id = auth.uid()
      AND memberships_crmecoup.role IN ('owner', 'admin', 'agent')
    )
  );

-- knowledge_base_crmecoup - UPDATE
CREATE POLICY "Users can update knowledge base in their orgs"
  ON knowledge_base_crmecoup FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM memberships_crmecoup
      WHERE memberships_crmecoup.org_id = knowledge_base_crmecoup.org_id
      AND memberships_crmecoup.user_id = auth.uid()
      AND memberships_crmecoup.role IN ('owner', 'admin', 'agent')
    )
  );

-- knowledge_base_crmecoup - DELETE
CREATE POLICY "Users can delete knowledge base in their orgs"
  ON knowledge_base_crmecoup FOR DELETE
  USING (
    EXISTS (
      SELECT 1 FROM memberships_crmecoup
      WHERE memberships_crmecoup.org_id = knowledge_base_crmecoup.org_id
      AND memberships_crmecoup.user_id = auth.uid()
      AND memberships_crmecoup.role IN ('owner', 'admin', 'agent')
    )
  );

-- =====================================================
-- 3. COMENTÁRIOS
-- =====================================================

COMMENT ON POLICY "Users can view AI configs from their orgs" ON ai_configurations_crmecoup IS
  'Membros podem visualizar configurações de IA da sua organização';

COMMENT ON POLICY "Owners and admins can insert AI configs" ON ai_configurations_crmecoup IS
  'Apenas owners e admins podem criar configurações de IA';

COMMENT ON POLICY "Users can view knowledge base from their orgs" ON knowledge_base_crmecoup IS
  'Membros podem visualizar a base de conhecimento da sua organização';

COMMENT ON POLICY "Users can insert knowledge base in their orgs" ON knowledge_base_crmecoup IS
  'Owners, admins e agents podem adicionar documentos à base de conhecimento';

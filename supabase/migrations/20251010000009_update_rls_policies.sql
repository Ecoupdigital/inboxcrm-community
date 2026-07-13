-- Migration: Update RLS Policies to Use Session Variable
-- Description: Modifica todas as políticas RLS para filtrar pela organização ativa
-- Date: 2025-10-10

-- =====================================================
-- IMPORTANTE: Esta migração substitui as políticas RLS existentes
-- para usar a session variable app.current_org_id
-- =====================================================

-- =====================================================
-- DEALS
-- =====================================================

DROP POLICY IF EXISTS "Users can access org deals" ON deals_crmecoup;

CREATE POLICY "Users can access current org deals" ON deals_crmecoup
FOR ALL
USING (
  current_org_matches(org_id)
  AND user_has_org_access_crmecoup(auth.uid(), org_id)
);

COMMENT ON POLICY "Users can access current org deals" ON deals_crmecoup IS
'Permite acesso apenas aos deals da organização ativa na sessão';

-- =====================================================
-- CONTACTS
-- =====================================================

DROP POLICY IF EXISTS "Users can access org contacts" ON contacts_crmecoup;

CREATE POLICY "Users can access current org contacts" ON contacts_crmecoup
FOR ALL
USING (
  current_org_matches(org_id)
  AND user_has_org_access_crmecoup(auth.uid(), org_id)
);

COMMENT ON POLICY "Users can access current org contacts" ON contacts_crmecoup IS
'Permite acesso apenas aos contatos da organização ativa na sessão';

-- =====================================================
-- CONVERSATIONS
-- =====================================================

DROP POLICY IF EXISTS "Users can access org conversations" ON conversations_crmecoup;

CREATE POLICY "Users can access current org conversations" ON conversations_crmecoup
FOR ALL
USING (
  current_org_matches(org_id)
  AND user_has_org_access_crmecoup(auth.uid(), org_id)
);

COMMENT ON POLICY "Users can access current org conversations" ON conversations_crmecoup IS
'Permite acesso apenas às conversas da organização ativa na sessão';

-- =====================================================
-- MESSAGES
-- =====================================================

DROP POLICY IF EXISTS "Users can access conversation messages" ON messages_crmecoup;

CREATE POLICY "Users can access current org messages" ON messages_crmecoup
FOR ALL
USING (
  EXISTS (
    SELECT 1 FROM conversations_crmecoup
    WHERE id = messages_crmecoup.conversation_id
    AND current_org_matches(org_id)
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
  )
);

COMMENT ON POLICY "Users can access current org messages" ON messages_crmecoup IS
'Permite acesso apenas às mensagens de conversas da organização ativa';

-- =====================================================
-- CAMPAIGNS
-- =====================================================

DROP POLICY IF EXISTS "Users can access org campaigns" ON campaigns_crmecoup;

CREATE POLICY "Users can access current org campaigns" ON campaigns_crmecoup
FOR ALL
USING (
  current_org_matches(org_id)
  AND user_has_org_access_crmecoup(auth.uid(), org_id)
);

COMMENT ON POLICY "Users can access current org campaigns" ON campaigns_crmecoup IS
'Permite acesso apenas às campanhas da organização ativa na sessão';

-- =====================================================
-- CAMPAIGN_MESSAGES
-- =====================================================

DROP POLICY IF EXISTS "Users can access campaign messages" ON campaign_messages_crmecoup;

CREATE POLICY "Users can access current org campaign messages" ON campaign_messages_crmecoup
FOR ALL
USING (
  EXISTS (
    SELECT 1 FROM campaigns_crmecoup
    WHERE id = campaign_messages_crmecoup.campaign_id
    AND current_org_matches(org_id)
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
  )
);

COMMENT ON POLICY "Users can access current org campaign messages" ON campaign_messages_crmecoup IS
'Permite acesso apenas às mensagens de campanhas da organização ativa';

-- =====================================================
-- CHANNELS
-- =====================================================

DROP POLICY IF EXISTS "Users can access org channels" ON channels_crmecoup;

CREATE POLICY "Users can access current org channels" ON channels_crmecoup
FOR ALL
USING (
  current_org_matches(org_id)
  AND user_has_org_access_crmecoup(auth.uid(), org_id)
);

COMMENT ON POLICY "Users can access current org channels" ON channels_crmecoup IS
'Permite acesso apenas aos canais da organização ativa na sessão';

-- =====================================================
-- PIPELINES
-- =====================================================

DROP POLICY IF EXISTS "Users can access org pipelines" ON pipelines_crmecoup;

CREATE POLICY "Users can access current org pipelines" ON pipelines_crmecoup
FOR ALL
USING (
  current_org_matches(org_id)
  AND user_has_org_access_crmecoup(auth.uid(), org_id)
);

COMMENT ON POLICY "Users can access current org pipelines" ON pipelines_crmecoup IS
'Permite acesso apenas aos pipelines da organização ativa na sessão';

-- =====================================================
-- STAGES
-- =====================================================

DROP POLICY IF EXISTS "Users can access pipeline stages" ON stages_crmecoup;

CREATE POLICY "Users can access current org stages" ON stages_crmecoup
FOR ALL
USING (
  current_org_matches(org_id)
  AND user_has_org_access_crmecoup(auth.uid(), org_id)
);

COMMENT ON POLICY "Users can access current org stages" ON stages_crmecoup IS
'Permite acesso apenas aos estágios da organização ativa na sessão';

-- =====================================================
-- MEMBERSHIPS
-- =====================================================

DROP POLICY IF EXISTS "Users can access their memberships" ON memberships_crmecoup;
DROP POLICY IF EXISTS "Super admins can manage memberships" ON memberships_crmecoup;

-- Memberships são especiais: usuário pode ver TODOS os seus memberships
-- independente da org ativa (para poder listar e trocar de org)
CREATE POLICY "Users can access their own memberships" ON memberships_crmecoup
FOR SELECT
USING (
  user_id = auth.uid()
  OR is_super_admin_crmecoup(auth.uid())
);

-- INSERT: só na org ativa ou super admin
CREATE POLICY "Users can insert current org memberships" ON memberships_crmecoup
FOR INSERT
WITH CHECK (
  (current_org_matches(org_id) AND user_has_org_access_crmecoup(auth.uid(), org_id))
  OR is_super_admin_crmecoup(auth.uid())
);

-- UPDATE: só na org ativa ou super admin
CREATE POLICY "Users can update current org memberships" ON memberships_crmecoup
FOR UPDATE
USING (
  (current_org_matches(org_id) AND user_has_org_access_crmecoup(auth.uid(), org_id))
  OR is_super_admin_crmecoup(auth.uid())
);

-- DELETE: só na org ativa ou super admin
CREATE POLICY "Users can delete current org memberships" ON memberships_crmecoup
FOR DELETE
USING (
  (current_org_matches(org_id) AND user_has_org_access_crmecoup(auth.uid(), org_id))
  OR is_super_admin_crmecoup(auth.uid())
);

COMMENT ON POLICY "Users can access their own memberships" ON memberships_crmecoup IS
'Permite ver todos os memberships do usuário (necessário para listar organizações)';

COMMENT ON POLICY "Users can insert current org memberships" ON memberships_crmecoup IS
'Permite inserir memberships apenas na organização ativa';

COMMENT ON POLICY "Users can update current org memberships" ON memberships_crmecoup IS
'Permite atualizar memberships apenas da organização ativa';

COMMENT ON POLICY "Users can delete current org memberships" ON memberships_crmecoup IS
'Permite deletar memberships apenas da organização ativa';

-- =====================================================
-- PIPELINE_RULES
-- =====================================================

DROP POLICY IF EXISTS "Users can access pipeline rules" ON pipeline_rules_crmecoup;

CREATE POLICY "Users can access current org pipeline rules" ON pipeline_rules_crmecoup
FOR ALL
USING (
  current_org_matches(org_id)
  AND user_has_org_access_crmecoup(auth.uid(), org_id)
);

COMMENT ON POLICY "Users can access current org pipeline rules" ON pipeline_rules_crmecoup IS
'Permite acesso apenas às regras de pipeline da organização ativa';

-- =====================================================
-- PERMISSIONS (system table - não precisa filtrar por org)
-- =====================================================
-- permissions_crmecoup não tem org_id, é uma tabela de sistema

-- =====================================================
-- USER_ROLES (tabela global - sem org_id)
-- =====================================================
-- user_roles_crmecoup não tem org_id, é uma tabela de sistema global
-- Não modificamos as políticas RLS desta tabela

-- =====================================================
-- VERIFICAÇÃO
-- =====================================================

-- Ver todas as políticas atualizadas
/*
SELECT
  tablename,
  policyname,
  cmd,
  qual as using_expression
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename LIKE '%_crmecoup'
  AND policyname LIKE '%current org%'
ORDER BY tablename, policyname;
*/

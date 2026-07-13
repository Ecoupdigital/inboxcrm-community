-- Migration: Fix All RLS Issues - FINAL
-- Description: Solução completa e definitiva para recursão infinita
-- Date: 2025-10-10

-- =====================================================
-- STEP 1: REMOVER TODAS AS POLÍTICAS QUE USAM A FUNÇÃO
-- =====================================================

-- Políticas em organizations_crmecoup
DROP POLICY IF EXISTS "Users can access their organizations" ON organizations_crmecoup;
DROP POLICY IF EXISTS "Super admins can manage organizations" ON organizations_crmecoup;

-- Políticas em memberships_crmecoup
DROP POLICY IF EXISTS "Users can access their memberships" ON memberships_crmecoup;
DROP POLICY IF EXISTS "Super admins can manage memberships" ON memberships_crmecoup;

-- Políticas em admin_audit_log_crmecoup
DROP POLICY IF EXISTS "Super admins can view audit log" ON admin_audit_log_crmecoup;
DROP POLICY IF EXISTS "Super admins can insert audit log" ON admin_audit_log_crmecoup;

-- Políticas em super_admins_crmecoup
DROP POLICY IF EXISTS "Users can view their own super admin status" ON super_admins_crmecoup;
DROP POLICY IF EXISTS "Super admins can view all super admins" ON super_admins_crmecoup;
DROP POLICY IF EXISTS "Super admins can manage super admins" ON super_admins_crmecoup;
DROP POLICY IF EXISTS "Super admins can create super admins" ON super_admins_crmecoup;
DROP POLICY IF EXISTS "Super admins can update super admins" ON super_admins_crmecoup;
DROP POLICY IF EXISTS "Super admins can delete super admins" ON super_admins_crmecoup;
DROP POLICY IF EXISTS "Super admins can update their own login time" ON super_admins_crmecoup;
DROP POLICY IF EXISTS "Users can update their own super admin record" ON super_admins_crmecoup;

-- =====================================================
-- STEP 2: RECRIAR A FUNÇÃO COM SECURITY DEFINER
-- =====================================================

CREATE OR REPLACE FUNCTION is_super_admin_crmecoup(user_id_param UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
BEGIN
    -- SECURITY DEFINER faz esta função executar com privilégios do owner
    -- Isso ignora RLS e evita recursão infinita
    RETURN EXISTS (
        SELECT 1 FROM super_admins_crmecoup
        WHERE user_id = user_id_param AND is_active = true
    );
END;
$$;

-- =====================================================
-- STEP 3: RECRIAR POLÍTICAS DA TABELA SUPER_ADMINS
-- =====================================================

-- Permite que usuários vejam SEU PRÓPRIO registro (sem recursão)
CREATE POLICY "Users can view their own super admin status" ON super_admins_crmecoup
FOR SELECT USING (
    user_id = auth.uid()
);

-- Permite que usuários atualizem SEU PRÓPRIO registro
CREATE POLICY "Users can update their own super admin record" ON super_admins_crmecoup
FOR UPDATE USING (
    user_id = auth.uid()
);

-- =====================================================
-- STEP 4: RECRIAR POLÍTICAS DE ORGANIZATIONS
-- =====================================================

CREATE POLICY "Users can access their organizations" ON organizations_crmecoup
FOR SELECT USING (
    public.user_has_org_access_crmecoup(auth.uid(), id)
    OR is_super_admin_crmecoup(auth.uid())
);

CREATE POLICY "Super admins can manage organizations" ON organizations_crmecoup
FOR ALL USING (is_super_admin_crmecoup(auth.uid()));

-- =====================================================
-- STEP 5: RECRIAR POLÍTICAS DE MEMBERSHIPS
-- =====================================================

CREATE POLICY "Users can access their memberships" ON memberships_crmecoup
FOR SELECT USING (
    user_id = auth.uid()
    OR public.user_has_org_access_crmecoup(auth.uid(), org_id)
    OR is_super_admin_crmecoup(auth.uid())
);

CREATE POLICY "Super admins can manage memberships" ON memberships_crmecoup
FOR ALL USING (is_super_admin_crmecoup(auth.uid()));

-- =====================================================
-- STEP 6: RECRIAR POLÍTICAS DE AUDIT LOG
-- =====================================================

CREATE POLICY "Super admins can view audit log" ON admin_audit_log_crmecoup
FOR SELECT USING (is_super_admin_crmecoup(auth.uid()));

CREATE POLICY "Super admins can insert audit log" ON admin_audit_log_crmecoup
FOR INSERT WITH CHECK (is_super_admin_crmecoup(auth.uid()));

-- =====================================================
-- COMENTÁRIOS
-- =====================================================

COMMENT ON FUNCTION is_super_admin_crmecoup IS
'Verifica se usuário é super admin. Usa SECURITY DEFINER para evitar recursão infinita de RLS';

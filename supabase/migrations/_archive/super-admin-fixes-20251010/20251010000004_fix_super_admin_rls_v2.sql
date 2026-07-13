-- Migration: Fix Super Admin RLS Policies v2
-- Description: Remove todas as políticas e recria apenas as necessárias (sem recursão)
-- Date: 2025-10-10

-- =====================================================
-- STEP 1: REMOVER TODAS AS POLÍTICAS EXISTENTES
-- =====================================================

DROP POLICY IF EXISTS "Users can view their own super admin status" ON super_admins_crmecoup;
DROP POLICY IF EXISTS "Super admins can view all super admins" ON super_admins_crmecoup;
DROP POLICY IF EXISTS "Super admins can manage super admins" ON super_admins_crmecoup;
DROP POLICY IF EXISTS "Super admins can create super admins" ON super_admins_crmecoup;
DROP POLICY IF EXISTS "Super admins can update super admins" ON super_admins_crmecoup;
DROP POLICY IF EXISTS "Super admins can delete super admins" ON super_admins_crmecoup;
DROP POLICY IF EXISTS "Super admins can update their own login time" ON super_admins_crmecoup;

-- =====================================================
-- STEP 2: CRIAR POLÍTICAS SIMPLES (SEM RECURSÃO)
-- =====================================================

-- Política 1: Qualquer usuário autenticado pode ver SEU PRÓPRIO registro
-- Isso permite verificar se o usuário é super admin SEM causar recursão
CREATE POLICY "Users can view their own super admin status" ON super_admins_crmecoup
FOR SELECT USING (
    user_id = auth.uid()
);

-- Política 2: Usuários podem atualizar SEU PRÓPRIO registro (para last_login_at)
CREATE POLICY "Users can update their own super admin record" ON super_admins_crmecoup
FOR UPDATE USING (
    user_id = auth.uid()
);

-- =====================================================
-- COMENTÁRIOS
-- =====================================================

COMMENT ON POLICY "Users can view their own super admin status" ON super_admins_crmecoup IS
'Permite que usuários verifiquem seu próprio status de super admin sem recursão infinita';

COMMENT ON POLICY "Users can update their own super admin record" ON super_admins_crmecoup IS
'Permite atualizar o próprio registro (ex: last_login_at) sem recursão';

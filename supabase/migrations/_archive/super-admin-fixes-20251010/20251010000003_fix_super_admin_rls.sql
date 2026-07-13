-- Migration: Fix Super Admin RLS Policies
-- Description: Corrige o problema de ciclo vicioso nas políticas RLS
-- Date: 2025-10-10

-- =====================================================
-- PROBLEMA: Usuário não consegue verificar se é super admin
-- porque a política RLS exige que ele JÁ seja super admin
-- =====================================================

-- Remover políticas antigas que causam o ciclo vicioso
DROP POLICY IF EXISTS "Super admins can view all super admins" ON super_admins_crmecoup;
DROP POLICY IF EXISTS "Super admins can manage super admins" ON super_admins_crmecoup;

-- =====================================================
-- SOLUÇÃO: Permitir que usuários vejam APENAS seu próprio registro
-- =====================================================

-- Política 1: Qualquer usuário autenticado pode ver SEU PRÓPRIO registro de super admin
-- Esta política permite que usuários verifiquem se são super admins SEM causar recursão
CREATE POLICY "Users can view their own super admin status" ON super_admins_crmecoup
FOR SELECT USING (
    user_id = auth.uid()
);

-- Política 2: Permitir que super admins atualizem seu próprio last_login_at
-- Limitada ao próprio usuário para evitar recursão
CREATE POLICY "Super admins can update their own login time" ON super_admins_crmecoup
FOR UPDATE USING (
    user_id = auth.uid()
);

-- =====================================================
-- COMENTÁRIOS
-- =====================================================

COMMENT ON POLICY "Users can view their own super admin status" ON super_admins_crmecoup IS
'Permite que qualquer usuário autenticado verifique se ELE MESMO é super admin, quebrando o ciclo vicioso';

COMMENT ON POLICY "Super admins can update their own login time" ON super_admins_crmecoup IS
'Permite que super admins atualizem seu próprio timestamp de login sem causar recursão';

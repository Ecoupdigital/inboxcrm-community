-- Migration: Fix Infinite Recursion - Final Solution
-- Description: Recria a função is_super_admin_crmecoup com SECURITY DEFINER para evitar RLS
-- Date: 2025-10-10

-- =====================================================
-- PROBLEMA: A função is_super_admin_crmecoup() sofre de RLS,
-- causando recursão infinita quando usada em políticas
-- =====================================================

-- =====================================================
-- SOLUÇÃO: Recriar a função como SECURITY DEFINER
-- Isso faz a função executar com privilégios do owner,
-- ignorando RLS e evitando recursão
-- =====================================================

-- Drop e recria a função com SET search_path para segurança
DROP FUNCTION IF EXISTS is_super_admin_crmecoup(UUID);

CREATE OR REPLACE FUNCTION is_super_admin_crmecoup(user_id_param UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
BEGIN
    -- Esta função executa com privilégios de owner (SECURITY DEFINER)
    -- portanto ignora RLS e não causa recursão
    RETURN EXISTS (
        SELECT 1 FROM super_admins_crmecoup
        WHERE user_id = user_id_param AND is_active = true
    );
END;
$$;

-- =====================================================
-- COMENTÁRIOS
-- =====================================================

COMMENT ON FUNCTION is_super_admin_crmecoup IS
'Verifica se um usuário é super admin. Usa SECURITY DEFINER para evitar recursão infinita de RLS';

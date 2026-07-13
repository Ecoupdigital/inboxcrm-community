-- Migration: Fix Channels RLS Policy
-- Description: Corrige policy de channels_crmecoup para permitir INSERT
-- Date: 2025-01-08
-- Problem: Policy usa FOR ALL sem WITH CHECK, bloqueando INSERT

-- =====================================================
-- REMOVER POLICY GENÉRICA
-- =====================================================

DROP POLICY IF EXISTS "Users can access current org channels" ON channels_crmecoup;
DROP POLICY IF EXISTS "Users can access org channels" ON channels_crmecoup;

-- =====================================================
-- CRIAR POLICIES ESPECÍFICAS POR OPERAÇÃO
-- =====================================================

-- Policy para SELECT (ler canais)
CREATE POLICY "channels_select_policy" ON channels_crmecoup
FOR SELECT
USING (
  user_has_org_access_crmecoup(auth.uid(), org_id)
);

-- Policy para INSERT (criar canais)
CREATE POLICY "channels_insert_policy" ON channels_crmecoup
FOR INSERT
WITH CHECK (
  user_has_org_access_crmecoup(auth.uid(), org_id)
);

-- Policy para UPDATE (atualizar canais)
CREATE POLICY "channels_update_policy" ON channels_crmecoup
FOR UPDATE
USING (
  user_has_org_access_crmecoup(auth.uid(), org_id)
)
WITH CHECK (
  user_has_org_access_crmecoup(auth.uid(), org_id)
);

-- Policy para DELETE (deletar canais)
CREATE POLICY "channels_delete_policy" ON channels_crmecoup
FOR DELETE
USING (
  user_has_org_access_crmecoup(auth.uid(), org_id)
);

-- =====================================================
-- COMENTÁRIOS
-- =====================================================

COMMENT ON POLICY "channels_select_policy" ON channels_crmecoup IS
'Permite que usuários vejam apenas canais da sua organização';

COMMENT ON POLICY "channels_insert_policy" ON channels_crmecoup IS
'Permite que usuários criem canais apenas na sua organização';

COMMENT ON POLICY "channels_update_policy" ON channels_crmecoup IS
'Permite que usuários atualizem apenas canais da sua organização';

COMMENT ON POLICY "channels_delete_policy" ON channels_crmecoup IS
'Permite que usuários deletem apenas canais da sua organização';

-- =====================================================
-- VERIFICAÇÃO
-- =====================================================

-- Para verificar as policies criadas:
-- SELECT
--   schemaname,
--   tablename,
--   policyname,
--   permissive,
--   roles,
--   cmd,
--   qual,
--   with_check
-- FROM pg_policies
-- WHERE tablename = 'channels_crmecoup';

-- Migration: Fix Deals RLS Policy for UPDATE operations
-- Description: Adiciona WITH CHECK clause para permitir UPDATE de stage_id
-- Date: 2025-01-08

-- O problema: a policy atual só tem USING, mas UPDATE precisa de WITH CHECK também
-- Sem WITH CHECK, o PostgreSQL rejeita updates porque não pode validar o novo estado

-- =====================================================
-- DEALS - Corrigir Policy para UPDATE
-- =====================================================

DROP POLICY IF EXISTS "Users can access current org deals" ON deals_crmecoup;

-- SELECT: só precisa de USING
CREATE POLICY "Users can select current org deals" ON deals_crmecoup
FOR SELECT
USING (
  current_org_matches(org_id)
  AND user_has_org_access_crmecoup(auth.uid(), org_id)
);

-- INSERT: precisa de WITH CHECK
CREATE POLICY "Users can insert current org deals" ON deals_crmecoup
FOR INSERT
WITH CHECK (
  current_org_matches(org_id)
  AND user_has_org_access_crmecoup(auth.uid(), org_id)
);

-- UPDATE: precisa de USING (para ver o registro) e WITH CHECK (para validar mudanças)
CREATE POLICY "Users can update current org deals" ON deals_crmecoup
FOR UPDATE
USING (
  current_org_matches(org_id)
  AND user_has_org_access_crmecoup(auth.uid(), org_id)
)
WITH CHECK (
  -- O registro atualizado deve continuar na mesma org
  current_org_matches(org_id)
  AND user_has_org_access_crmecoup(auth.uid(), org_id)
);

-- DELETE: só precisa de USING
CREATE POLICY "Users can delete current org deals" ON deals_crmecoup
FOR DELETE
USING (
  current_org_matches(org_id)
  AND user_has_org_access_crmecoup(auth.uid(), org_id)
);

-- Comments
COMMENT ON POLICY "Users can select current org deals" ON deals_crmecoup IS
'Permite ler deals da organização ativa na sessão';

COMMENT ON POLICY "Users can insert current org deals" ON deals_crmecoup IS
'Permite criar deals na organização ativa na sessão';

COMMENT ON POLICY "Users can update current org deals" ON deals_crmecoup IS
'Permite atualizar deals da organização ativa (incluindo stage_id)';

COMMENT ON POLICY "Users can delete current org deals" ON deals_crmecoup IS
'Permite deletar deals da organização ativa na sessão';

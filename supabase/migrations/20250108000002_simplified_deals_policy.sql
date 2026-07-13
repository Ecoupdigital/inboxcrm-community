-- Migration: Simplified Deals RLS Policy
-- Description: Remove dependência de current_org_matches para simplificar
-- Date: 2025-01-08

-- O problema: current_org_matches pode estar falhando ou session variable não está setada
-- Solução: Usar apenas user_has_org_access_crmecoup que verifica membership

-- =====================================================
-- DEALS - Policy Simplificada
-- =====================================================

DROP POLICY IF EXISTS "Users can select current org deals" ON deals_crmecoup;
DROP POLICY IF EXISTS "Users can insert current org deals" ON deals_crmecoup;
DROP POLICY IF EXISTS "Users can update current org deals" ON deals_crmecoup;
DROP POLICY IF EXISTS "Users can delete current org deals" ON deals_crmecoup;

-- SELECT: usuário pode ver deals das orgs que tem acesso
CREATE POLICY "Users can select org deals" ON deals_crmecoup
FOR SELECT
USING (
  public.user_has_org_access_crmecoup(auth.uid(), org_id)
);

-- INSERT: usuário pode criar deals nas orgs que tem acesso
CREATE POLICY "Users can insert org deals" ON deals_crmecoup
FOR INSERT
WITH CHECK (
  public.user_has_org_access_crmecoup(auth.uid(), org_id)
);

-- UPDATE: usuário pode atualizar deals das orgs que tem acesso
-- CRÍTICO: WITH CHECK valida que o deal continua na mesma org após update
CREATE POLICY "Users can update org deals" ON deals_crmecoup
FOR UPDATE
USING (
  public.user_has_org_access_crmecoup(auth.uid(), org_id)
)
WITH CHECK (
  public.user_has_org_access_crmecoup(auth.uid(), org_id)
);

-- DELETE: usuário pode deletar deals das orgs que tem acesso
CREATE POLICY "Users can delete org deals" ON deals_crmecoup
FOR DELETE
USING (
  public.user_has_org_access_crmecoup(auth.uid(), org_id)
);

-- Comments
COMMENT ON POLICY "Users can select org deals" ON deals_crmecoup IS
'Permite ler deals das organizações que o usuário tem acesso (via memberships)';

COMMENT ON POLICY "Users can insert org deals" ON deals_crmecoup IS
'Permite criar deals nas organizações que o usuário tem acesso';

COMMENT ON POLICY "Users can update org deals" ON deals_crmecoup IS
'Permite atualizar deals (incluindo stage_id) nas organizações que o usuário tem acesso';

COMMENT ON POLICY "Users can delete org deals" ON deals_crmecoup IS
'Permite deletar deals das organizações que o usuário tem acesso';

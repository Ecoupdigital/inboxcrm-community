-- =====================================================
-- Fase 38-02: Endurecer activities_insert (role check)
-- =====================================================
-- Policy atual activities_insert so checa user_has_org_access (qualquer membro,
-- incluindo viewer e member, passa). Matriz positiva espera DENY pra member/viewer
-- e ALLOW para owner/admin/agent. Alinhar predicate com activities_update_role_check
-- e activities_delete_role_check.
-- =====================================================

DROP POLICY IF EXISTS activities_insert ON public.activities_crmecoup;

CREATE POLICY activities_insert
  ON public.activities_crmecoup
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin', 'agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

COMMENT ON POLICY activities_insert ON public.activities_crmecoup IS
  'Fase 38: INSERT exige role owner/admin/agent (alinhado com UPDATE/DELETE). Antes deixava qualquer membro (viewer/member) criar activities.';

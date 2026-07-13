-- Fase 66-01 bug 12 (regressao apontada na verificacao da fase 61):
-- memberships_self_or_admin_update usa current_setting('app.current_org_id')
-- que e NULL no pool do PostgREST (set_current_org_id grava em user_context_crmecoup,
-- nao no GUC) -> self-update de agent (toggle is_available em useAttendanceSettings)
-- afeta 0 linhas em silencio.
-- Admins ja sao cobertos por memberships_update_tenant (current_org_matches +
-- user_has_org_access_crmecoup + role owner/admin). Esta policy vira
-- exclusivamente o caminho de SELF-update, sem GUC, no padrao da fase 61.
DROP POLICY IF EXISTS memberships_self_or_admin_update ON public.memberships_crmecoup;
CREATE POLICY memberships_self_update ON public.memberships_crmecoup
  FOR UPDATE TO authenticated
  USING (
    auth.uid() = user_id
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
  )
  WITH CHECK (
    auth.uid() = user_id
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
  );

COMMENT ON POLICY memberships_self_update ON public.memberships_crmecoup IS
  'Self-update de membership (ex: toggle is_available). Sem GUC, padrao user_has_org_access_crmecoup (SECURITY DEFINER, le memberships diretamente). Fase 66-01 bug 12.';

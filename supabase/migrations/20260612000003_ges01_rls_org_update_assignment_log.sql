-- ONDA 0 / GES-01: current_setting('app.current_org_id') retorna NULL no pool
-- do PostgREST (GUC nunca e setada; set_current_org_id grava em
-- user_context_crmecoup desde 20251010000010). Policies abaixo nunca davam
-- match: UPDATE de settings afetava 0 linhas com toast de sucesso no frontend.
-- Fix: padrao de 20260428000001 — user_has_org_access_crmecoup + role check.

DROP POLICY IF EXISTS organizations_admin_update ON public.organizations_crmecoup;
CREATE POLICY organizations_admin_update ON public.organizations_crmecoup
  FOR UPDATE TO authenticated
  USING (
    user_has_org_access_crmecoup(auth.uid(), id)
    AND EXISTS (
      SELECT 1 FROM public.memberships_crmecoup m
      WHERE m.org_id = organizations_crmecoup.id
        AND m.user_id = auth.uid()
        AND m.role IN ('owner','admin')
    )
  )
  WITH CHECK (
    user_has_org_access_crmecoup(auth.uid(), id)
    AND EXISTS (
      SELECT 1 FROM public.memberships_crmecoup m
      WHERE m.org_id = organizations_crmecoup.id
        AND m.user_id = auth.uid()
        AND m.role IN ('owner','admin')
    )
  );

DROP POLICY IF EXISTS assignment_log_select ON public.assignment_log_crmecoup;
CREATE POLICY assignment_log_select ON public.assignment_log_crmecoup
  FOR SELECT TO authenticated
  USING (
    user_has_org_access_crmecoup(auth.uid(), org_id)
    AND EXISTS (
      SELECT 1 FROM public.memberships_crmecoup m
      WHERE m.org_id = assignment_log_crmecoup.org_id
        AND m.user_id = auth.uid()
        AND m.role IN ('owner','admin')
    )
  );

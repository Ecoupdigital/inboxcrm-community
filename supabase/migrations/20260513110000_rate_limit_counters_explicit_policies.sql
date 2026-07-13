-- ============================================================================
-- Fase 36-02: rate_limit_counters_crmecoup policies explícitas
-- Issue: https://github.com/Ecoupdigital/inbox-deal-flow/issues/9
-- ============================================================================
-- Fix P2: tabela tinha RLS habilitada mas zero policy, resultando em deny-all
-- pra `authenticated` (sem documentação explícita). Edge functions usam
-- service_role (bypassa RLS) ou chamam check_rate_limit() SECURITY DEFINER
-- (bypassa RLS via owner). Adicionar policies restritivas NAO quebra nada.
--
-- Comportamento desejado:
--   - SELECT: membros da org veem counters da propria org (observabilidade)
--   - SELECT: super_admin ve tudo
--   - WRITE: bloqueado pra authenticated. Service_role bypassa RLS automaticamente.
-- ============================================================================

DROP POLICY IF EXISTS rate_limit_counters_select_org ON rate_limit_counters_crmecoup;
DROP POLICY IF EXISTS rate_limit_counters_write_super_admin ON rate_limit_counters_crmecoup;

CREATE POLICY rate_limit_counters_select_org
  ON rate_limit_counters_crmecoup
  FOR SELECT
  TO authenticated
  USING (
    user_has_org_access_crmecoup(auth.uid(), org_id)
    OR is_super_admin_crmecoup(auth.uid())
  );

CREATE POLICY rate_limit_counters_write_super_admin
  ON rate_limit_counters_crmecoup
  FOR ALL
  TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()))
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

COMMENT ON POLICY rate_limit_counters_select_org ON rate_limit_counters_crmecoup IS
  'Membros da org observam counters da propria org. Super admin ve tudo. Fase 36-02.';

COMMENT ON POLICY rate_limit_counters_write_super_admin ON rate_limit_counters_crmecoup IS
  'Write bloqueado pra authenticated. Service_role bypassa RLS; check_rate_limit() RPC eh SECURITY DEFINER. Fase 36-02.';

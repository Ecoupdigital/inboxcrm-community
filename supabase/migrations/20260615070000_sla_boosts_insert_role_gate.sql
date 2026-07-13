-- SECURITY (consistência): alinha o INSERT de conversation_sla_config + boosts ao seu UPDATE.
--
-- Ambas as tabelas tinham UPDATE/DELETE role-gated (owner/admin/agent +super) mas INSERT
-- permissivo (user_has_org_access = qualquer membro, incl. futuro viewer/member). Inconsistência:
-- non-admin nao podia MODIFICAR mas podia CRIAR. conversation_sla_config vive em Settings
-- (<AdminRoute>, owner/admin) — criar config de SLA por membro contradiz a intenção.
--
-- Hoje o PROD so tem owner/admin/agent/reseller_admin (0 viewer/member) e o UPDATE ja inclui
-- agent → gatear o INSERT p/ owner/admin/agent NAO muda nada p/ os usuarios reais; so bloqueia
-- viewer/member (inexistentes, future-proof). Espelha o UPDATE de cada tabela. ZERO breakage.

-- conversation_sla_config -----------------------------------------------------
DROP POLICY IF EXISTS csc_insert ON public.conversation_sla_config_crmecoup;
CREATE POLICY csc_insert ON public.conversation_sla_config_crmecoup
  FOR INSERT
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
  );

-- boosts ----------------------------------------------------------------------
DROP POLICY IF EXISTS boosts_insert ON public.boosts_crmecoup;
CREATE POLICY boosts_insert ON public.boosts_crmecoup
  FOR INSERT
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
  );

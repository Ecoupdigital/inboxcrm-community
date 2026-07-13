-- SECURITY: fecha INSERT de channels_crmecoup p/ owner/admin (era qualquer membro).
--
-- BUG (priv-esc): channels_crmecoup tinha DUAS policies PERMISSIVE de INSERT:
--   • 'Admins can create channels' (20260413000002): current_org_matches AND access AND
--     role(['owner','admin']) — a INTENÇÃO (admin-only).
--   • 'channels_insert_policy' (20250108000012, legada): só user_has_org_access (QUALQUER role).
-- Policies permissivas são OR'd → a legada permissiva ANULA a admin-only: qualquer membro
-- (agent/viewer) insere canal. Comprovado ao vivo: um agent inseriu um canal com
-- config_json.base_url apontando p/ servidor externo (rogue channel).
--
-- Além disso, a policy admin-only depende de current_org_matches(org_id) (GUC de sessão), que
-- em requests PostgREST (conexões pooled) raramente está setado → na prática a criação de canal
-- por admin hoje depende justamente da policy permissiva. Por isso o fix NÃO é só dropar a
-- permissiva: precisa de uma policy role-only SEM GUC, espelhando channels_update_role_check /
-- channels_delete_role_check (que já existem e não usam o GUC).
--
-- FIX: dropar as duas policies de INSERT antigas e criar channels_insert_role_check role-only
-- (owner/admin +super +reseller pai), idêntica em forma às de UPDATE/DELETE. Puramente
-- restritivo. Service role (edge uazapi-instance etc.) bypassa RLS → intacto.

DROP POLICY IF EXISTS channels_insert_policy ON public.channels_crmecoup;
DROP POLICY IF EXISTS "Admins can create channels" ON public.channels_crmecoup;

CREATE POLICY channels_insert_role_check ON public.channels_crmecoup
  FOR INSERT
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

COMMENT ON POLICY channels_insert_role_check ON public.channels_crmecoup IS
  'SEC: criar canal só owner/admin (+super +reseller pai). Era qualquer membro (policy legada permissiva anulava a admin-only).';

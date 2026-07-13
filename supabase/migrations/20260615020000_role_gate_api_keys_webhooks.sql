-- Fase 76-08 hardening (SECURITY): gate de ROLE em api_keys + org_webhooks.
--
-- BUG (priv-esc + exfiltração): as tabelas api_keys_crmecoup e org_webhooks_crmecoup
-- nasceram (20260613222300) com UMA policy FOR ALL keyed em
-- user_has_org_access_crmecoup(auth.uid(), org_id) — que é TRUE para QUALQUER role
-- da org (owner/admin/agent/viewer/member), não só admin. A página /app/api-keys é
-- gated por <AdminRoute> (owner/admin) no FRONTEND, mas isso não é boundary: um membro
-- non-admin chama o PostgREST direto com o próprio JWT e:
--   • INSERT em org_webhooks → registra https://attacker/collect para 'message.received'
--     → EXFILTRA todas mensagens/contatos/deals da org em tempo real (dispatch-webhooks
--     dispara por trigger a cada evento).
--   • UPDATE/DELETE → desativa/apaga webhooks e keys de outros (DoS de integração).
--   • create_api_key (RPC SECURITY DEFINER) só checava user_has_org_access → qualquer
--     membro gera API key da API pública.
-- Comprovado ao vivo: agent inseriu webhook de exfiltração (RLS deixou passar).
--
-- FIX: espelha o padrão já usado nas superfícies sensíveis (channels/message_templates/
-- sla_config no 20260513023842_fase34X_viewer_role_extension) — gate por
-- user_has_org_role_crmecoup(org_id, ARRAY['owner','admin']) (+super_admin +reseller pai),
-- alinhado à intenção do <AdminRoute>. create_api_key passa a checar o mesmo role.
-- Puramente RESTRITIVO (nunca concede acesso novo). Caminho service_role (dispatch-webhooks,
-- resolve_api_key) bypassa RLS por definer → intacto.

-- ============================================================================
-- 1) api_keys_crmecoup — substitui policy permissiva por gate de role
-- ============================================================================
DROP POLICY IF EXISTS api_keys_org ON public.api_keys_crmecoup;

CREATE POLICY api_keys_role_check ON public.api_keys_crmecoup
  FOR ALL
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

-- ============================================================================
-- 2) org_webhooks_crmecoup — idem (este é o sink de exfiltração)
-- ============================================================================
DROP POLICY IF EXISTS webhooks_org ON public.org_webhooks_crmecoup;

CREATE POLICY webhooks_role_check ON public.org_webhooks_crmecoup
  FOR ALL
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

-- ============================================================================
-- 3) create_api_key RPC — guard de role (a RPC é SECURITY DEFINER e bypassa a RLS
--    acima no INSERT, então o gate PRECISA ser interno). Mantém o bypass de
--    service_role (auth.uid() IS NULL) p/ invocação interna.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.create_api_key(p_org_id uuid, p_name text)
 RETURNS TABLE(api_key text, key_prefix text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_key text; v_prefix text; v_hash text;
BEGIN
  -- service_role (auth.uid() NULL) passa; usuário precisa ser owner/admin (ou super/reseller pai).
  IF auth.uid() IS NOT NULL
     AND NOT (
       user_has_org_role_crmecoup(p_org_id, ARRAY['owner','admin'])
       OR is_super_admin_crmecoup(auth.uid())
       OR user_is_reseller_parent_of(p_org_id)
     ) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';
  END IF;
  v_key := 'sk_' || encode(extensions.gen_random_bytes(24), 'hex');
  v_prefix := substr(v_key,1,11);
  v_hash := encode(extensions.digest(v_key,'sha256'),'hex');
  INSERT INTO api_keys_crmecoup(org_id,name,key_prefix,key_hash,created_by) VALUES(p_org_id,p_name,v_prefix,v_hash,auth.uid());
  RETURN QUERY SELECT v_key, v_prefix;
END; $function$;

REVOKE EXECUTE ON FUNCTION public.create_api_key(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_api_key(uuid,text) TO authenticated, service_role;

COMMENT ON POLICY api_keys_role_check ON public.api_keys_crmecoup IS
  'Fase 76-08 SEC: gere/leia API keys só owner/admin (+super +reseller pai). Era org-wide (priv-esc).';
COMMENT ON POLICY webhooks_role_check ON public.org_webhooks_crmecoup IS
  'Fase 76-08 SEC: gere webhooks de saída só owner/admin (+super +reseller pai). Era org-wide (exfiltração).';

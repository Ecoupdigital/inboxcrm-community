-- SECURITY (sweep por-padrao: SECDEF write authenticated-exposed sem guard de org): tranca 2 fns
-- internas a service_role.
--
--   • check_org_quota(p_org_id, p_metric, p_delta) -> INSERT/UPDATE em usage_counters_crmecoup
--     (incrementa o contador de uso da org). SEM guard de org. authenticated podia chamar
--     check_org_quota(<org alheia>, <metrica>, <delta grande>) e INFLAR o uso de QUALQUER org ->
--     empurra a vitima sobre a quota (pode bloquear o servico dela) / corrompe billing. IDOR write.
--     E rastreamento de quota SERVER-SIDE; sem caller frontend/edge (chamado por service_role/trigger).
--   • resolve_api_key(p_key_hash) -> resolve uma API key (org_id+scopes) e marca last_used_at. Bloqueia
--     anon por guard, mas authenticated nao tem motivo. Caller real = edge public-api via service role
--     (admin.rpc). Exposicao indevida a authenticated.
--
-- Ambas internas/service_role. REVOKE anon+authenticated/GRANT service_role (postgres owner e
-- service_role retem). Nota: set_current_org_id JA tem guard (user_has_org_access OR is_super_admin),
-- entao mark_conversation_read (que usa get_current_org_id) NAO e explotavel -> sem acao la.
-- ACL-only (NAO executei - escrevem usage_counters/last_used_at). Validado has_function_privilege.

REVOKE ALL ON FUNCTION public.check_org_quota(uuid, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_org_quota(uuid, text, integer) TO service_role;

REVOKE ALL ON FUNCTION public.resolve_api_key(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_api_key(text) TO service_role;

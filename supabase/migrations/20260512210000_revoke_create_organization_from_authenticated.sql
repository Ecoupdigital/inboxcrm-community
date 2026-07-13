-- Fase 34-02: Revoke create_organization_with_owner_id de authenticated/anon/PUBLIC
--
-- Vulnerabilidade: RPC era executavel por qualquer authenticated user direto via REST.
-- Gate de super_admin existia apenas na edge function admin-create-organization,
-- mas qualquer member podia pular a edge e chamar a RPC.
--
-- Fix: REVOKE EXECUTE de PUBLIC/authenticated/anon. Manter service_role (edge function usa).
-- Edge function admin-create-organization continua funcionando (usa supabaseAdmin = service_role).

REVOKE EXECUTE ON FUNCTION create_organization_with_owner_id(text, uuid, text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION create_organization_with_owner_id(text, uuid, text, text) FROM authenticated;
REVOKE EXECUTE ON FUNCTION create_organization_with_owner_id(text, uuid, text, text) FROM anon;

-- service_role mantem (edge function admin-create-organization usa)
GRANT EXECUTE ON FUNCTION create_organization_with_owner_id(text, uuid, text, text) TO service_role;

-- SECURITY (sweep por-padrao: escrita em tabela de privilegio anon-exposed): endurece 2 funcoes.
--
--   • create_first_super_admin(admin_email) -> INSERT em super_admins_crmecoup. E uma primitiva de
--     BOOTSTRAP: so age se admin_count=0 (nenhum super admin ativo). Inerte hoje (existem super
--     admins), mas FRAGIL: se todos os super_admins fossem desativados (is_active=false), um anonimo
--     podia promover QUALQUER email a super_admin (escalacao total). Sem caller no app (bootstrap e
--     manual via service_role/SQL). -> REVOKE anon+authenticated, GRANT service_role.
--   • create_organization_full_crmecoup(...) -> cria org + membership de owner. Tem guard solido
--     (IF NOT is_super_admin THEN RAISE), entao anon ja era barrado por comportamento; mas remove o
--     vetor anon por defesa em profundidade (mantem authenticated; o guard garante so super_admin).
--
-- ACL-only (NAO executei as funcoes - criariam super-admin/org). Validado has_function_privilege.

REVOKE ALL ON FUNCTION public.create_first_super_admin(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_first_super_admin(text) TO service_role;

REVOKE ALL ON FUNCTION public.create_organization_full_crmecoup(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_organization_full_crmecoup(text, text, text, text) TO authenticated, service_role;

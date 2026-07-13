-- SECURITY (triagem do restante anon-exposed): fecha o anon-escape em get_contact_facets.
--
-- get_contact_facets(p_org_id) e SECDEF e retorna facetas/estatisticas da base de contatos de uma org
-- (total, com_email, com_phone, com_company, fontes). Guard = `IF auth.uid() IS NOT NULL AND NOT
-- user_has_org_access THEN RAISE` -> barra authenticated cross-org mas DEIXA ANON PASSAR (uid NULL).
-- Com anon=X, um anonimo lia o tamanho/composicao/fontes da base de contatos de QUALQUER org
-- (info-disclosure cross-org). Caller real = frontend Contacts.tsx (authenticated, propria org).
--
-- Mesmo fix de cancel_scheduled_message #266 / clone_automation #267 / handover #269: REVOKE anon
-- (guard cobre authenticated cross-org; service_role com uid NULL segue passando). Validado
-- has_function_privilege contra PROD.

REVOKE ALL ON FUNCTION public.get_contact_facets(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_contact_facets(uuid) TO authenticated, service_role;

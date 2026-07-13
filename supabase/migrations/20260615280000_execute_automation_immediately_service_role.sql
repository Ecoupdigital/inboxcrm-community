-- SECURITY (HIGH, gap remanescente da classe dispatcher): tranca execute_automation_immediately a
-- service_role. Surfou ao escrever a suite de regressao (#279): a funcao tinha anon=X.
--
-- execute_automation_immediately(p_automation_id, p_org_id, ...) e SECURITY DEFINER e dispara a
-- automacao NA HORA via call_automation_executor_simple -> pode causar envio REAL de WhatsApp. O
-- guard interno e do tipo `IF auth.uid() IS NOT NULL AND NOT user_has_org_access THEN RAISE`, que
-- barra authenticated cross-org mas DEIXA ANON PASSAR (auth.uid() NULL -> condicao falsa). Com
-- anon=X via PostgREST, um anonimo podia disparar a automacao de QUALQUER org (envio real cross-org
-- + DoS) -- mesma classe do trigger_automation (#270), que ficou de fora la.
--
-- Unico caller e a funcao SQL trigger_automation (SECURITY DEFINER owner postgres -> chama como
-- postgres). Zero caller frontend/edge. Logo REVOKE anon+authenticated / GRANT service_role nao
-- quebra fluxo (postgres owner retem EXECUTE; service_role tambem). Consistente com #270.
--
-- ACL-only (nao executei a funcao - dispararia automacao/envio). Validado has_function_privilege.

REVOKE ALL ON FUNCTION public.execute_automation_immediately(uuid, uuid, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.execute_automation_immediately(uuid, uuid, jsonb, jsonb) TO service_role;

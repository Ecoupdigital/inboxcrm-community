-- SECURITY (sweep a50): fecha o anon-escape em request_handover_to_human e return_to_ai.
--
-- Ambas receberam em #262 (20260615120000) o guard
--   IF auth.uid() IS NOT NULL AND EXISTS (... NOT user_has_org_access ...) THEN RAISE
-- que barra o authenticated cross-org mas DEIXA ANON PASSAR (auth.uid() NULL -> condicao falsa ->
-- sem RAISE -> executa). Com anon=X via PostgREST, um anonimo podia manipular o estado de handover/
-- IA de QUALQUER conversa cross-org (pedir atendimento humano / devolver pra IA), causando disrupcao
-- no atendimento da org-vitima.
--
-- Mesmo tratamento de cancel_scheduled_message (#266) e clone_automation (#267): remove so o vetor
-- anon; o guard interno cobre authenticated cross-org e service_role (auth.uid() NULL) segue passando.
-- Callers legitimos: return_to_ai <- frontend useConversationAssignment (authenticated);
-- request_handover_to_human <- edge ai-function-executor (service role). Ambos preservados.
-- Validado via has_function_privilege contra PROD (tx+rollback).

REVOKE ALL ON FUNCTION public.request_handover_to_human(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_handover_to_human(uuid, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.return_to_ai(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.return_to_ai(uuid) TO authenticated, service_role;

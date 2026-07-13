-- SECURITY (sweep a50 — fecho do write-set restante): endurece ACL de funcoes SECURITY DEFINER
-- de contador/estado expostas a anon (anon=X) sem guard.
--
--   • increment_custom_tool_execution(org_id, tool_name) — UPDATE de contador, SEM guard. Caller real:
--     edge custom-tool-executor via auth.supabaseAdmin (service role). Interno -> service_role only.
--   • increment_automation_stats(automation_id, success) — UPDATE de stats, SEM guard. Caller real:
--     edge automation-executor via service role. Interno -> service_role only.
--   • increment_template_usage(template_id) — UPDATE de contador, SEM guard. Callers: frontend
--     ChatInput (authenticated) E edge ai-function-executor (service role). Mantem authenticated
--     (uso legitimo do app; abuso cross-org e so inflacao cosmetica de contador, sem leak/dano);
--     remove so o vetor anon.
--   • resume_ai_conversation(conv_id, user_id) / cancel_sync_history(sync_id) — UPDATE de estado, SEM
--     guard e SEM caller frontend/edge encontrado. Remove o vetor anon (mais exposto). [Follow-up
--     menor documentado: guard de org p/ authenticated cross-org, quando/se um caller autenticado
--     for confirmado — exige resolver org do recurso.]
--
-- Nota (confirmada pelo up-revisor em #270): no Supabase o role `authenticated` recebe EXECUTE por
-- default-privilege direto, entao `REVOKE FROM PUBLIC` sozinho NAO remove o acesso de authenticated;
-- e preciso revogar `anon`/`authenticated` explicitamente.
--
-- Validado via has_function_privilege contra PROD (tx+rollback). increment_tool_execution e
-- create_organization_full_crmecoup ja eram guarded (sem acao).

REVOKE ALL ON FUNCTION public.increment_custom_tool_execution(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_custom_tool_execution(uuid, text) TO service_role;

REVOKE ALL ON FUNCTION public.increment_automation_stats(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_automation_stats(uuid, boolean) TO service_role;

REVOKE ALL ON FUNCTION public.increment_template_usage(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.increment_template_usage(uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.resume_ai_conversation(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resume_ai_conversation(uuid, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.cancel_sync_history(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_sync_history(uuid) TO authenticated, service_role;

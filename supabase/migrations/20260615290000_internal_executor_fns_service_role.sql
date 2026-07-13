-- SECURITY (HIGH, completude do sweep dispatcher): tranca a service_role 7 funcoes SECDEF internas
-- que disparam EXECUCAO/ENVIO e ainda estavam com anon=X. Surfaram num sweep por PADRAO (corpo chama
-- call_automation_executor* / net.http_post), que pega o que o sweep por-nome do #270/#280 perdeu.
--
--   • call_automation_executor / call_automation_executor_simple(automation_id, execution_id, data,
--     ctx) -> fazem net.http_post pro edge automation-executor = execucao real da automacao (envio
--     WhatsApp). anon podia invocar o executor de QUALQUER automacao/org (envio real cross-org).
--   • resume_paused_executions() / retry_stuck_executions() -> retomam/reexecutam execucoes pausadas/
--     travadas (disparam envios). Jobs pg_cron.
--   • invoke_wacl_refresh_tokens() / invoke_wacl_retry_failed_events() / invoke_wacl_templates_sync_
--     cron() -> net.http_post pros edges WhatsApp Cloud (refresh de token / retry / sync). Jobs pg_cron.
--
-- TODAS sao internas: 5 sao jobs pg_cron (rodam como postgres) e as 2 call_automation_executor* sao
-- chamadas por triggers/funcoes SECDEF (postgres). ZERO caller frontend/edge (grep vazio). REVOKE
-- anon+authenticated / GRANT service_role nao quebra: postgres (owner) retem EXECUTE; service_role
-- tambem. Consistente com #270/#280.
--
-- ACL-only (NAO executei as funcoes - disparariam envio real, REGRA DE OURO). Validado
-- has_function_privilege contra PROD.

REVOKE ALL ON FUNCTION public.call_automation_executor(uuid, uuid, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.call_automation_executor(uuid, uuid, jsonb, jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.call_automation_executor_simple(uuid, uuid, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.call_automation_executor_simple(uuid, uuid, jsonb, jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.resume_paused_executions() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resume_paused_executions() TO service_role;

REVOKE ALL ON FUNCTION public.retry_stuck_executions() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.retry_stuck_executions() TO service_role;

REVOKE ALL ON FUNCTION public.invoke_wacl_refresh_tokens() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invoke_wacl_refresh_tokens() TO service_role;

REVOKE ALL ON FUNCTION public.invoke_wacl_retry_failed_events() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invoke_wacl_retry_failed_events() TO service_role;

REVOKE ALL ON FUNCTION public.invoke_wacl_templates_sync_cron() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invoke_wacl_templates_sync_cron() TO service_role;

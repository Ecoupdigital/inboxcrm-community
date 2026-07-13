-- SECURITY (invariante cron: funcao de cron nunca deve ser anon-callable): tranca a service_role as
-- 2 ultimas funcoes invocadas por pg_cron que ainda tinham anon=X.
--
--   • reassign_stale_conversations() (cron reassign-stale-conversations) -> reatribui conversas
--     paradas. anon-callable = anonimo forca reassignment (disrupcao da fila de atendimento / DoS).
--   • unsnooze_due_conversations() (cron unsnooze-conversations) -> tira snooze de conversas vencidas.
--     anon-callable = anonimo des-soneca conversas prematuramente.
--
-- Ambas cron-only (rodam como postgres); zero caller frontend/edge. REVOKE anon+authenticated /
-- GRANT service_role (postgres owner retem). Fecha o invariante: nenhuma funcao de cron e anon-callable.
-- Validado has_function_privilege contra PROD.

REVOKE ALL ON FUNCTION public.reassign_stale_conversations() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reassign_stale_conversations() TO service_role;

REVOKE ALL ON FUNCTION public.unsnooze_due_conversations() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.unsnooze_due_conversations() TO service_role;

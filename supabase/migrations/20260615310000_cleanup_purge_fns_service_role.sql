-- SECURITY (sweep por-padrao: SECDEF destrutiva anon-exposed): tranca a service_role 6 funcoes de
-- cleanup/purge (DELETE) que estavam anon-callable.
--
-- Todas SECDEF, anon=X, fazem DELETE de dados antigos por retencao interna. anon-callable permitia
-- disparar purga prematura; pior, varias deletam LOG (purge_assignment_log_old, purge_ai_tools_
-- change_log_cron, cleanup_webhook_events) -> um atacante poderia forcar a limpeza pra cobrir rastros
-- (bounded a entradas "antigas", mas e superficie indevida). Manutencao nao deve ser anon-triggerable.
--
--   cleanup_old_interactions, cleanup_old_scheduled_messages, purge_assignment_log_old,
--   cleanup_expired_memberships, purge_ai_tools_change_log_cron, cleanup_webhook_events.
--
-- Todas internas: chamadas por jobs pg_cron (rodam como postgres); zero caller frontend/edge.
-- REVOKE anon+authenticated / GRANT service_role nao quebra (postgres owner retem). Validado
-- has_function_privilege contra PROD.

REVOKE ALL ON FUNCTION public.cleanup_old_interactions() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_old_interactions() TO service_role;

REVOKE ALL ON FUNCTION public.cleanup_old_scheduled_messages() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_old_scheduled_messages() TO service_role;

REVOKE ALL ON FUNCTION public.purge_assignment_log_old() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_assignment_log_old() TO service_role;

REVOKE ALL ON FUNCTION public.cleanup_expired_memberships() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_memberships() TO service_role;

REVOKE ALL ON FUNCTION public.purge_ai_tools_change_log_cron() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_ai_tools_change_log_cron() TO service_role;

REVOKE ALL ON FUNCTION public.cleanup_webhook_events() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_webhook_events() TO service_role;

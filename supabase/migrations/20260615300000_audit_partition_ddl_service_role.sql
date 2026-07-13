-- SECURITY (sweep por-padrao: DDL dinamico anon-exposed): tranca as 2 funcoes de manutencao de
-- particao do audit_log a service_role.
--
--   • drop_old_audit_partitions() -> EXECUTE format('DROP TABLE IF EXISTS public.%I', ...) das
--     particoes > 365 dias. anon-callable = anonimo dispara DDL DESTRUTIVO sobre o audit log (DROP
--     bypassa RLS). O %I e quotado e o alvo vem de iterar particoes reais (sem injecao), mas DDL de
--     manutencao nao deve ser disparavel por anon/authenticated.
--   • create_audit_partition(date) -> CREATE TABLE ... PARTITION OF. anon podia criar particoes de
--     meses arbitrarios.
--
-- Ambas sao chamadas SO pelo cron audit_log_daily_maintenance (roda como postgres); zero caller
-- frontend/edge. REVOKE anon+authenticated / GRANT service_role nao quebra (postgres owner retem).
-- Validado has_function_privilege contra PROD.

REVOKE ALL ON FUNCTION public.drop_old_audit_partitions() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.drop_old_audit_partitions() TO service_role;

REVOKE ALL ON FUNCTION public.create_audit_partition(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_audit_partition(date) TO service_role;

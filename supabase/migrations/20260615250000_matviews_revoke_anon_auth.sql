-- SECURITY (CRITICO, completude do #274): materialized views org-scoped vazavam cross-tenant.
--
-- O fix #274 (security_invoker) cobriu as 7 VIEWS, mas a varredura parou em relkind='v' e deixou de
-- fora as MATERIALIZED VIEWS (relkind='m'). security_invoker NAO se aplica a matview: o dado e
-- materializado e o SELECT do caller NAO reavalia a RLS das tabelas-base (e ALTER MATERIALIZED VIEW
-- SET security_invoker nem existe). A unica defesa pra matview org-scoped e REVOKE + acesso so via
-- wrapper SECURITY DEFINER.
--
-- PROVADO ao vivo (RED):
--   • v_attendance_metrics: anon (SEM login) lia 248 linhas / 8 orgs (volume de conversas, handoff
--     rate, pickup time, top_handover_reasons de todas as orgs).
--   • v_org_usage_crmecoup: qualquer authenticated lia 7 orgs (usage/billing: contatos, deals, msgs
--     in/out/AI, api_calls_24h, storage_bytes).
--
-- App consome SO via wrappers SECURITY DEFINER (get_attendance_metrics / get_org_usage /
-- get_admin_mrr_timeseries) com gate + WHERE org_id=p_org_id; frontend usa RPC (useAttendanceMetrics
-- / useOrgUsage / useAdminMrrTimeseries). Zero .from() direto das matviews. REVOKE nao quebra o app.

REVOKE SELECT ON public.v_attendance_metrics FROM anon, authenticated;
REVOKE SELECT ON public.v_org_usage_crmecoup FROM anon, authenticated;
-- ja restrita (so service_role/postgres); incluida por garantia/idempotencia.
REVOKE SELECT ON public.v_admin_reseller_mrr_monthly FROM anon, authenticated;

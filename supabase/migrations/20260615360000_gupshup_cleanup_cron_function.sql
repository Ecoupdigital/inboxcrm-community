-- FIX (CI verde + padrao + seguranca): converte o cron gupshup-events-cleanup de SQL inline pra
-- funcao delegada, espelhando cleanup_webhook_events().
--
-- O pen-test tests/rls/11-cron-audit.sql (roda DIARIO no CI via rls-audit.yml/run-matrix.sh) FALHAVA:
--   FAIL: CRON_gupshup-events-cleanup_no_org_filter: SQL inline com mutacao sem org_id
-- O job fazia `DELETE FROM gupshup_webhook_events_crmecoup ...` inline no comando do cron. A politica
-- do projeto (e do teste) e: cron muta via FUNCTION auditavel (SECURITY DEFINER), nao SQL inline ->
-- o teste audita a funcao separadamente (pass 3) e libera o cron. Os outros cleanups ja seguem isso
-- (cleanup-webhook-events -> SELECT cleanup_webhook_events()). Este nasceu inline -> matrix diario RED.
--
-- Fix: cria cleanup_gupshup_webhook_events() (mesma logica: DELETE de eventos processados > 30 dias),
-- SECDEF + search_path + service_role-only (consistente com a classe cleanup, #284), e reaponta o cron
-- pra ela. Comportamento identico; CI volta a verde.

CREATE OR REPLACE FUNCTION public.cleanup_gupshup_webhook_events()
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  DELETE FROM gupshup_webhook_events_crmecoup
   WHERE received_at < now() - interval '30 days'
     AND processed = true;
$function$;

REVOKE ALL ON FUNCTION public.cleanup_gupshup_webhook_events() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_gupshup_webhook_events() TO service_role;

-- Reaponta o cron (cron.schedule por nome faz upsert; mantem o schedule mensal).
SELECT cron.schedule('gupshup-events-cleanup', '0 3 1 * *', $$SELECT public.cleanup_gupshup_webhook_events()$$);

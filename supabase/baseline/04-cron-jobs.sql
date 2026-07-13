-- ============================================================================
-- 04-cron-jobs.sql — Fase 91 Plano 03 (Standalone Install)
-- ============================================================================
-- Gerado em: 2026-07-04
-- Fonte: docs/standalone/CRON_JOBS.md (inventário 3-fontes: migrations, prod
--        vivo via pooler read-only, leitura do código-fonte de cada function).
--
-- APLICAR DEPOIS de 00-prelude.sql, 01-schema.sql, 02-seeds-globais.sql e
-- 03-storage.sql. As functions chamadas aqui (resume_paused_executions,
-- retry_stuck_executions, cleanup_expired_memberships, etc.) já existem —
-- foram capturadas pelo pg_dump em 01-schema.sql. Este arquivo SÓ (re)registra
-- os cron.job; não recria nenhuma function.
--
-- Cobre os 31 jobs estáticos vivos no prod hoje que nascem de migration
-- ("migration" no diff de CRON_JOBS.md). Idempotente: cada job faz
-- unschedule-se-existir antes de schedule (safe pra rodar 2x).
--
-- NÃO incluídos aqui (ver docs/standalone/CRON_JOBS.md para o raciocínio):
--   - process-scheduled-automations: MORTO (função dropada em
--     20260425000000_dynamic_pg_cron_for_scheduled_automations.sql).
--   - automation_<uuid> (jobs dinâmicos por automação scheduled): nascem
--     sozinhos via trigger `automation_cron_lifecycle` quando o usuário
--     ativa uma automação — já cobertos por 01-schema.sql.
--   - sync-meta-ads-daily / sync-meta-creative-metrics-daily: "manual-no-prod",
--     fora do domínio do CRM (sem org_id, edge function ausente do repo).
--     Ver seção "Jobs manual-no-prod" em CRON_JOBS.md.
--
-- 5 jobs abaixo chamavam a edge function via net.http_post com a URL do
-- projeto de origem HARDCODED na migration original (ver docs/standalone/
-- CRON_JOBS.md para o project ref). Aqui a URL foi reescrita para ler em
-- runtime de `app_config_internal` (a MESMA
-- tabela que call_automation_executor_simple/dispatch_org_webhooks_http já
-- usam — ver 05-gucs.sql.template), em vez de introduzir uma convenção nova
-- de GUC que nada mais no código usa. Autenticação desses 5 continua via
-- Supabase Vault (`cron_secret`, header x-cron-secret) — já era portável,
-- nada a reescrever.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. chat-cleanup-daily — 0 3 * * * — limpa conversas/mensagens soft-deleted > 90d
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM cron.unschedule('chat-cleanup-daily');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'chat-cleanup-daily',
  '0 3 * * *',
  $cmd$
  SELECT net.http_post(
    url := (SELECT value FROM public.app_config_internal WHERE key = 'supabase_url') || '/functions/v1/chat-cleanup',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1)
    ),
    body := '{}'::jsonb
  );
  $cmd$
);

-- ----------------------------------------------------------------------------
-- 2. export-org-data-worker-tick — * * * * * — processa fila LGPD export (1/tick)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM cron.unschedule('export-org-data-worker-tick');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'export-org-data-worker-tick',
  '* * * * *',
  $cmd$
  SELECT net.http_post(
    url := (SELECT value FROM public.app_config_internal WHERE key = 'supabase_url') || '/functions/v1/export-org-data-worker',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1)
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
  $cmd$
);

-- ----------------------------------------------------------------------------
-- 3. campaigns-process-tick — * * * * * — worker de lotes de campanha (HTTP)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM cron.unschedule('campaigns-process-tick');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'campaigns-process-tick',
  '* * * * *',
  $cmd$
  SELECT net.http_post(
    url := (SELECT value FROM public.app_config_internal WHERE key = 'supabase_url') || '/functions/v1/campaigns-process',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1)
    ),
    body := '{"action":"process_batch"}'::jsonb,
    timeout_milliseconds := 120000
  );
  $cmd$
);

-- ----------------------------------------------------------------------------
-- 4. campaigns-scheduler-tick — * * * * * — dispara campanhas scheduled vencidas
--    (SQL puro: dispatch_due_scheduled_campaigns() já lê app_config_internal +
--    vault cron_secret internamente, nada a reescrever aqui)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM cron.unschedule('campaigns-scheduler-tick');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'campaigns-scheduler-tick',
  '* * * * *',
  'SELECT dispatch_due_scheduled_campaigns()'
);

-- ----------------------------------------------------------------------------
-- 5. boosts-process-tick — * * * * * — worker de boosts de campanha (HTTP)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM cron.unschedule('boosts-process-tick');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'boosts-process-tick',
  '* * * * *',
  $cmd$
    SELECT net.http_post(
      url := (SELECT value FROM public.app_config_internal WHERE key = 'supabase_url') || '/functions/v1/boosts-process',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1)
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 120000
    );
  $cmd$
);

-- ----------------------------------------------------------------------------
-- 6. retry-media-download — */5 * * * * — reenvia downloads de mídia falhados
--    (histórico: já foi quebrado em prod por GUC errado, ver 20260613150001)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM cron.unschedule('retry-media-download');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'retry-media-download',
  '*/5 * * * *',
  $cmd$
    SELECT net.http_post(
      url := (SELECT value FROM public.app_config_internal WHERE key = 'supabase_url') || '/functions/v1/retry-media-download',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1)
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 120000
    );
  $cmd$
);

-- ----------------------------------------------------------------------------
-- 7. wacl-templates-sync-cron — 0 */6 * * * — sincroniza templates WhatsApp Cloud
--    (SQL puro: invoke_wacl_templates_sync_cron() lê vault project_url+cron_secret)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM cron.unschedule('wacl-templates-sync-cron');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule('wacl-templates-sync-cron', '0 */6 * * *', $$SELECT invoke_wacl_templates_sync_cron()$$);

-- ----------------------------------------------------------------------------
-- 8. wacl-retry-failed-events — */5 * * * * — reprocessa eventos whatsapp_cloud com erro
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM cron.unschedule('wacl-retry-failed-events');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule('wacl-retry-failed-events', '*/5 * * * *', $$SELECT invoke_wacl_retry_failed_events()$$);

-- ----------------------------------------------------------------------------
-- 9. wacl-refresh-tokens — 0 3 * * * — renova User Access Tokens (< 7 dias)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM cron.unschedule('wacl-refresh-tokens');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule('wacl-refresh-tokens', '0 3 * * *', $$SELECT invoke_wacl_refresh_tokens()$$);

-- ----------------------------------------------------------------------------
-- 10. process-scheduled-messages — * * * * * — envia mensagens agendadas (flag OFF por padrão)
--     (SQL puro: trigger_scheduled_messages() lê GUC app.supabase_url/app.service_role_key
--     — ver 05-gucs.sql.template. Sem os GUCs, warns e não faz nada; inofensivo.)
-- ----------------------------------------------------------------------------
SELECT cron.unschedule('process-scheduled-messages') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname='process-scheduled-messages');
SELECT cron.schedule('process-scheduled-messages', '* * * * *', 'SELECT trigger_scheduled_messages()');

-- ----------------------------------------------------------------------------
-- 11. resume-paused-executions — * * * * * — retoma execuções pausadas (wait_time/wait_until_time)
--     (SQL puro: resume_paused_executions() chama call_automation_executor_simple
--     internamente -> depende de app_config_internal, ver 05-gucs.sql.template)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM cron.unschedule('resume-paused-executions');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'resume-paused-executions',
  '* * * * *',
  'SELECT resume_paused_executions()'
);

-- ----------------------------------------------------------------------------
-- 12. retry-stuck-executions — * * * * * — re-dispara execuções pending travadas (503)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM cron.unschedule('retry-stuck-executions');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule('retry-stuck-executions', '* * * * *', 'SELECT retry_stuck_executions()');

-- ----------------------------------------------------------------------------
-- 13. audit_log_daily_maintenance — 0 3 * * * — cria partição futura + dropa antigas (LGPD 365d)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM cron.unschedule('audit_log_daily_maintenance');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'audit_log_daily_maintenance',
  '0 3 * * *',
  $cron$
  SELECT public.create_audit_partition(
    (date_trunc('month', now()) + interval '2 months')::date
  );
  SELECT public.drop_old_audit_partitions();
  $cron$
);

-- ----------------------------------------------------------------------------
-- 14. rate_limit_counters_cleanup — 10 3 * * * — deleta buckets de rate-limit > 24h
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM cron.unschedule('rate_limit_counters_cleanup');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'rate_limit_counters_cleanup',
  '10 3 * * *',
  $cron$
  DELETE FROM public.rate_limit_counters_crmecoup
  WHERE bucket_start < (now() - interval '24 hours');
  $cron$
);

-- ----------------------------------------------------------------------------
-- 15. v_org_usage_refresh — 0 * * * * — refresh horário da materialized view de uso
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM cron.unschedule('v_org_usage_refresh');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'v_org_usage_refresh',
  '0 * * * *',
  $cron$REFRESH MATERIALIZED VIEW CONCURRENTLY public.v_org_usage_crmecoup;$cron$
);

-- ----------------------------------------------------------------------------
-- 16. storage_bytes_recalc_daily — 20 3 * * * — recalcula uso de storage por org
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM cron.unschedule('storage_bytes_recalc_daily');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'storage_bytes_recalc_daily',
  '20 3 * * *',
  $$SELECT public.recalculate_storage_bytes()$$
);

-- ----------------------------------------------------------------------------
-- 17-19. Reseller billing: recalc-reseller-subs-{primary,safety} + suspend-overdue-resellers
-- (SaaS-only / reseller hierarchy — inofensivo numa instância standalone sem
-- resellers cadastrados: os loops das functions simplesmente não encontram
-- linhas. Ver cabeçalho do arquivo / BRIEFING para a decisão de incluir mesmo
-- assim, em vez de excluir condicionalmente.)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM cron.unschedule('recalc-reseller-subs-primary');
  PERFORM cron.unschedule('recalc-reseller-subs-safety');
  PERFORM cron.unschedule('suspend-overdue-resellers');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'recalc-reseller-subs-primary',
  '0 4 * * *',
  $$SELECT public.recalculate_reseller_subscriptions(4)$$
);

SELECT cron.schedule(
  'recalc-reseller-subs-safety',
  '0 23 * * *',
  $$SELECT public.recalculate_reseller_subscriptions(1)$$
);

SELECT cron.schedule(
  'suspend-overdue-resellers',
  '0 5 * * *',
  $$SELECT public.suspend_overdue_resellers()$$
);

-- ----------------------------------------------------------------------------
-- 20. graceful-cancel-resellers — 30 5 * * * — cancela billing_status vencido sem pagamento
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM cron.unschedule('graceful-cancel-resellers');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'graceful-cancel-resellers',
  '30 5 * * *',
  $$SELECT public.process_graceful_cancellations()$$
);

-- ----------------------------------------------------------------------------
-- 21. cleanup-impersonation-log — 0 4 * * * — purga log de impersonation > 180d
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cleanup-impersonation-log') THEN
    PERFORM cron.unschedule('cleanup-impersonation-log');
  END IF;
  PERFORM cron.schedule(
    'cleanup-impersonation-log',
    '0 4 * * *',
    $sql$ SELECT public.cleanup_impersonation_log(); $sql$
  );
END $$;

-- ----------------------------------------------------------------------------
-- 22. cleanup-expired-memberships — */5 * * * * — remove memberships com expires_at vencido
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cleanup-expired-memberships') THEN
    PERFORM cron.unschedule('cleanup-expired-memberships');
  END IF;
  PERFORM cron.schedule(
    'cleanup-expired-memberships',
    '*/5 * * * *',
    $sql$ SELECT public.cleanup_expired_memberships(); $sql$
  );
END $$;

-- ----------------------------------------------------------------------------
-- 23. admin-audit-log-retention — 30 3 * * * — purga admin_audit_log > 365d
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM cron.unschedule('admin-audit-log-retention');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'admin-audit-log-retention',
  '30 3 * * *',
  $cron$ SELECT public.admin_audit_log_retention(); $cron$
);

-- ----------------------------------------------------------------------------
-- 24. v-admin-reseller-mrr-monthly-refresh — 30 4 * * * — refresh MRR de resellers
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM cron.unschedule('v-admin-reseller-mrr-monthly-refresh');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'v-admin-reseller-mrr-monthly-refresh',
  '30 4 * * *',
  $$ SELECT public.v_admin_reseller_mrr_monthly_refresh(); $$
);

-- ----------------------------------------------------------------------------
-- 25-26. reassign-stale-conversations (*/5) + purge-assignment-log (0 4 * * *)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM cron.unschedule('reassign-stale-conversations');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$
BEGIN
  PERFORM cron.unschedule('purge-assignment-log');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'reassign-stale-conversations',
  '*/5 * * * *',
  $$SELECT public.reassign_stale_conversations()$$
);

SELECT cron.schedule(
  'purge-assignment-log',
  '0 4 * * *',
  $$SELECT public.purge_assignment_log_old()$$
);

-- ----------------------------------------------------------------------------
-- 27. refresh-attendance-metrics — 0 * * * * — refresh horário de métricas de atendimento
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM cron.unschedule('refresh-attendance-metrics');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'refresh-attendance-metrics',
  '0 * * * *',
  $$REFRESH MATERIALIZED VIEW CONCURRENTLY v_attendance_metrics$$
);

-- ----------------------------------------------------------------------------
-- 28. unsnooze-conversations — */5 * * * * — reabre conversas com snooze vencido
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'unsnooze-conversations') THEN
    PERFORM cron.unschedule('unsnooze-conversations');
  END IF;
  PERFORM cron.schedule(
    'unsnooze-conversations',
    '*/5 * * * *',
    $cmd$ SELECT public.unsnooze_due_conversations(); $cmd$
  );
END $$;

-- ----------------------------------------------------------------------------
-- 29. purge-ai-tools-change-log — 0 3 1 * * — purga audit log de ai_tools > 90d (mensal)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM cron.unschedule('purge-ai-tools-change-log');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'purge-ai-tools-change-log',
  '0 3 1 * *',
  'SELECT purge_ai_tools_change_log_cron()'
);

-- ----------------------------------------------------------------------------
-- 30. gupshup-events-cleanup — 0 3 1 * * — purga eventos gupshup processados > 30d (mensal)
-- ----------------------------------------------------------------------------
SELECT cron.schedule('gupshup-events-cleanup', '0 3 1 * *', $$SELECT public.cleanup_gupshup_webhook_events()$$);

-- ----------------------------------------------------------------------------
-- 31. cleanup-webhook-events — 0 4 * * * — purga eventos uazapi processados > 30d
-- ----------------------------------------------------------------------------
SELECT cron.schedule(
  'cleanup-webhook-events',
  '0 4 * * *',
  $cmd$
    SELECT public.cleanup_webhook_events();
  $cmd$
);

-- ============================================================================
-- Fim. 31 jobs registrados. Conferir: SELECT count(*) FROM cron.job WHERE
-- jobname NOT LIKE 'automation_%'; deve retornar 31 numa instância recém-instalada
-- (mais os dinâmicos automation_<uuid> conforme automações scheduled forem ativadas).
-- ============================================================================

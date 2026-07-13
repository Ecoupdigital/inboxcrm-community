-- ============================================================================
-- verify-instance.sql — Fase 91 Plano 03 (Standalone Install)
-- ============================================================================
-- Roda em QUALQUER instância (recém-instalada ou o próprio prod) e imprime
-- uma linha PASS/FAIL por check. Só SELECTs — zero efeito colateral, nunca
-- imprime valor de secret/credencial (só presença/ausência).
--
-- Uso: psql "$DB_URL" -Atf scripts/standalone/verify-instance.sql
--
-- Checks 1, 3-8: devem dar PASS em qualquer instância com o baseline +
-- 04-cron-jobs.sql + 05-gucs.sql.template (seções A e B) aplicados.
-- Check 2 cobre só o que é CRÍTICO para automações funcionarem (Seção A
-- de 05-gucs.sql.template: app_config_internal; Seção B: vault cron_secret).
-- A Seção C do template (GUC legado app.supabase_url/service_role_key, só
-- usada pela feature opcional de mensagens agendadas) NÃO entra aqui —
-- checar isso à parte se a instância for usar scheduled_send/WhatsApp
-- Cloud, ver docs/standalone/CRON_JOBS.md.
-- ============================================================================

-- 1. Extensões (5): pg_cron, pg_net, pg_trgm, vector, pgcrypto
SELECT CASE WHEN count(*) = 5 THEN 'PASS' ELSE 'FAIL' END
       || ' extensoes (pg_cron, pg_net, pg_trgm, vector, pgcrypto) — encontradas: ' || count(*)::text
FROM pg_extension WHERE extname IN ('pg_cron','pg_net','pg_trgm','vector','pgcrypto');

-- 2a. app_config_internal.supabase_url preenchido (nunca imprime o valor)
SELECT CASE WHEN EXISTS (
  SELECT 1 FROM public.app_config_internal WHERE key = 'supabase_url' AND value IS NOT NULL AND value <> ''
) THEN 'PASS' ELSE 'FAIL' END || ' app_config_internal.supabase_url preenchido';

-- 2b. app_config_internal.service_role_key preenchido (nunca imprime o valor)
SELECT CASE WHEN EXISTS (
  SELECT 1 FROM public.app_config_internal WHERE key = 'service_role_key' AND value IS NOT NULL AND value <> ''
) THEN 'PASS' ELSE 'FAIL' END || ' app_config_internal.service_role_key preenchido';

-- 2c. Vault: secret cron_secret existe (nunca imprime o valor)
SELECT CASE WHEN EXISTS (
  SELECT 1 FROM vault.secrets WHERE name = 'cron_secret'
) THEN 'PASS' ELSE 'FAIL' END || ' vault secret cron_secret existe';

-- 3. Cron: >= 31 jobs estáticos (exclui os dinâmicos automation_<uuid>).
--    31 = total de jobs em supabase/baseline/04-cron-jobs.sql (fixado aqui;
--    se 04-cron-jobs.sql ganhar/perder jobs, atualizar este número junto).
SELECT CASE WHEN count(*) >= 31 THEN 'PASS' ELSE 'FAIL' END
       || ' cron jobs estaticos (encontrados: ' || count(*)::text || ', esperado >= 31)'
FROM cron.job WHERE jobname NOT LIKE 'automation\_%' ESCAPE '\';

-- 4. Publication supabase_realtime com >= 5 tabelas
SELECT CASE WHEN count(*) >= 5 THEN 'PASS' ELSE 'FAIL' END
       || ' publication supabase_realtime (tabelas: ' || count(*)::text || ')'
FROM pg_publication_tables WHERE pubname = 'supabase_realtime';

-- 5. Buckets esperados (ids reais confirmados em supabase/baseline/03-storage.sql)
SELECT CASE WHEN count(*) = 7 THEN 'PASS' ELSE 'FAIL' END
       || ' storage buckets esperados (encontrados: ' || count(*)::text || '/7)'
FROM storage.buckets
WHERE id IN ('avatars','company-logos','deal-attachments','exports','knowledge-base-files','kyc-docs','media-files');

-- 6. Funções-chave (mesmas 6 do replay-test.sh)
SELECT CASE WHEN count(DISTINCT p.proname) = 6 THEN 'PASS' ELSE 'FAIL' END
       || ' funcoes-chave (encontradas: ' || count(DISTINCT p.proname)::text || '/6)'
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname IN (
  'set_current_org_id','get_current_org_id','org_feature_enabled',
  'resolve_agent_tools','call_automation_executor_simple','setup_initial_crm_data'
);

-- 7a. Seeds: permissions_crmecoup tem dados
SELECT CASE WHEN count(*) > 0 THEN 'PASS' ELSE 'FAIL' END
       || ' permissions_crmecoup tem dados (' || count(*)::text || ')'
FROM public.permissions_crmecoup;

-- 7b. Seeds: ai_tools_crmecoup (sistema, org_id IS NULL) tem dados
SELECT CASE WHEN count(*) > 0 THEN 'PASS' ELSE 'FAIL' END
       || ' ai_tools_crmecoup sistema tem dados (' || count(*)::text || ')'
FROM public.ai_tools_crmecoup WHERE org_id IS NULL;

-- 8. RLS ligado em toda tabela *_crmecoup (sem exceções conhecidas hoje —
--    conferido contra o prod real: 0 tabelas _crmecoup com rowsecurity=false)
SELECT CASE WHEN count(*) = 0 THEN 'PASS' ELSE 'FAIL' END
       || ' tabelas _crmecoup sem RLS (esperado 0, encontrado: ' || count(*)::text
       || CASE WHEN count(*) > 0 THEN ' — ' || string_agg(tablename, ', ') ELSE '' END || ')'
FROM pg_tables WHERE schemaname = 'public' AND tablename LIKE '%\_crmecoup' ESCAPE '\' AND rowsecurity = false;

-- ============================================================================
-- 13-session-security-regression.sql
-- Regressao dos guards de seguranca fechados no loop a50/a51 (PRs #265-277).
-- ============================================================================
-- Garante que os fixes nao regridam silenciosamente (uma migration futura ou
-- mudanca de default do Supabase poderia re-expor). Tudo metadata/ACL/read-only
-- (has_*_privilege, pg_class, pg_proc) -> PROD-safe, sem mutacao, deterministico.
-- Emite `RAISE NOTICE 'FAIL: ...'` em qualquer regressao (run.sh greps \bFAIL:).
-- Defensivo: to_regclass/to_regprocedure -> NULL (nao erro) se objeto sumir.
--
-- Cobre:
--   1. 7 views com security_invoker=true (anti-bypass-RLS-por-owner, #274)
--   2. anon SEM SELECT em views + matviews org-scoped (#274/#275 - leak CRITICO)
--   3. anon SEM EXECUTE em funcoes SECDEF gated (dispatcher/worker/enum, #266-272)
--   4. particoes de audit_log com RLS on + anon SEM TRUNCATE (#273)
--   5. zero SECDEF de public sem search_path pinado (#276/#277)
-- ============================================================================

-- ---------------------------------------------------------------------------
-- CHECK 1: views security_invoker=true (#274)
-- ---------------------------------------------------------------------------
DO $$
DECLARE bad text[] := ARRAY[]::text[]; v text;
  views text[] := ARRAY['organization_stats_view','v_ai_conversations','v_attendant_workload',
                        'v_delayed_messages','v_manual_conversations','v_tasks_pending','v_unified_dispatch_queue'];
BEGIN
  FOREACH v IN ARRAY views LOOP
    IF to_regclass('public.'||v) IS NULL THEN
      bad := array_append(bad, v||':inexistente');
    ELSIF NOT EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname=v AND c.relkind='v'
        AND 'security_invoker=true' = ANY(coalesce(c.reloptions, ARRAY[]::text[]))
    ) THEN
      bad := array_append(bad, v||':sem_security_invoker');
    END IF;
  END LOOP;
  IF array_length(bad,1) > 0 THEN
    RAISE NOTICE 'FAIL: views sem security_invoker=true (re-vazariam cross-org): %', bad;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- CHECK 2: anon SEM SELECT em views + matviews org-scoped (#274/#275)
-- ---------------------------------------------------------------------------
DO $$
DECLARE bad text[] := ARRAY[]::text[]; v text;
  rels text[] := ARRAY['organization_stats_view','v_ai_conversations','v_attendant_workload',
                       'v_delayed_messages','v_manual_conversations','v_tasks_pending','v_unified_dispatch_queue',
                       'v_attendance_metrics','v_org_usage_crmecoup'];
BEGIN
  FOREACH v IN ARRAY rels LOOP
    IF to_regclass('public.'||v) IS NOT NULL
       AND has_table_privilege('anon', 'public.'||v, 'SELECT') THEN
      bad := array_append(bad, v);
    END IF;
  END LOOP;
  IF array_length(bad,1) > 0 THEN
    RAISE NOTICE 'FAIL: anon tem SELECT em views/matviews org-scoped (leak cross-tenant): %', bad;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- CHECK 3: anon SEM EXECUTE em funcoes SECDEF gated (#266-272)
-- ---------------------------------------------------------------------------
DO $$
DECLARE bad text[] := ARRAY[]::text[]; sig text;
  sigs text[] := ARRAY[
    'public.trigger_automation(text,uuid,jsonb,jsonb)',
    'public.trigger_automation_webhook(uuid,jsonb)',
    'public.reprocess_real_messages_automation(uuid,integer)',
    'public.test_new_message_trigger(uuid,uuid,uuid,text)',
    'public.get_messages_ready_to_send(integer)',
    'public.mark_message_as_sent(uuid,uuid)',
    'public.mark_message_as_failed(uuid,text)',
    'public.find_user_by_email(text)',
    'public.increment_custom_tool_execution(uuid,text)',
    'public.increment_automation_stats(uuid,boolean)',
    'public.execute_automation_immediately(uuid,uuid,jsonb,jsonb)',
    'public.call_automation_executor(uuid,uuid,jsonb,jsonb)',
    'public.call_automation_executor_simple(uuid,uuid,jsonb,jsonb)',
    'public.get_contact_facets(uuid)',
    'public.create_first_super_admin(text)'];
BEGIN
  FOREACH sig IN ARRAY sigs LOOP
    IF to_regprocedure(sig) IS NOT NULL
       AND has_function_privilege('anon', sig, 'EXECUTE') THEN
      bad := array_append(bad, sig);
    END IF;
  END LOOP;
  IF array_length(bad,1) > 0 THEN
    RAISE NOTICE 'FAIL: anon tem EXECUTE em funcoes SECDEF gated: %', bad;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- CHECK 4: particoes de audit_log com RLS on + anon SEM TRUNCATE (#273)
-- ---------------------------------------------------------------------------
DO $$
DECLARE bad text[] := ARRAY[]::text[]; r record;
BEGIN
  IF to_regclass('public.audit_log_crmecoup') IS NOT NULL THEN
    FOR r IN
      SELECT c.oid, c.relname
      FROM pg_inherits i JOIN pg_class c ON c.oid = i.inhrelid
      WHERE i.inhparent = 'public.audit_log_crmecoup'::regclass
    LOOP
      IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = r.oid) THEN
        bad := array_append(bad, r.relname||':rls_off');
      END IF;
      IF has_table_privilege('anon', r.oid, 'TRUNCATE') THEN
        bad := array_append(bad, r.relname||':anon_truncate');
      END IF;
    END LOOP;
  END IF;
  IF array_length(bad,1) > 0 THEN
    RAISE NOTICE 'FAIL: particoes audit_log expostas: %', bad;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- CHECK 5: zero SECDEF de public sem search_path pinado (#276/#277)
-- ---------------------------------------------------------------------------
DO $$
DECLARE n int; sample text[];
BEGIN
  SELECT count(*),
         (array_agg(p.proname))[1:5]
    INTO n, sample
  FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
  WHERE ns.nspname='public' AND p.prosecdef AND p.prokind='f'
    AND NOT EXISTS (SELECT 1 FROM unnest(coalesce(p.proconfig,'{}')) c WHERE c LIKE 'search_path=%');
  IF n > 0 THEN
    RAISE NOTICE 'FAIL: % funcoes SECDEF sem search_path (hijack): % ...', n, sample;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- CHECK 6: invariante por PADRAO -- nenhuma funcao SECDEF que dispara EXECUCAO/ENVIO
-- (corpo chama call_automation_executor* ou net.http_post) pode ter anon EXECUTE.
-- Pega misses futuros automaticamente (foi assim que #280/#281 surgiram). Allowlist
-- vazia: nenhuma dessas deve ser anon-callable.
-- ---------------------------------------------------------------------------
DO $$
DECLARE bad text[] := ARRAY[]::text[]; r record;
BEGIN
  FOR r IN
    SELECT p.oid, p.oid::regprocedure::text AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname='public' AND p.prosecdef AND p.prokind='f'
      AND pg_get_functiondef(p.oid) ~* '(call_automation_executor|net\.http_post)'
  LOOP
    IF has_function_privilege('anon', r.oid, 'EXECUTE') THEN
      bad := array_append(bad, r.sig);
    END IF;
  END LOOP;
  IF array_length(bad,1) > 0 THEN
    RAISE NOTICE 'FAIL: funcoes SECDEF de execucao/envio com anon EXECUTE (disparo cross-org): %', bad;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- CHECK 7: funcoes de MANUTENCAO (DDL de particao + cleanup/purge) lockadas a
-- service_role (#283/#284). Sao jobs pg_cron internos; anon-callable = anon dispara
-- DDL destrutivo / purga prematura de logs. Nenhuma pode ter anon EXECUTE.
-- ---------------------------------------------------------------------------
DO $$
DECLARE bad text[] := ARRAY[]::text[]; sig text;
  sigs text[] := ARRAY[
    'public.drop_old_audit_partitions()',
    'public.create_audit_partition(date)',
    'public.cleanup_old_interactions()',
    'public.cleanup_old_scheduled_messages()',
    'public.purge_assignment_log_old()',
    'public.cleanup_expired_memberships()',
    'public.purge_ai_tools_change_log_cron()',
    'public.cleanup_webhook_events()'];
BEGIN
  FOREACH sig IN ARRAY sigs LOOP
    IF to_regprocedure(sig) IS NOT NULL
       AND has_function_privilege('anon', sig, 'EXECUTE') THEN
      bad := array_append(bad, sig);
    END IF;
  END LOOP;
  IF array_length(bad,1) > 0 THEN
    RAISE NOTICE 'FAIL: funcoes de manutencao com anon EXECUTE (DDL destrutivo / purga): %', bad;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- CHECK 8: invariante GENERALIZADO -- nenhuma funcao public invocada por pg_cron
-- pode ter anon EXECUTE (cron = interno, roda como postgres). Auto-cobre crons
-- futuros (#286). Defensivo: pula se cron.job nao acessivel pelo role do teste.
-- ---------------------------------------------------------------------------
DO $$
DECLARE bad text[] := ARRAY[]::text[]; r record;
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    FOR r IN
      WITH cron_fns AS (
        SELECT DISTINCT (regexp_matches(command, '\m(?:public\.)?([a-z_][a-z0-9_]+)\s*\(', 'g'))[1] AS fn
        FROM cron.job
      )
      SELECT p.oid::regprocedure::text AS sig
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      JOIN cron_fns cf ON cf.fn = p.proname
      WHERE n.nspname='public' AND p.prokind='f'
        AND has_function_privilege('anon', p.oid, 'EXECUTE')
    LOOP
      bad := array_append(bad, r.sig);
    END LOOP;
    IF array_length(bad,1) > 0 THEN
      RAISE NOTICE 'FAIL: funcoes invocadas por pg_cron com anon EXECUTE: %', bad;
    END IF;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- CHECK 9: funcoes internas service_role-only que NAO podem ter anon NEM
-- authenticated EXECUTE (#291: IDOR write de quota/billing + resolucao de API key).
-- ---------------------------------------------------------------------------
DO $$
DECLARE bad text[] := ARRAY[]::text[]; sig text;
  sigs text[] := ARRAY[
    'public.check_org_quota(uuid,text,integer)',
    'public.resolve_api_key(text)'];
BEGIN
  FOREACH sig IN ARRAY sigs LOOP
    IF to_regprocedure(sig) IS NOT NULL
       AND (has_function_privilege('anon', sig, 'EXECUTE')
            OR has_function_privilege('authenticated', sig, 'EXECUTE')) THEN
      bad := array_append(bad, sig);
    END IF;
  END LOOP;
  IF array_length(bad,1) > 0 THEN
    RAISE NOTICE 'FAIL: fns service_role-only com anon/authenticated EXECUTE (IDOR quota/apikey): %', bad;
  END IF;
END $$;

\echo '13-session-security-regression: 9 checks executados (nenhum FAIL acima = PASS)'

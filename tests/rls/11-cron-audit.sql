-- ============================================================================
-- 11-cron-audit.sql — Fase 33 Plano 33-06
-- ============================================================================
-- Audita pg_cron jobs ativos pra detectar crons que operam globalmente sem
-- filtro org_id (gap P0 #2 do discovery RLS multi-persona).
--
-- Estrategia:
--   1. Lista jobs ativos em cron.job (informativo)
--   2. Heuristica em command: DELETE/UPDATE sem token "org_id" / "organization"
--      em SQL inline -> FAIL: CRON_<jobname>_no_org_filter
--   3. Audita 7 functions cron-related conhecidas (do discovery): se o body
--      tem DELETE/UPDATE sem qualquer referencia a org_id -> FAIL
--   4. Sanity check: count de memberships expirados pendentes (espera-se <100
--      apos cleanup-expired-memberships rodar a cada minuto)
--
-- IMPORTANTE: O teste e best-effort. Cron jobs que chamam Edge Functions via
-- net.http_post (chat-cleanup, retry-media-download, sync-meta-ads, etc.) sao
-- ignorados — escopo de org_id e enforcado dentro da Edge Function, nao no SQL
-- inline. So flagamos quando ha mutacao SQL direta sem filtro.
--
-- Roda em <30s. Cada FAIL = candidato a fix em fase futura.
-- ============================================================================
\set ON_ERROR_STOP off
\echo '==> 11-cron-audit: pg_cron + cron functions org_id filter audit'

-- ---------------------------------------------------------------------------
-- Pre-check: acesso a cron.job
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_can_read boolean := false;
BEGIN
  BEGIN
    PERFORM 1 FROM cron.job LIMIT 1;
    v_can_read := true;
  EXCEPTION WHEN insufficient_privilege OR undefined_table THEN
    v_can_read := false;
  END;
  IF NOT v_can_read THEN
    RAISE NOTICE 'SKIP: sem acesso a cron.job (esperado fora de service_role / superuser)';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 1. Listar jobs ativos (informativo)
-- ---------------------------------------------------------------------------
\echo ''
\echo '--- Active cron jobs (informativo) ---'
SELECT
  jobname,
  schedule,
  -- truncar command pra output legivel
  CASE
    WHEN length(command) > 80 THEN substring(command, 1, 77) || '...'
    ELSE command
  END AS command_preview
FROM cron.job
WHERE active = true
ORDER BY jobname;

-- ---------------------------------------------------------------------------
-- 2. Heuristica: jobs com mutacao SQL inline sem token org_id
-- ---------------------------------------------------------------------------
\echo ''
\echo '--- Audit jobs (DELETE/UPDATE inline sem org_id) ---'
DO $$
DECLARE
  j RECORD;
  has_mutation boolean;
  has_org_token boolean;
  is_http_post boolean;
  is_refresh_mv boolean;
  is_function_call boolean;
  v_findings int := 0;
BEGIN
  FOR j IN
    SELECT jobname, command FROM cron.job WHERE active = true
  LOOP
    -- Skip: jobs que so invocam Edge Function via net.http_post
    --       (org_id enforcado dentro da edge function, fora de escopo do audit)
    is_http_post := j.command ~* 'net\.http_post';
    IF is_http_post THEN
      RAISE NOTICE 'INFO: % invoca Edge Function via net.http_post (audit skip)', j.jobname;
      CONTINUE;
    END IF;

    -- Skip: REFRESH MATERIALIZED VIEW (view ja filtra internamente)
    is_refresh_mv := j.command ~* 'REFRESH\s+MATERIALIZED\s+VIEW';
    IF is_refresh_mv THEN
      RAISE NOTICE 'INFO: % e REFRESH MV (audit skip — view scope)', j.jobname;
      CONTINUE;
    END IF;

    -- Skip: jobs que apenas chamam SELECT public.foo() — audit ocorre na funcao
    is_function_call := j.command ~* '^\s*SELECT\s+(public\.)?[a-z_]+\(\s*[0-9]*\s*\)\s*;?\s*$';
    IF is_function_call THEN
      RAISE NOTICE 'INFO: % delega pra function (audit em pass 3): %', j.jobname, regexp_replace(j.command, '\s+', ' ', 'g');
      CONTINUE;
    END IF;

    -- Caso restante: SQL inline. Checar se tem mutacao + sem org_id
    has_mutation := j.command ~* '(DELETE\s+FROM|UPDATE\s+[a-z_]+\s+SET|INSERT\s+INTO)';
    has_org_token := j.command ~* '(org_id|organization_id)';

    IF has_mutation AND NOT has_org_token THEN
      -- Excecao: rate_limit_counters_crmecoup nao tem coluna org_id (global infra)
      IF j.command ~* 'rate_limit_counters' THEN
        RAISE NOTICE 'INFO: % opera em rate_limit_counters (tabela sem org_id, OK)', j.jobname;
      ELSE
        RAISE NOTICE 'FAIL: CRON_%_no_org_filter: SQL inline com mutacao sem org_id. command="%"',
          j.jobname,
          regexp_replace(j.command, '\s+', ' ', 'g');
        v_findings := v_findings + 1;
      END IF;
    ELSIF has_mutation AND has_org_token THEN
      RAISE NOTICE 'PASS: % tem mutacao com referencia a org_id', j.jobname;
    END IF;
  END LOOP;

  RAISE NOTICE '--- jobs scan: % finding(s) ---', v_findings;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Auditar functions cron-related do discovery
-- ---------------------------------------------------------------------------
\echo ''
\echo '--- Audit functions cron (body sem org_id em DML) ---'
DO $$
DECLARE
  f RECORD;
  fn_body text;
  has_dml boolean;
  has_org_token boolean;
  has_param_org boolean;
  v_findings int := 0;
  v_audited int := 0;
  v_target_names text[] := ARRAY[
    'purge_assignment_log_old',
    'retry_stuck_executions',
    'reassign_stale_conversations',
    'cleanup_expired_memberships',
    'process_scheduled_automations',
    'process_automation_queue_immediately',
    'manage_automation_cron_lifecycle'
  ];
  n text;
BEGIN
  FOREACH n IN ARRAY v_target_names LOOP
    SELECT proname, pg_get_functiondef(oid) AS def
    INTO f
    FROM pg_proc
    WHERE proname = n
      AND pronamespace = (SELECT oid FROM pg_namespace WHERE nspname = 'public')
    LIMIT 1;

    IF f IS NULL OR f.proname IS NULL THEN
      RAISE NOTICE 'INFO: function % nao encontrada (provavelmente removida/renomeada)', n;
      CONTINUE;
    END IF;

    fn_body := f.def;
    v_audited := v_audited + 1;

    -- DML real: DELETE FROM / UPDATE x SET / INSERT INTO
    has_dml := fn_body ~* '(DELETE\s+FROM\s+[a-z_]|UPDATE\s+[a-z_]+\s+SET|INSERT\s+INTO\s+[a-z_])';

    -- Tem referencia a org_id em qualquer ponto (WHERE, JOIN, param, var)
    has_org_token := fn_body ~* '(org_id|organization_id)';

    -- Tem parametro de org_id (assinatura recebe org como input)
    has_param_org := fn_body ~* '\(\s*[^)]*(p_org_id|org_id|organization_id)[^)]*\)';

    IF has_dml AND NOT has_org_token THEN
      RAISE NOTICE 'FAIL: CRON_FN_%_no_org_filter: function tem DML sem qualquer referencia a org_id', f.proname;
      v_findings := v_findings + 1;
    ELSIF has_dml AND has_org_token AND NOT has_param_org THEN
      RAISE NOTICE 'PASS: % tem DML com filtro org_id (scope interno)', f.proname;
    ELSIF has_dml AND has_param_org THEN
      RAISE NOTICE 'PASS: % recebe org_id como parametro (caller deve validar)', f.proname;
    ELSE
      RAISE NOTICE 'INFO: % sem DML direto (apenas dispatch/control flow)', f.proname;
    END IF;
  END LOOP;

  RAISE NOTICE '--- functions audited: %, finding(s): % ---', v_audited, v_findings;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Sanity check: memberships expirados pendentes
-- ---------------------------------------------------------------------------
\echo ''
\echo '--- Sanity check: memberships expirados pendentes ---'
DO $$
DECLARE
  v_expired_count bigint;
  v_threshold int := 100;
  v_has_expires_at boolean;
BEGIN
  -- Validar coluna existe (defensive)
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'memberships_crmecoup'
      AND column_name = 'expires_at'
  ) INTO v_has_expires_at;

  IF NOT v_has_expires_at THEN
    RAISE NOTICE 'SKIP: memberships_crmecoup.expires_at nao existe (Fase 21 ainda nao aplicada?)';
    RETURN;
  END IF;

  -- expires_at e bigint (epoch ms) em Fase 21. Comparar com epoch atual em ms.
  SELECT count(*) INTO v_expired_count
  FROM memberships_crmecoup
  WHERE expires_at IS NOT NULL
    AND expires_at < (EXTRACT(EPOCH FROM now()) * 1000)::bigint;

  IF v_expired_count > v_threshold THEN
    RAISE NOTICE 'FAIL: CRON_cleanup_expired_memberships_backlog: % memberships expirados pendentes (threshold=%) — cron pode estar travado',
      v_expired_count, v_threshold;
  ELSIF v_expired_count > 0 THEN
    RAISE NOTICE 'INFO: % memberships expirados pendentes (abaixo do threshold de %)', v_expired_count, v_threshold;
  ELSE
    RAISE NOTICE 'PASS: nenhum membership expirado pendente';
  END IF;
END $$;

\echo ''
\echo '==> 11-cron-audit: done'

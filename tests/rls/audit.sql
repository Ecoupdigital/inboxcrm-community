-- ============================================================================
-- tests/rls/audit.sql — Descoberta estruturada do estado de RLS
-- ============================================================================
-- Proposito: inventariar problemas de RLS em todas as tabelas `%_crmecoup`
-- e `%_ecoup`. NAO e teste (nao falha com FAIL). Emite NOTICE com prefixo
-- de severidade (CRITICAL, HIGH, MEDIUM, INFO) que a task 2 parseia pra
-- gerar RLS-AUDIT.md.
--
-- Como rodar:
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -At -f tests/rls/audit.sql
--   (tudo sai em stderr NOTICE; redirecionar 2>&1 para capturar)
--
-- Classes de finding:
--   CRITICAL: RLS desabilitada em tabela `_crmecoup/_ecoup`
--   HIGH:     Policy com `USING (true)` ou `WITH CHECK (true)` (bypass total)
--   HIGH:     Policy com padrao `... OR is_super_admin()` (risco se fn com bug)
--   HIGH:     RLS habilitada mas SEM nenhuma policy (default deny, mas suspeito)
--   MEDIUM:   RLS + policies mas NENHUMA referencia `org_id`/`current_org_matches`/`app.current_org_id`
--   INFO:     Sumario final
--
-- Data: 2026-04-17
-- Ref: WL-21-01 / RESEARCH.md 1.2 + 3.3
-- ============================================================================

DO $$
DECLARE
  r record;
  v_total int := 0;
  v_crit int := 0;
  v_high int := 0;
  v_med int := 0;
  v_exceptions text[] := ARRAY[
    'plans_ecoup',
    'super_admins_ecoup',
    'super_admins_crmecoup',
    'user_roles_ecoup',
    'permissions_crmecoup',
    'role_permissions_crmecoup',
    'audit_log_crmecoup',
    'rate_limit_counters_crmecoup',
    'export_jobs_crmecoup'
  ];
BEGIN

  -- Count total tables in scope
  SELECT count(*) INTO v_total
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind = 'r'
    AND (c.relname LIKE '%\_crmecoup' ESCAPE '\' OR c.relname LIKE '%\_ecoup' ESCAPE '\');

  RAISE NOTICE 'INFO: audit_start tables_in_scope=%', v_total;

  -- ========================================================================
  -- 1. CRITICAL — RLS DESABILITADA
  -- ========================================================================
  FOR r IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
      AND (c.relname LIKE '%\_crmecoup' ESCAPE '\' OR c.relname LIKE '%\_ecoup' ESCAPE '\')
      AND c.relrowsecurity = false
    ORDER BY c.relname
  LOOP
    RAISE NOTICE 'CRITICAL: RLS_DISABLED: table=%', r.relname;
    v_crit := v_crit + 1;
  END LOOP;

  -- ========================================================================
  -- 2. HIGH — POLICY COM BYPASS TOTAL `USING (true)` ou `WITH CHECK (true)`
  -- ========================================================================
  FOR r IN
    SELECT tablename, policyname, cmd, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'public'
      AND (tablename LIKE '%\_crmecoup' ESCAPE '\' OR tablename LIKE '%\_ecoup' ESCAPE '\')
      AND (qual = 'true' OR with_check = 'true')
    ORDER BY tablename, policyname
  LOOP
    RAISE NOTICE 'HIGH: BYPASS_POLICY: table=% policy=% cmd=% qual=% check=%',
      r.tablename, r.policyname, r.cmd, COALESCE(r.qual,'<null>'), COALESCE(r.with_check,'<null>');
    v_high := v_high + 1;
  END LOOP;

  -- ========================================================================
  -- 3. HIGH — POLICY COM PADRAO PERIGOSO `org_id = X OR is_super_admin()`
  --    Motivo: se a funcao is_super_admin tiver bug (retornar true por acidente),
  --    vaza tudo. Padrao seguro e checar super_admin SEPARADAMENTE com policy
  --    dedicada, nao via OR.
  -- ========================================================================
  FOR r IN
    SELECT tablename, policyname, cmd, qual
    FROM pg_policies
    WHERE schemaname = 'public'
      AND (tablename LIKE '%\_crmecoup' ESCAPE '\' OR tablename LIKE '%\_ecoup' ESCAPE '\')
      AND qual ~* '\sOR\s+(is_super_admin|public\.is_super_admin)'
    ORDER BY tablename, policyname
  LOOP
    RAISE NOTICE 'HIGH: UNSAFE_OR_SUPER_ADMIN: table=% policy=% cmd=% qual=%',
      r.tablename, r.policyname, r.cmd, r.qual;
    v_high := v_high + 1;
  END LOOP;

  -- ========================================================================
  -- 4. HIGH — RLS HABILITADA MAS NENHUMA POLICY
  -- ========================================================================
  FOR r IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
      AND (c.relname LIKE '%\_crmecoup' ESCAPE '\' OR c.relname LIKE '%\_ecoup' ESCAPE '\')
      AND c.relrowsecurity = true
      AND NOT EXISTS (
        SELECT 1 FROM pg_policies p
        WHERE p.schemaname = 'public' AND p.tablename = c.relname
      )
    ORDER BY c.relname
  LOOP
    RAISE NOTICE 'HIGH: RLS_NO_POLICY: table=%', r.relname;
    v_high := v_high + 1;
  END LOOP;

  -- ========================================================================
  -- 5. MEDIUM — RLS + POLICIES, MAS NENHUMA POLICY REFERENCIA org_id
  -- ========================================================================
  FOR r IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
      AND (c.relname LIKE '%\_crmecoup' ESCAPE '\' OR c.relname LIKE '%\_ecoup' ESCAPE '\')
      AND c.relrowsecurity = true
      AND c.relname <> ALL (v_exceptions)
      AND EXISTS (
        SELECT 1 FROM pg_policies p
        WHERE p.schemaname = 'public' AND p.tablename = c.relname
      )
      AND NOT EXISTS (
        SELECT 1 FROM pg_policies p2
        WHERE p2.schemaname = 'public' AND p2.tablename = c.relname
          AND (
            p2.qual ILIKE '%org_id%'
            OR p2.qual ILIKE '%current_org_matches%'
            OR p2.qual ILIKE '%app.current_org_id%'
            OR p2.qual ILIKE '%get_current_org_id%'
            OR p2.with_check ILIKE '%org_id%'
            OR p2.with_check ILIKE '%current_org_matches%'
            OR p2.with_check ILIKE '%get_current_org_id%'
          )
      )
    ORDER BY c.relname
  LOOP
    RAISE NOTICE 'MEDIUM: POLICY_NO_ORG_REF: table=%', r.relname;
    v_med := v_med + 1;
  END LOOP;

  -- ========================================================================
  -- 6. INFO — Sumario final
  -- ========================================================================
  RAISE NOTICE 'INFO: audit_end audited=% critical=% high=% medium=%',
    v_total, v_crit, v_high, v_med;

END $$;

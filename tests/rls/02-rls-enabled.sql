-- ============================================================================
-- 02-rls-enabled.sql — valida que RLS está habilitado em toda tabela _crmecoup
-- ============================================================================

DO $$
DECLARE
  r record;
  bad text[] := ARRAY[]::text[];
BEGIN
  FOR r IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
      AND (c.relname LIKE '%_crmecoup' OR c.relname LIKE '%_ecoup')
      AND c.relrowsecurity = false
  LOOP
    bad := array_append(bad, r.relname);
  END LOOP;

  IF array_length(bad, 1) > 0 THEN
    RAISE NOTICE 'FAIL: tabelas sem RLS: %', bad;
  END IF;
END $$;

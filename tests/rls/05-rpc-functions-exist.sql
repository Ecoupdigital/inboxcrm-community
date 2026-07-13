-- ============================================================================
-- 05-rpc-functions-exist.sql — valida presença de funções RPC críticas
-- ============================================================================

DO $$
DECLARE
  fn text;
  missing text[] := ARRAY[]::text[];
  expected text[] := ARRAY[
    'set_current_org_id',
    'get_current_org_id',
    'resolve_agent_tools'
  ];
BEGIN
  FOREACH fn IN ARRAY expected LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname = fn
    ) THEN
      missing := array_append(missing, fn);
    END IF;
  END LOOP;
  IF array_length(missing, 1) > 0 THEN
    RAISE NOTICE 'FAIL: RPCs faltando: %', missing;
  END IF;
END $$;

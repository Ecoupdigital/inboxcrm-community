-- SECURITY (completa #276): pina search_path nas 21 funcoes SECDEF de public restantes (as que
-- referenciam schema non-public). #276 cobriu as 38 pure-public; estas referenciam auth/net/cron/
-- vault — mas SEMPRE de forma QUALIFICADA (auth.uid(), net.http_post(), cron.schedule(),
-- vault.decrypted_secrets), que resolve independente do search_path.
--
-- Fix metadata-only: para cada uma, monta o path minimo = public, extensions, <schemas non-public
-- que ela referencia>, pg_temp. Assim:
--   • public PRIMEIRO -> nenhum objeto de outro schema (nem pg_temp de atacante) sombreia public.
--   • extensions -> funcoes de extensao nao-qualificadas (gen_random_uuid, etc).
--   • os schemas especificos (auth/net/cron/vault) -> cobrem ate o caso raro de ref non-public
--     NAO-qualificada. Todos sao NAO-gravaveis por anon/authenticated (sem vetor de shadow).
--   • pg_temp por ULTIMO -> permite temp tables sem sombrear public.
-- Behavior-preserving (inclui todos os schemas que cada funcao ja toca). DO block idempotente.

DO $$
DECLARE r record; v_def text; v_schemas text; v_path text; v_count int := 0;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig, p.oid AS poid
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef AND p.prokind = 'f'
      AND NOT EXISTS (SELECT 1 FROM unnest(coalesce(p.proconfig,'{}')) c WHERE c LIKE 'search_path=%')
  LOOP
    v_def := pg_get_functiondef(r.poid);
    SELECT string_agg(DISTINCT m[1], ', ') INTO v_schemas
    FROM regexp_matches(v_def, '\m(auth|net|cron|vault|storage|graphql|realtime|pgsodium)\.', 'g') AS m;
    v_path := 'public, extensions' || coalesce(', ' || v_schemas, '') || ', pg_temp';
    EXECUTE format('ALTER FUNCTION %s SET search_path = %s', r.sig, v_path);
    v_count := v_count + 1;
  END LOOP;
  RAISE NOTICE 'search_path pinado em % funcoes SECDEF restantes', v_count;
END $$;

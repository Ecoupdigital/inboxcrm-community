-- SECURITY (hardening): fixa search_path nas funcoes SECURITY DEFINER de public que so referenciam
-- objetos do schema public e ainda nao tinham search_path pinado.
--
-- SECDEF sem search_path pinado roda com o search_path do CALLER -> vetor de hijack: um objeto
-- malicioso num schema mais cedo no path (ex: pg_temp) pode sombrear uma referencia nao-qualificada
-- e ser executado com o privilegio do owner (postgres). E o achado "function_search_path_mutable"
-- do linter do Supabase.
--
-- Fix de risco minimo: ALTER FUNCTION ... SET search_path = public, extensions, pg_temp. NAO mexe no
-- corpo (so metadata). Valor escolhido:
--   • public + extensions = exatamente o ambiente que essas funcoes ja tem em runtime via PostgREST
--     (db_extra_search_path) -> behavior-preserving, inclusive p/ funcoes de extensao nao-qualificadas
--     (gen_random_uuid, etc).
--   • pg_temp por ultimo -> objetos temporarios de um atacante NAO sombreiam public (public resolve
--     primeiro); fecha o vetor de hijack. public/extensions nao sao graváveis por anon/authenticated.
--
-- Escopo: SO as funcoes prosecdef de public, prokind='f', SEM search_path, cujo corpo NAO referencia
-- schema non-public (extensions/auth/vault/net/cron/storage/etc) — essas 16 ficam p/ revisao dedicada
-- (refs qualificadas sao seguras, mas evito o caso raro de ref nao-qualificada a auth/vault). DO block
-- idempotente: re-seleciona em cada aplicacao; nao toca quem ja tem search_path.

DO $$
DECLARE r record; v_count int := 0;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef AND p.prokind = 'f'
      AND NOT EXISTS (SELECT 1 FROM unnest(coalesce(p.proconfig,'{}')) c WHERE c LIKE 'search_path=%')
      AND pg_get_functiondef(p.oid) !~* '(extensions\.|auth\.|vault\.|graphql\.|pgsodium\.|net\.|cron\.|storage\.|realtime\.)'
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = public, extensions, pg_temp', r.sig);
    v_count := v_count + 1;
  END LOOP;
  RAISE NOTICE 'search_path pinado em % funcoes SECDEF pure-public', v_count;
END $$;

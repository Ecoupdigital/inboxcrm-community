-- Migration: remover user_is_reseller_parent_of das policies WRITE (Fase 55-03)
-- Fecha #22: helper concedia escrita silenciosa do reseller nas filhas. Apos esta
-- migration a escrita na filha exige o membership temp da impersonacao (55-02, role 'admin').
-- SELECT com o helper FICAM (reseller continua vendo as filhas). super_admin intacto.
-- Date: 2026-06-01 (slot 20260607000000 = proximo apos 20260606000000 do 55-02).
--
-- Estrategia: para cada policy UPDATE/DELETE/INSERT cujo predicado contem o helper,
-- remover o clause "OR user_is_reseller_parent_of(org_id)" de USING e WITH CHECK e
-- re-aplicar com ALTER POLICY. Cobre as 57 (54 fase34X + 2 deals + 1 activities_insert).

BEGIN;

DO $$
DECLARE
  r RECORD;
  v_using text;
  v_check text;
  v_sql text;
  v_helper CONSTANT text := 'user_is_reseller_parent_of';
BEGIN
  FOR r IN
    SELECT pol.oid, pol.polname, pol.polcmd, c.relname,
           pg_get_expr(pol.polqual, pol.polrelid)      AS qual,
           pg_get_expr(pol.polwithcheck, pol.polrelid) AS withcheck
    FROM pg_policy pol
    JOIN pg_class c ON c.oid = pol.polrelid
    WHERE pol.polcmd IN ('w','d','a')   -- UPDATE/DELETE/INSERT
      AND (COALESCE(pg_get_expr(pol.polqual,pol.polrelid),'') || ' ' ||
           COALESCE(pg_get_expr(pol.polwithcheck,pol.polrelid),'')) LIKE '%'||v_helper||'%'
  LOOP
    v_using := r.qual;
    v_check := r.withcheck;
    IF v_using IS NOT NULL THEN
      v_using := regexp_replace(v_using, '\s+OR\s+'||v_helper||'\(org_id\)', '', 'gi');
      v_using := regexp_replace(v_using, v_helper||'\(org_id\)\s+OR\s+', '', 'gi');
    END IF;
    IF v_check IS NOT NULL THEN
      v_check := regexp_replace(v_check, '\s+OR\s+'||v_helper||'\(org_id\)', '', 'gi');
      v_check := regexp_replace(v_check, v_helper||'\(org_id\)\s+OR\s+', '', 'gi');
    END IF;

    -- guarda: o clause TEM que ter sumido (se ainda contem o helper, abortar)
    IF (COALESCE(v_using,'')||' '||COALESCE(v_check,'')) LIKE '%'||v_helper||'%' THEN
      RAISE EXCEPTION '55-03: nao consegui remover o helper de %.% (predicado inesperado)', r.relname, r.polname;
    END IF;

    v_sql := format('ALTER POLICY %I ON public.%I', r.polname, r.relname);
    IF v_using IS NOT NULL THEN v_sql := v_sql || format(' USING (%s)', v_using); END IF;
    IF v_check IS NOT NULL THEN v_sql := v_sql || format(' WITH CHECK (%s)', v_check); END IF;
    EXECUTE v_sql;
    RAISE NOTICE '55-03: helper removido de %.% (%)', r.relname, r.polname, r.polcmd;
  END LOOP;
END $$;

-- Post-check fail-fast: 0 policies WRITE com o helper restantes; SELECT com helper preservadas
DO $$
DECLARE v_w int; v_s int;
BEGIN
  SELECT count(*) INTO v_w FROM pg_policy pol
  WHERE pol.polcmd IN ('w','d','a')
    AND (COALESCE(pg_get_expr(pol.polqual,pol.polrelid),'')||' '||COALESCE(pg_get_expr(pol.polwithcheck,pol.polrelid),''))
        LIKE '%user_is_reseller_parent_of%';
  IF v_w <> 0 THEN RAISE EXCEPTION '55-03: ainda existem % WRITE com o helper', v_w; END IF;

  SELECT count(*) INTO v_s FROM pg_policy pol
  WHERE pol.polcmd = 'r'
    AND COALESCE(pg_get_expr(pol.polqual,pol.polrelid),'') LIKE '%user_is_reseller_parent_of%';
  IF v_s = 0 THEN RAISE EXCEPTION '55-03: SELECT com o helper sumiram (NAO deveriam ser tocadas)'; END IF;
  RAISE NOTICE '55-03: OK (0 WRITE com helper; % SELECT com helper preservadas)', v_s;
END $$;

COMMIT;

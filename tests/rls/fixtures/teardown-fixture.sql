-- ============================================================================
-- tests/rls/fixtures/teardown-fixture.sql
-- Remove fixtures do pen test cross-org.
--
-- 1. Apaga toda organizacao cujo nome comeca com `pentest_org_a_` ou
--    `pentest_org_b_`. Todas as tabelas filho (memberships, contacts, deals,
--    etc.) tem FK `ON DELETE CASCADE`, entao isso limpa a arvore inteira.
-- 2. Apaga usuarios em auth.users cujo email combina com `pentest_%@e2e.test`.
--
-- Idempotente: seguro rodar multiplas vezes. Nao depende de temp tables,
-- nem da sessao que criou as fixtures -- acha pelo prefixo do nome/email.
-- Captura fixtures orfas de runs anteriores abortados.
--
-- Ref: WL-21-07, RESEARCH 2.4
-- ============================================================================

DO $$
DECLARE
  r            record;
  v_org_count  int := 0;
  v_user_count int := 0;
BEGIN
  -- Apaga orgs (+ cascade pra todas as tabelas filho).
  -- Ordem: primeiro clients (filhos), depois reseller (pai), depois cenario 1.
  -- Cascade ON DELETE SET NULL em parent_org_id evita erro de FK ao apagar
  -- reseller antes dos filhos; mas explicitamente a ordem mantem integridade.
  -- Captura:
  --   - pentest_org_a_%, pentest_org_b_% (cenario 03-cross-org)
  --   - pentest_h_client_a_%, pentest_h_client_b_%, pentest_h_reseller_% (22-01)
  FOR r IN
    SELECT id
    FROM public.organizations_crmecoup
    WHERE name LIKE 'pentest\_org\_a\_%' ESCAPE '\'
       OR name LIKE 'pentest\_org\_b\_%' ESCAPE '\'
       OR name LIKE 'pentest\_h\_client\_%' ESCAPE '\'
       OR name LIKE 'pentest\_h\_reseller\_%' ESCAPE '\'
  LOOP
    DELETE FROM public.organizations_crmecoup WHERE id = r.id;
    v_org_count := v_org_count + 1;
  END LOOP;

  -- Apaga usuarios sinteticos de auth.users (depois das orgs — as memberships
  -- ja foram removidas pela cascade acima).
  DELETE FROM auth.users
  WHERE email LIKE 'pentest\_%@e2e.test' ESCAPE '\';
  GET DIAGNOSTICS v_user_count = ROW_COUNT;

  RAISE NOTICE 'FIXTURE_TEARDOWN: deleted_orgs=% deleted_users=%',
               v_org_count, v_user_count;
END $$;

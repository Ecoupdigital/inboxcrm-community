-- ============================================================================
-- tests/rls/04-hierarchy-pen-test.sql -- Hierarquia reseller->children RLS
-- ============================================================================
-- Testa:
--   1. Reseller autenticado ve contatos da filha (reseller_sees_children OK)
--   2. Reseller NAO ve contatos de client_b (nao e filha dele, isolamento OK)
--   3. Reseller tentando INSERT em contatos de filha deve falhar
--      (policies aditivas sao FOR SELECT apenas)
--   4. Cliente final (end_customer) NAO ve reseller nem outras orgs
--   5. Trigger enforce_org_hierarchy_depth bloqueia criacao de 3o nivel
--   6. Trigger bloqueia parent_org_id = self
--
-- Padroes herdados do 03-cross-org-pen-test.sql: ON_ERROR_STOP off,
-- auth.uid() via request.jwt.claim.sub, app.current_org_id + SET LOCAL ROLE
-- authenticated, EXCEPTION handling no DO block, teardown garantido.
--
-- Ref: WL-22-01 + WL-22-02, RESEARCH 3.1 + 3.2
-- ============================================================================

\set ON_ERROR_STOP off

-- ============================================================================
-- STEP 0: Setup fixtures (inclui hierarquia -- pentest_h_*)
-- ============================================================================
\i fixtures/setup-fixture.sql

-- ============================================================================
-- STEP 1: Pen test checks. Todo o bloco tem EXCEPTION pra garantir que
--         qualquer erro inesperado nao mate o teardown final.
-- ============================================================================
DO $$
DECLARE
  v_h_reseller  uuid;
  v_h_client_a  uuid;
  v_h_client_b  uuid;
  v_h_user_r    uuid;
  v_count       int;
  v_fail_count  int := 0;
  v_new_neto_id uuid := gen_random_uuid();
  v_new_self_id uuid := gen_random_uuid();
BEGIN
  SELECT v INTO v_h_reseller FROM pen_test_fixture_ids WHERE k = 'h_reseller';
  SELECT v INTO v_h_client_a FROM pen_test_fixture_ids WHERE k = 'h_client_a';
  SELECT v INTO v_h_client_b FROM pen_test_fixture_ids WHERE k = 'h_client_b';
  SELECT v INTO v_h_user_r   FROM pen_test_fixture_ids WHERE k = 'h_user_r';

  RAISE NOTICE 'PENTEST_HIERARCHY: acting as reseller_user=% / reseller_org=%',
               v_h_user_r, v_h_reseller;

  -- =========================================================================
  -- CENARIO 1: reseller ve contatos de client_a (filha) via reseller_sees_children
  -- =========================================================================
  PERFORM set_config('request.jwt.claim.sub', v_h_user_r::text, true);
  PERFORM set_config('app.current_org_id', v_h_reseller::text, true);
  SET LOCAL ROLE authenticated;

  BEGIN
    SELECT count(*) INTO v_count
      FROM public.contacts_crmecoup
      WHERE org_id = v_h_client_a;
    IF v_count >= 1 THEN
      RAISE NOTICE 'OK: reseller ve % contatos da filha client_a via reseller_sees_children', v_count;
    ELSE
      RAISE NOTICE 'FAIL: RESELLER_CANNOT_SEE_CHILD reseller NAO ve contatos de filha client_a (count=%)', v_count;
      v_fail_count := v_fail_count + 1;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'FAIL: CENARIO1_ERR %', SQLERRM;
    v_fail_count := v_fail_count + 1;
  END;

  -- =========================================================================
  -- CENARIO 2: reseller NAO ve contatos de client_b (nao e filha dele)
  -- =========================================================================
  BEGIN
    SELECT count(*) INTO v_count
      FROM public.contacts_crmecoup
      WHERE org_id = v_h_client_b;
    IF v_count = 0 THEN
      RAISE NOTICE 'OK: reseller NAO ve contatos de client_b (isolamento cross-hierarchy)';
    ELSE
      RAISE NOTICE 'FAIL: CROSS_ORG_LEAK_HIERARCHY reseller ve % contatos de client_b (nao filha)', v_count;
      v_fail_count := v_fail_count + 1;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'FAIL: CENARIO2_ERR %', SQLERRM;
    v_fail_count := v_fail_count + 1;
  END;

  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', NULL, true);
  PERFORM set_config('app.current_org_id', NULL, true);

  -- =========================================================================
  -- CENARIO 3: reseller tentando INSERT em contacts de filha deve falhar
  -- (policies aditivas sao FOR SELECT apenas -- writes continuam bloqueados
  --  porque org_id=v_h_client_a != get_current_org_id()=v_h_reseller)
  -- =========================================================================
  PERFORM set_config('request.jwt.claim.sub', v_h_user_r::text, true);
  PERFORM set_config('app.current_org_id', v_h_reseller::text, true);
  SET LOCAL ROLE authenticated;

  DECLARE
    v_inserted_count int := 0;
  BEGIN
    -- Tentamos INSERT em org filha. RLS WITH CHECK deve rejeitar pois
    -- org_id=v_h_client_a nao bate com (SELECT get_current_org_id())=v_h_reseller.
    BEGIN
      INSERT INTO public.contacts_crmecoup (org_id, name, phone)
        VALUES (v_h_client_a, 'pentest_h_hack', '+55119999888777');
      v_inserted_count := 1;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'OK: INSERT cross-hierarchy bloqueado (err=%)', SQLERRM;
    END;

    IF v_inserted_count > 0 THEN
      RAISE NOTICE 'FAIL: CROSS_HIERARCHY_WRITE reseller conseguiu INSERT em contatos de filha (policy SELECT nao deve permitir writes)';
      v_fail_count := v_fail_count + 1;
    END IF;
  END;

  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', NULL, true);
  PERFORM set_config('app.current_org_id', NULL, true);

  -- =========================================================================
  -- CENARIO 4: cliente final (end_customer) NAO ve reseller nem client_b
  -- Simulamos user generico em client_a. get_current_org_id() le de
  -- user_context_crmecoup, entao criamos um contexto temporario pra user
  -- apontar pra client_a. Esse user nao tem membership em client_a -- mas
  -- o teste valida que mesmo apontando pra client_a, nao ve pai nem siblings.
  -- =========================================================================
  DECLARE
    v_client_a_user uuid := gen_random_uuid();
  BEGIN
    -- Criar usuario temporario em auth.users + user_context (como postgres).
    -- RESET ROLE antes pra garantir que a criacao do user_context passe
    -- pela policy "Users can manage own context" via superuser bypass.
    INSERT INTO auth.users (id, email, is_sso_user, is_anonymous, aud, role, created_at, updated_at)
    VALUES (v_client_a_user, format('pentest_hca_%s@e2e.test', clock_timestamp()), false, false, 'authenticated', 'authenticated', now(), now())
    ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.user_context_crmecoup (user_id, current_org_id, updated_at)
    VALUES (v_client_a_user, v_h_client_a, now())
    ON CONFLICT (user_id) DO UPDATE SET current_org_id = EXCLUDED.current_org_id;

    PERFORM set_config('request.jwt.claim.sub', v_client_a_user::text, true);
    -- Setar app.current_org_id (usado por policies legacy que leem via
    -- current_setting direto). get_current_org_id usa user_context.
    PERFORM set_config('app.current_org_id', v_h_client_a::text, true);
    SET LOCAL ROLE authenticated;

    BEGIN
      SELECT count(*) INTO v_count
        FROM public.contacts_crmecoup
        WHERE org_id = v_h_reseller;
      IF v_count = 0 THEN
        RAISE NOTICE 'OK: client_a nao ve contatos de reseller (pai)';
      ELSE
        RAISE NOTICE 'FAIL: CHILD_SEES_PARENT client_a ve % contatos de reseller (nao deveria)', v_count;
        v_fail_count := v_fail_count + 1;
      END IF;

      SELECT count(*) INTO v_count
        FROM public.contacts_crmecoup
        WHERE org_id = v_h_client_b;
      IF v_count = 0 THEN
        RAISE NOTICE 'OK: client_a nao ve contatos de client_b (cross-customer)';
      ELSE
        RAISE NOTICE 'FAIL: CROSS_CUSTOMER_LEAK client_a ve % contatos de client_b', v_count;
        v_fail_count := v_fail_count + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'FAIL: CENARIO4_ERR %', SQLERRM;
      v_fail_count := v_fail_count + 1;
    END;
  END;

  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', NULL, true);
  PERFORM set_config('app.current_org_id', NULL, true);

  -- =========================================================================
  -- CENARIO 5: trigger enforce_org_hierarchy_depth bloqueia 3o nivel
  -- Tentamos criar um "neto" (parent = client_a, que ja tem parent = reseller)
  -- =========================================================================
  DECLARE
    v_trigger_blocked boolean := false;
    v_err_msg text;
  BEGIN
    BEGIN
      INSERT INTO public.organizations_crmecoup (id, name, org_type, parent_org_id)
        VALUES (v_new_neto_id, 'pentest_h_neto_attempt', 'end_customer', v_h_client_a);
    EXCEPTION WHEN OTHERS THEN
      v_trigger_blocked := true;
      v_err_msg := SQLERRM;
    END;

    IF v_trigger_blocked AND v_err_msg LIKE '%Hierarquia maxima: 2 niveis%' THEN
      RAISE NOTICE 'OK: trigger bloqueou 3o nivel (Hierarquia maxima: 2 niveis)';
    ELSIF v_trigger_blocked THEN
      RAISE NOTICE 'FAIL: TRIGGER_WRONG_ERROR trigger bloqueou mas com mensagem errada: %', v_err_msg;
      v_fail_count := v_fail_count + 1;
    ELSE
      -- row entrou: bug no trigger
      RAISE NOTICE 'FAIL: TRIGGER_MISSING trigger nao bloqueou 3o nivel';
      v_fail_count := v_fail_count + 1;
      -- cleanup manual do row inserido
      DELETE FROM public.organizations_crmecoup WHERE id = v_new_neto_id;
    END IF;
  END;

  -- =========================================================================
  -- CENARIO 6: trigger bloqueia parent_org_id = self
  -- =========================================================================
  DECLARE
    v_trigger_blocked boolean := false;
    v_err_msg text;
  BEGIN
    BEGIN
      INSERT INTO public.organizations_crmecoup (id, name, org_type, parent_org_id)
        VALUES (v_new_self_id, 'pentest_h_self_parent', 'reseller', v_new_self_id);
    EXCEPTION WHEN OTHERS THEN
      v_trigger_blocked := true;
      v_err_msg := SQLERRM;
    END;

    IF v_trigger_blocked AND v_err_msg LIKE '%cannot be its own parent%' THEN
      RAISE NOTICE 'OK: trigger bloqueou self-parent';
    ELSIF v_trigger_blocked THEN
      RAISE NOTICE 'OK: trigger bloqueou self-parent (err=%)', v_err_msg;
    ELSE
      RAISE NOTICE 'FAIL: SELF_PARENT trigger permitiu parent_org_id=self';
      v_fail_count := v_fail_count + 1;
      DELETE FROM public.organizations_crmecoup WHERE id = v_new_self_id;
    END IF;
  END;

  -- =========================================================================
  -- Resumo
  -- =========================================================================
  IF v_fail_count > 0 THEN
    RAISE NOTICE 'PENTEST_HIERARCHY_SUMMARY: failures=%', v_fail_count;
  ELSE
    RAISE NOTICE 'PENTEST_HIERARCHY_SUMMARY: all checks passed';
  END IF;
EXCEPTION WHEN OTHERS THEN
  BEGIN RESET ROLE; EXCEPTION WHEN OTHERS THEN NULL; END;
  RAISE NOTICE 'PENTEST_HIERARCHY_ERR: unhandled -- %', SQLERRM;
END $$;

-- Garantir que estamos de volta ao role original antes do teardown
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', NULL, true);
SELECT set_config('app.current_org_id', NULL, true);

-- ============================================================================
-- STEP 2: Teardown (sempre roda)
-- ============================================================================
\i fixtures/teardown-fixture.sql

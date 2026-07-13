-- ============================================================================
-- 06-quota-enforcement.sql — Fase 22 Plano 22-02
-- ============================================================================
-- Valida check_org_quota end-to-end via trigger BEFORE INSERT em contacts:
--  (a) abaixo de 80%: nenhum warning gerado
--  (b) 80-99%: warning gerado em quota_warnings_crmecoup (idempotente via UNIQUE)
--  (c) 100%: ultima insert passa
--  (d) 100%+1: SOFT ENFORCE — insert PASSA (overage permitido, NUNCA bloqueia).
--      Decisao do dono (migration 20260615000000_quota_soft_enforce_cumulative):
--      quota nunca hard-blocka; so registra warning + permite overage.
--
-- NOTA: setup_initial_crm_data cria 2 contatos sample automaticamente quando
-- uma nova org e criada (AFTER INSERT trigger handle_new_organization_crm).
-- O teste apaga esses 2 contatos + re-zera o counter pra comecar em 0/2000.
-- ============================================================================
\set ON_ERROR_STOP on
\echo '==> 06-quota-enforcement: check_org_quota soft enforce (overage) + soft warn'

DO $$
DECLARE
  v_ts text := to_char(now(), 'YYYYMMDDHH24MISS');
  v_org_id uuid := gen_random_uuid();
  v_plan_id uuid;
  v_period char(7) := to_char(now(), 'YYYY-MM');
  v_err_ok boolean := false;
  v_warn_count int;
  v_fail_count int := 0;
BEGIN
  SELECT id INTO v_plan_id FROM plans_ecoup WHERE slug = 'starter';
  IF v_plan_id IS NULL THEN
    RAISE NOTICE 'FAIL: plano starter nao existe (rode 22-02 migration 1 primeiro)';
    RETURN;
  END IF;

  -- Criar org de teste. setup_initial_crm_data dispara e cria 2 contatos sample.
  INSERT INTO organizations_crmecoup(id, name, org_type, plan_id, billing_status)
  VALUES (v_org_id, 'pentest_quota_' || v_ts, 'end_customer', v_plan_id, 'active');

  -- Apagar contatos sample + zerar counter pra teste limpo
  DELETE FROM contacts_crmecoup WHERE org_id = v_org_id;
  DELETE FROM usage_counters_crmecoup WHERE org_id = v_org_id;
  DELETE FROM quota_warnings_crmecoup WHERE org_id = v_org_id;

  -- ========================================================================
  -- CENARIO 1: inserir 1599 contacts (abaixo de 80% de 2000) -- no warning
  --   Na insert #1599: current=1598, new=1599, 1599/2000=79.95% < 80% -> no warn
  -- ========================================================================
  INSERT INTO contacts_crmecoup (org_id, name, phone)
    SELECT v_org_id, 'contact_' || i::text, '+55' || lpad(i::text, 11, '0')
    FROM generate_series(1, 1599) i;

  SELECT count(*) INTO v_warn_count FROM quota_warnings_crmecoup WHERE org_id = v_org_id;
  IF v_warn_count > 0 THEN
    RAISE NOTICE 'FAIL: quota_warnings gerado cedo demais (< 80%%) count=%', v_warn_count;
    v_fail_count := v_fail_count + 1;
  ELSE
    RAISE NOTICE 'PASS: no warning at 1599/2000 (< 80%%)';
  END IF;

  -- ========================================================================
  -- CENARIO 2: inserir mais 1 (total 1600 = 80%) -- deve gerar warning
  --   Na insert: current=1599, new=1600, 1600/2000=80% >= 80% -> warn
  -- ========================================================================
  INSERT INTO contacts_crmecoup (org_id, name, phone)
  VALUES (v_org_id, 'contact_threshold_80', '+5500000001600');

  SELECT count(*) INTO v_warn_count FROM quota_warnings_crmecoup WHERE org_id = v_org_id AND threshold_percent=80;
  IF v_warn_count = 0 THEN
    RAISE NOTICE 'FAIL: quota_warning 80%% nao gerado quando bateu 80%%';
    v_fail_count := v_fail_count + 1;
  ELSE
    RAISE NOTICE 'PASS: quota_warning 80%% gerado (count=%)', v_warn_count;
  END IF;

  -- ========================================================================
  -- CENARIO 3: Preencher ate 2000 (ultimo insert passa)
  --   Varias inserts acima de 80%, ON CONFLICT DO NOTHING deve manter 1 row
  -- ========================================================================
  INSERT INTO contacts_crmecoup (org_id, name, phone)
    SELECT v_org_id, 'contact_end_' || i::text, '+55' || lpad((1600+i)::text, 11, '0')
    FROM generate_series(1, 400) i;

  -- Verifica dedupe do warning: apesar de 400 inserts acima de 80%, so tem 1 row
  SELECT count(*) INTO v_warn_count FROM quota_warnings_crmecoup WHERE org_id = v_org_id AND threshold_percent=80;
  IF v_warn_count <> 1 THEN
    RAISE NOTICE 'FAIL: esperava 1 warning deduped, encontrou %', v_warn_count;
    v_fail_count := v_fail_count + 1;
  ELSE
    RAISE NOTICE 'PASS: warning 80%% deduped em 1 row apos varios inserts';
  END IF;

  -- ========================================================================
  -- CENARIO 4: Inserir 2001 -> SOFT ENFORCE (overage permitido, NUNCA bloqueia)
  --   Decisao do dono: quota nao hard-blocka; o insert acima do limite DEVE passar
  --   e o uso fica registrado (overage). check_violation aqui = regressao do soft.
  -- ========================================================================
  BEGIN
    INSERT INTO contacts_crmecoup (org_id, name, phone)
    VALUES (v_org_id, 'contact_OVERFLOW', '+55OVERFLOW99999');
    RAISE NOTICE 'PASS: 2001o contact passou (soft enforce: overage permitido, sem hard block)';
    v_err_ok := true;
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'FAIL: soft enforce violado -- 2001o contact foi BLOQUEADO (deveria permitir overage)';
    v_fail_count := v_fail_count + 1;
  WHEN OTHERS THEN
    RAISE NOTICE 'FAIL: exception inesperada no insert de overage: % (%)', SQLSTATE, SQLERRM;
    v_fail_count := v_fail_count + 1;
  END;

  IF NOT v_err_ok THEN
    RAISE NOTICE 'FAIL: insert de overage nao confirmou (soft enforce esperava o insert passar)';
    v_fail_count := v_fail_count + 1;
  END IF;

  -- ========================================================================
  -- Resumo + cleanup
  -- ========================================================================
  IF v_fail_count = 0 THEN
    RAISE NOTICE 'PENTEST_SUMMARY_QUOTA: all scenarios PASS';
  ELSE
    RAISE NOTICE 'PENTEST_SUMMARY_QUOTA: % scenario(s) FAILED', v_fail_count;
  END IF;

  -- Cleanup — FK CASCADE cuida de usage_counters + quota_warnings quando org deleted
  DELETE FROM contacts_crmecoup WHERE org_id = v_org_id;
  DELETE FROM organizations_crmecoup WHERE id = v_org_id;

EXCEPTION WHEN OTHERS THEN
  -- Cleanup defensivo mesmo em erro
  BEGIN
    DELETE FROM contacts_crmecoup WHERE org_id = v_org_id;
    DELETE FROM organizations_crmecoup WHERE id = v_org_id;
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RAISE NOTICE 'FAIL: exception inesperada no pentest: % (%)', SQLERRM, SQLSTATE;
  RAISE;
END $$;

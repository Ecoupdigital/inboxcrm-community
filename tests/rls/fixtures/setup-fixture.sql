-- ============================================================================
-- tests/rls/fixtures/setup-fixture.sql
-- Cria fixtures temporarias para os pen tests RLS (03-cross-org + 04-hierarchy).
--
-- CENARIO 1 (03-cross-org): 2 organizacoes independentes + 2 usuarios owner
--   `pentest_org_a_<ts>`, `pentest_org_b_<ts>`, `pentest_a_<ts>@e2e.test`, ...
--
-- CENARIO 2 (04-hierarchy): 3 organizacoes em configuracao hierarquica
--   `pentest_h_reseller_<ts>` (org_type=reseller)
--   `pentest_h_client_a_<ts>` (org_type=end_customer, parent=reseller)
--   `pentest_h_client_b_<ts>` (org_type=end_customer, parent=NULL -- independente)
--   usuario `pentest_hr_<ts>@e2e.test` com membership role='reseller_admin'
--   contatos de teste em client_a e client_b
--
-- Expor os UUIDs ao script chamador via TEMP TABLE `pen_test_fixture_ids`.
--
-- Roda como `postgres` (superuser/bypass RLS). Precisamos criar linhas em
-- `auth.users` porque o trigger `create_profile_on_membership` insere em
-- `profiles_crmecoup` e le o email via FK pra `auth.users`.
--
-- Idempotente por timestamp: cada chamada cria fixtures novas. O teardown
-- limpa pelo prefixo do nome ('pentest_org_a_%', 'pentest_org_b_%',
-- 'pentest_h_%') e por email ('pentest_%@e2e.test').
--
-- Ref: WL-21-07 + WL-22-01, RESEARCH 2.4 + 3.2 + 3.6
-- ============================================================================

DO $$
DECLARE
  v_ts        text := to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYYMMDD"T"HH24MISSMS');
  v_org_a     uuid := gen_random_uuid();
  v_org_b     uuid := gen_random_uuid();
  v_user_a    uuid := gen_random_uuid();
  v_user_b    uuid := gen_random_uuid();
  -- hierarquia (cenario 22-01)
  v_h_reseller uuid := gen_random_uuid();
  v_h_client_a uuid := gen_random_uuid();
  v_h_client_b uuid := gen_random_uuid();
  v_h_user_r   uuid := gen_random_uuid();
BEGIN
  -- Temp table survives dentro da mesma conexao/transacao -- o pen test
  -- (`\i fixtures/setup-fixture.sql`) le daqui os UUIDs.
  CREATE TEMP TABLE IF NOT EXISTS pen_test_fixture_ids (
    k text PRIMARY KEY,
    v uuid NOT NULL
  ) ON COMMIT PRESERVE ROWS;

  DELETE FROM pen_test_fixture_ids;

  -- ======================================================================
  -- CENARIO 1: 2 orgs independentes (pentest 03-cross-org)
  -- ======================================================================

  -- Criar usuarios reais em auth.users. Emails seguem o prefixo `pentest_`
  -- pra teardown encontrar. instance_id NULL e OK (nao autenticam via GoTrue).
  INSERT INTO auth.users (id, email, is_sso_user, is_anonymous, aud, role, created_at, updated_at)
  VALUES
    (v_user_a, format('pentest_a_%s@e2e.test', v_ts), false, false, 'authenticated', 'authenticated', now(), now()),
    (v_user_b, format('pentest_b_%s@e2e.test', v_ts), false, false, 'authenticated', 'authenticated', now(), now());

  -- Organizacoes. Prefixo `pentest_org_*_<ts>` -- localizavel pelo teardown.
  INSERT INTO public.organizations_crmecoup (id, name, created_at, updated_at)
  VALUES
    (v_org_a, format('pentest_org_a_%s', v_ts), now(), now()),
    (v_org_b, format('pentest_org_b_%s', v_ts), now(), now());

  -- Memberships. Trigger `create_profile_on_membership` vai popular
  -- profiles_crmecoup automaticamente usando o email do auth.users.
  INSERT INTO public.memberships_crmecoup (id, org_id, user_id, role, created_at)
  VALUES
    (gen_random_uuid(), v_org_a, v_user_a, 'owner', now()),
    (gen_random_uuid(), v_org_b, v_user_b, 'owner', now());

  -- ======================================================================
  -- CENARIO 2: hierarquia 2 niveis (pentest 04-hierarchy)
  -- ======================================================================

  -- 1 usuario: reseller_admin da org reseller
  INSERT INTO auth.users (id, email, is_sso_user, is_anonymous, aud, role, created_at, updated_at)
  VALUES
    (v_h_user_r, format('pentest_hr_%s@e2e.test', v_ts), false, false, 'authenticated', 'authenticated', now(), now());

  -- Reseller org (org_type=reseller, sem parent)
  INSERT INTO public.organizations_crmecoup (id, name, org_type, billing_status, parent_org_id, created_at, updated_at)
  VALUES
    (v_h_reseller, format('pentest_h_reseller_%s', v_ts), 'reseller', 'active', NULL, now(), now());

  -- Client A: filha do reseller (org_type=end_customer, parent=reseller)
  INSERT INTO public.organizations_crmecoup (id, name, org_type, billing_status, parent_org_id, created_at, updated_at)
  VALUES
    (v_h_client_a, format('pentest_h_client_a_%s', v_ts), 'end_customer', 'active', v_h_reseller, now(), now());

  -- Client B: independente (nao filha do reseller)
  INSERT INTO public.organizations_crmecoup (id, name, org_type, billing_status, parent_org_id, created_at, updated_at)
  VALUES
    (v_h_client_b, format('pentest_h_client_b_%s', v_ts), 'end_customer', 'active', NULL, now(), now());

  -- Membership: reseller_user e reseller_admin da reseller org
  INSERT INTO public.memberships_crmecoup (id, org_id, user_id, role, created_at)
  VALUES
    (gen_random_uuid(), v_h_reseller, v_h_user_r, 'reseller_admin', now());

  -- user_context_crmecoup: get_current_org_id() le current_org_id daqui
  -- (nao de app.current_org_id). Precisamos popular pro reseller_user apontar
  -- pra reseller_org -- entao as policies de tenant + reseller_sees_children
  -- resolvem corretamente na suite 04-hierarchy.
  INSERT INTO public.user_context_crmecoup (user_id, current_org_id, updated_at)
  VALUES (v_h_user_r, v_h_reseller, now())
  ON CONFLICT (user_id) DO UPDATE SET current_org_id = EXCLUDED.current_org_id;

  -- Contatos em client_a (2) e client_b (2) para validar SELECT cross-hierarchy
  INSERT INTO public.contacts_crmecoup (id, org_id, name, phone)
  VALUES
    (gen_random_uuid(), v_h_client_a, 'pentest_h_contact_a1', format('+55110000%s1', substring(v_ts, 9))),
    (gen_random_uuid(), v_h_client_a, 'pentest_h_contact_a2', format('+55110000%s2', substring(v_ts, 9))),
    (gen_random_uuid(), v_h_client_b, 'pentest_h_contact_b1', format('+55110000%s3', substring(v_ts, 9))),
    (gen_random_uuid(), v_h_client_b, 'pentest_h_contact_b2', format('+55110000%s4', substring(v_ts, 9)));

  -- Expor IDs pro pen test via TEMP TABLE
  INSERT INTO pen_test_fixture_ids(k, v) VALUES
    ('org_a',         v_org_a),
    ('org_b',         v_org_b),
    ('user_a',        v_user_a),
    ('user_b',        v_user_b),
    ('h_reseller',    v_h_reseller),
    ('h_client_a',    v_h_client_a),
    ('h_client_b',    v_h_client_b),
    ('h_user_r',      v_h_user_r);

  RAISE NOTICE 'FIXTURE_SETUP: org_a=% org_b=% user_a=% user_b=% h_reseller=% h_client_a=% h_client_b=% h_user_r=% ts=%',
               v_org_a, v_org_b, v_user_a, v_user_b,
               v_h_reseller, v_h_client_a, v_h_client_b, v_h_user_r, v_ts;
END $$;

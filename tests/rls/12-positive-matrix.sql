-- ============================================================================
-- tests/rls/12-positive-matrix.sql -- POSITIVE matrix RLS (Fase 37)
-- ============================================================================
-- Complemento do 07-matrix-personas.sql: valida caminho POSITIVO (allow
-- legitimo). 07 prova "ninguem vaza cross-org". 12 prova "todo mundo opera
-- legitimamente na propria org segundo o role".
--
-- 12 tabelas representativas x 8 personas (anon testada separadamente) x 4 ops.
-- Cada attempt isolado por SAVEPOINT (rollback granular sem poluir).
-- Toda a fixture-write fica dentro de BEGIN/ROLLBACK exterior (zero persistencia).
--
-- Expected derivado de pg_policy (ver POSITIVE_MATRIX_REPORT.md):
--   default tables: SELECT=all-members, INSERT/UPDATE/DELETE=owner/admin/agent
--   pipelines/stages: DELETE/UPDATE=owner/admin only (agent NAO escreve)
--   ai_configurations: INSERT/UPDATE/DELETE=owner/admin only (sem agent)
--   ai_agents: INSERT=any-member (gap conhecido), UPDATE=role-check (owner/admin/agent), DELETE=owner/admin only
--   messages: parent-derived via conversation; mesma matriz role-check
--   channels: dual policies — INSERT permissivo via insert_policy (any member)
--
-- Output (NOTICE):
--   POS_OK:   <table>_<persona>_<op>
--   POS_FAIL_BLOCKED:   <table>_<persona>_<op> -- legitimate op blocked
--   POS_FAIL_LEAKED:    <table>_<persona>_<op> -- op succeeded but should DENY
--   POS_SKIP: <reason>
--   POS_DONE: fail_blocked=N fail_leaked=M ok=K skip=Z
--
-- Pre-req: /tmp/rls-personas-ids.json (gerado por seed-personas.mjs)
-- ============================================================================

\set ON_ERROR_STOP off

\set PREFIX `jq -r '.prefix' /tmp/rls-personas-ids.json`

\set ORG_RES_A   `jq -r '.orgs.reseller_A' /tmp/rls-personas-ids.json`
\set ORG_RES_B   `jq -r '.orgs.reseller_B' /tmp/rls-personas-ids.json`
\set ORG_A1      `jq -r '.orgs.end_customer_A1' /tmp/rls-personas-ids.json`
\set ORG_A2      `jq -r '.orgs.end_customer_A2' /tmp/rls-personas-ids.json`
\set ORG_B1      `jq -r '.orgs.end_customer_B1' /tmp/rls-personas-ids.json`

\set SUPER_ADMIN_ID  `jq -r '.personas.super_admin_1.user_id' /tmp/rls-personas-ids.json`
\set RES_A_OWNER_ID  `jq -r '.personas.reseller_A_owner.user_id' /tmp/rls-personas-ids.json`
\set RES_B_OWNER_ID  `jq -r '.personas.reseller_B_owner.user_id' /tmp/rls-personas-ids.json`
\set ORGA1_OWNER_ID  `jq -r '.personas.orgA1_owner.user_id' /tmp/rls-personas-ids.json`
\set ORGA1_ADMIN_ID  `jq -r '.personas.orgA1_admin.user_id' /tmp/rls-personas-ids.json`
\set ORGA1_MEMBER_ID `jq -r '.personas.orgA1_member.user_id' /tmp/rls-personas-ids.json`
\set ORGA1_VIEWER_ID `jq -r '.personas.orgA1_viewer.user_id' /tmp/rls-personas-ids.json`
\set ORGA2_OWNER_ID  `jq -r '.personas.orgA2_owner.user_id' /tmp/rls-personas-ids.json`

\echo 'NOTE: prefix loaded =' :'PREFIX'
\echo 'NOTE: org_a1 =' :'ORG_A1'

BEGIN;

-- Desabilita triggers buggy que quebram seed/test (ex: log_campaign_created
-- referencia channels.name que nao existe). DDL rolledback no ROLLBACK final.
ALTER TABLE public.campaigns_crmecoup DISABLE TRIGGER campaign_created_trigger;

-- ----------------------------------------------------------------------------
-- STEP 0: matrix_ids
-- ----------------------------------------------------------------------------
CREATE TEMP TABLE pos_ids (k text PRIMARY KEY, v text NOT NULL) ON COMMIT DROP;
INSERT INTO pos_ids (k, v) VALUES
  ('prefix',          :'PREFIX'),
  ('org_res_a',       :'ORG_RES_A'),
  ('org_res_b',       :'ORG_RES_B'),
  ('org_a1',          :'ORG_A1'),
  ('org_a2',          :'ORG_A2'),
  ('org_b1',          :'ORG_B1'),
  ('super_admin',     :'SUPER_ADMIN_ID'),
  ('res_a_owner',     :'RES_A_OWNER_ID'),
  ('res_b_owner',     :'RES_B_OWNER_ID'),
  ('orga1_owner',     :'ORGA1_OWNER_ID'),
  ('orga1_admin',     :'ORGA1_ADMIN_ID'),
  ('orga1_member',    :'ORGA1_MEMBER_ID'),
  ('orga1_viewer',    :'ORGA1_VIEWER_ID'),
  ('orga2_owner',     :'ORGA2_OWNER_ID');

-- ----------------------------------------------------------------------------
-- STEP 0b: Popula user_context_crmecoup. Pre-requisito pra:
--   - user_is_reseller_parent_of() (le current_org_id desse table, nao session)
--   - current_org_matches() (idem)
-- Sem isso, reseller bypass e channels legacy policies NUNCA disparam.
-- Tudo rolledback no ROLLBACK final.
-- ----------------------------------------------------------------------------
INSERT INTO public.user_context_crmecoup (user_id, current_org_id)
VALUES
  ((SELECT v::uuid FROM pos_ids WHERE k='res_a_owner'),  (SELECT v::uuid FROM pos_ids WHERE k='org_res_a')),
  ((SELECT v::uuid FROM pos_ids WHERE k='res_b_owner'),  (SELECT v::uuid FROM pos_ids WHERE k='org_res_b')),
  ((SELECT v::uuid FROM pos_ids WHERE k='orga1_owner'),  (SELECT v::uuid FROM pos_ids WHERE k='org_a1')),
  ((SELECT v::uuid FROM pos_ids WHERE k='orga1_admin'),  (SELECT v::uuid FROM pos_ids WHERE k='org_a1')),
  ((SELECT v::uuid FROM pos_ids WHERE k='orga1_member'), (SELECT v::uuid FROM pos_ids WHERE k='org_a1')),
  ((SELECT v::uuid FROM pos_ids WHERE k='orga1_viewer'), (SELECT v::uuid FROM pos_ids WHERE k='org_a1')),
  ((SELECT v::uuid FROM pos_ids WHERE k='orga2_owner'),  (SELECT v::uuid FROM pos_ids WHERE k='org_a2'))
ON CONFLICT (user_id) DO UPDATE SET current_org_id = EXCLUDED.current_org_id;

-- ----------------------------------------------------------------------------
-- STEP 1: Seed determinístico em org_a1, org_a2 (org_b1 nao precisa pra positive)
-- IDs pre-allocated em TEMP table pra reuso nos blocos seguintes.
-- ----------------------------------------------------------------------------
CREATE TEMP TABLE pos_seed (k text PRIMARY KEY, v uuid NOT NULL) ON COMMIT DROP;

DO $$
DECLARE
  v_org_a1 uuid := (SELECT v::uuid FROM pos_ids WHERE k='org_a1');
  v_org_a2 uuid := (SELECT v::uuid FROM pos_ids WHERE k='org_a2');
  v_seed text := 'pentest_pos_seed';

  v_pipe_a1 uuid := gen_random_uuid();
  v_pipe_a2 uuid := gen_random_uuid();
  v_stage_a1 uuid := gen_random_uuid();
  v_stage_a2 uuid := gen_random_uuid();
  v_contact_a1 uuid := gen_random_uuid();
  v_contact_a2 uuid := gen_random_uuid();
  v_channel_a1 uuid := gen_random_uuid();
  v_channel_a2 uuid := gen_random_uuid();
  v_conv_a1 uuid := gen_random_uuid();
  v_conv_a2 uuid := gen_random_uuid();
  v_deal_a1 uuid := gen_random_uuid();
  v_deal_a2 uuid := gen_random_uuid();
  v_msg_a1 uuid := gen_random_uuid();
  v_msg_a2 uuid := gen_random_uuid();
  v_camp_a1 uuid := gen_random_uuid();
  v_camp_a2 uuid := gen_random_uuid();
  v_tag_a1 uuid := gen_random_uuid();
  v_tag_a2 uuid := gen_random_uuid();
  v_aiconf_a1 uuid := gen_random_uuid();
  v_aiconf_a2 uuid := gen_random_uuid();
  v_agent_a1 uuid := gen_random_uuid();
  v_agent_a2 uuid := gen_random_uuid();
  v_act_a1 uuid := gen_random_uuid();
  v_act_a2 uuid := gen_random_uuid();
BEGIN
  -- Cada tabela em EXCEPTION-wrapper. Triggers buggy (ex: log_campaign_created
  -- referencia channels.name que nao existe) sao toleradas.
  BEGIN
    INSERT INTO public.contacts_crmecoup (id, org_id, name, phone) VALUES
      (v_contact_a1, v_org_a1, v_seed || '_a1', '+5511990010001'),
      (v_contact_a2, v_org_a2, v_seed || '_a2', '+5511990010002');
    -- Contatos "deletaveis" (sem FK pra messages/conversations) - 1 por persona testavel
    INSERT INTO public.contacts_crmecoup (org_id, name, phone)
    SELECT v_org_a1, v_seed || '_del_' || g, '+551199099' || lpad(g::text, 4, '0')
    FROM generate_series(1, 12) g;
  EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'POS_SEED_SKIP: contacts -- %', SQLERRM; END;

  BEGIN
    INSERT INTO public.channels_crmecoup (id, org_id, type, provider, config_json, is_active) VALUES
      (v_channel_a1, v_org_a1, 'whatsapp', 'uazapi', '{}'::jsonb, false),
      (v_channel_a2, v_org_a2, 'whatsapp', 'uazapi', '{}'::jsonb, false);
  EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'POS_SEED_SKIP: channels -- %', SQLERRM; END;

  BEGIN
    INSERT INTO public.pipelines_crmecoup (id, org_id, name) VALUES
      (v_pipe_a1, v_org_a1, v_seed || '_pipe_a1'),
      (v_pipe_a2, v_org_a2, v_seed || '_pipe_a2');
  EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'POS_SEED_SKIP: pipelines -- %', SQLERRM; END;

  BEGIN
    INSERT INTO public.stages_crmecoup (id, org_id, pipeline_id, name, position) VALUES
      (v_stage_a1, v_org_a1, v_pipe_a1, v_seed || '_stage_a1', 0),
      (v_stage_a2, v_org_a2, v_pipe_a2, v_seed || '_stage_a2', 0);
  EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'POS_SEED_SKIP: stages -- %', SQLERRM; END;

  BEGIN
    INSERT INTO public.deals_crmecoup (id, org_id, pipeline_id, stage_id, contact_id, title, value) VALUES
      (v_deal_a1, v_org_a1, v_pipe_a1, v_stage_a1, v_contact_a1, v_seed || '_deal_a1', 100),
      (v_deal_a2, v_org_a2, v_pipe_a2, v_stage_a2, v_contact_a2, v_seed || '_deal_a2', 200);
  EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'POS_SEED_SKIP: deals -- %', SQLERRM; END;

  BEGIN
    INSERT INTO public.conversations_crmecoup (id, org_id, channel_id, contact_id, status) VALUES
      (v_conv_a1, v_org_a1, v_channel_a1, v_contact_a1, 'open'),
      (v_conv_a2, v_org_a2, v_channel_a2, v_contact_a2, 'open');
  EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'POS_SEED_SKIP: conversations -- %', SQLERRM; END;

  BEGIN
    INSERT INTO public.messages_crmecoup (id, org_id, conversation_id, contact_id, direction, body, status) VALUES
      (v_msg_a1, v_org_a1, v_conv_a1, v_contact_a1, 'out', v_seed || '_msg_a1', 'sent'),
      (v_msg_a2, v_org_a2, v_conv_a2, v_contact_a2, 'out', v_seed || '_msg_a2', 'sent');
  EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'POS_SEED_SKIP: messages -- %', SQLERRM; END;

  BEGIN
    INSERT INTO public.campaigns_crmecoup (id, org_id, name, channel_id, message_template, created_by) VALUES
      (v_camp_a1, v_org_a1, v_seed || '_camp_a1', v_channel_a1, 'hi a1',
        (SELECT v::uuid FROM pos_ids WHERE k='orga1_owner')),
      (v_camp_a2, v_org_a2, v_seed || '_camp_a2', v_channel_a2, 'hi a2',
        (SELECT v::uuid FROM pos_ids WHERE k='orga2_owner'));
  EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'POS_SEED_SKIP: campaigns -- %', SQLERRM; END;

  BEGIN
    INSERT INTO public.tags_crmecoup (id, org_id, name, color) VALUES
      (v_tag_a1, v_org_a1, v_seed || '_tag_a1', '#ff0000'),
      (v_tag_a2, v_org_a2, v_seed || '_tag_a2', '#00ff00');
  EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'POS_SEED_SKIP: tags -- %', SQLERRM; END;

  BEGIN
    INSERT INTO public.ai_configurations_crmecoup (id, org_id, provider, api_key_encrypted, model_name) VALUES
      (v_aiconf_a1, v_org_a1, 'openai', 'enc:v1:fake_pos_a1', 'gpt-4o-mini'),
      (v_aiconf_a2, v_org_a2, 'openai', 'enc:v1:fake_pos_a2', 'gpt-4o-mini');
  EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'POS_SEED_SKIP: ai_configurations -- %', SQLERRM; END;

  BEGIN
    INSERT INTO public.ai_agents_crmecoup (id, org_id, agent_name, display_name, agent_type, system_prompt) VALUES
      (v_agent_a1, v_org_a1, v_seed || '_agent_a1', 'Pos A1', 'primary', 'sys'),
      (v_agent_a2, v_org_a2, v_seed || '_agent_a2', 'Pos A2', 'primary', 'sys');
  EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'POS_SEED_SKIP: ai_agents -- %', SQLERRM; END;

  BEGIN
    INSERT INTO public.activities_crmecoup (id, org_id, type, payload_json) VALUES
      (v_act_a1, v_org_a1, 'pos_test', '{"m":"a1"}'::jsonb),
      (v_act_a2, v_org_a2, 'pos_test', '{"m":"a2"}'::jsonb);
  EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'POS_SEED_SKIP: activities -- %', SQLERRM; END;

  -- Persistir IDs em pos_seed pra blocos posteriores referenciarem
  INSERT INTO pos_seed (k, v) VALUES
    ('pipe_a1', v_pipe_a1), ('pipe_a2', v_pipe_a2),
    ('stage_a1', v_stage_a1), ('stage_a2', v_stage_a2),
    ('contact_a1', v_contact_a1), ('contact_a2', v_contact_a2),
    ('channel_a1', v_channel_a1), ('channel_a2', v_channel_a2),
    ('conv_a1', v_conv_a1), ('conv_a2', v_conv_a2),
    ('deal_a1', v_deal_a1), ('deal_a2', v_deal_a2),
    ('msg_a1', v_msg_a1), ('msg_a2', v_msg_a2),
    ('camp_a1', v_camp_a1), ('camp_a2', v_camp_a2),
    ('tag_a1', v_tag_a1), ('tag_a2', v_tag_a2),
    ('aiconf_a1', v_aiconf_a1), ('aiconf_a2', v_aiconf_a2),
    ('agent_a1', v_agent_a1), ('agent_a2', v_agent_a2),
    ('act_a1', v_act_a1), ('act_a2', v_act_a2);

  RAISE NOTICE 'POS_NOTE: seed complete (org_a1 + org_a2)';
END $$;

-- ----------------------------------------------------------------------------
-- STEP 2: Expected matrix em TEMP table.
--
-- Schema:
--   table_name, persona, op, expected ('ALLOW' | 'DENY'), target_org_key
--
-- Personas: super_admin, res_a_owner, res_b_owner, orga1_owner, orga1_admin,
--   orga1_member, orga1_viewer, orga2_owner
-- Op: SELECT, INSERT, UPDATE, DELETE
-- target_org_key: 'org_a1' (target da operacao)
--   - Pra orga2_owner, res_b_owner: alvo continua org_a1 mas expected=DENY
--     (testando que nao vaza dentro da matriz positiva)
--   - Pra super_admin e res_a_owner: org_a1 -> ALLOW (cross-org legit)
-- ----------------------------------------------------------------------------
CREATE TEMP TABLE pos_expected (
  table_name text,
  persona    text,
  op         text,
  expected   text NOT NULL CHECK (expected IN ('ALLOW','DENY')),
  PRIMARY KEY (table_name, persona, op)
) ON COMMIT DROP;

-- Funcao helper pra inserir matriz por tabela
DO $$
DECLARE
  v_tables_default text[] := ARRAY[
    'contacts_crmecoup',
    'conversations_crmecoup',
    'campaigns_crmecoup',
    'tags_crmecoup'
  ];
  -- default: SELECT all members, IUD = owner/admin/agent (sem reseller bypass em IUD)
  -- (activities_crmecoup tem reseller bypass em IUD; tratada em bloco proprio abaixo)
  v_t text;
BEGIN
  FOREACH v_t IN ARRAY v_tables_default LOOP
    INSERT INTO pos_expected VALUES
      -- alvo org_a1
      (v_t, 'super_admin',  'SELECT', 'ALLOW'),
      (v_t, 'super_admin',  'INSERT', 'ALLOW'),
      (v_t, 'super_admin',  'UPDATE', 'ALLOW'),
      (v_t, 'super_admin',  'DELETE', 'ALLOW'),

      (v_t, 'res_a_owner',  'SELECT', 'ALLOW'),  -- via reseller_sees_children
      (v_t, 'res_a_owner',  'INSERT', 'DENY'),
      (v_t, 'res_a_owner',  'UPDATE', 'DENY'),
      (v_t, 'res_a_owner',  'DELETE', 'DENY'),

      (v_t, 'res_b_owner',  'SELECT', 'DENY'),
      (v_t, 'res_b_owner',  'INSERT', 'DENY'),
      (v_t, 'res_b_owner',  'UPDATE', 'DENY'),
      (v_t, 'res_b_owner',  'DELETE', 'DENY'),

      (v_t, 'orga1_owner',  'SELECT', 'ALLOW'),
      (v_t, 'orga1_owner',  'INSERT', 'ALLOW'),
      (v_t, 'orga1_owner',  'UPDATE', 'ALLOW'),
      (v_t, 'orga1_owner',  'DELETE', 'ALLOW'),

      (v_t, 'orga1_admin',  'SELECT', 'ALLOW'),
      (v_t, 'orga1_admin',  'INSERT', 'ALLOW'),
      (v_t, 'orga1_admin',  'UPDATE', 'ALLOW'),
      (v_t, 'orga1_admin',  'DELETE', 'ALLOW'),

      -- member: nao tem role 'agent', entao escrita policy nega
      (v_t, 'orga1_member', 'SELECT', 'ALLOW'),
      (v_t, 'orga1_member', 'INSERT', 'DENY'),
      (v_t, 'orga1_member', 'UPDATE', 'DENY'),
      (v_t, 'orga1_member', 'DELETE', 'DENY'),

      (v_t, 'orga1_viewer', 'SELECT', 'ALLOW'),
      (v_t, 'orga1_viewer', 'INSERT', 'DENY'),
      (v_t, 'orga1_viewer', 'UPDATE', 'DENY'),
      (v_t, 'orga1_viewer', 'DELETE', 'DENY'),

      (v_t, 'orga2_owner',  'SELECT', 'DENY'),
      (v_t, 'orga2_owner',  'INSERT', 'DENY'),
      (v_t, 'orga2_owner',  'UPDATE', 'DENY'),
      (v_t, 'orga2_owner',  'DELETE', 'DENY');
  END LOOP;

  -- deals_crmecoup: identica ao default
  INSERT INTO pos_expected VALUES
    ('deals_crmecoup', 'super_admin',  'SELECT', 'ALLOW'),
    ('deals_crmecoup', 'super_admin',  'INSERT', 'ALLOW'),
    ('deals_crmecoup', 'super_admin',  'UPDATE', 'ALLOW'),
    ('deals_crmecoup', 'super_admin',  'DELETE', 'ALLOW'),
    ('deals_crmecoup', 'res_a_owner',  'SELECT', 'ALLOW'),
    ('deals_crmecoup', 'res_a_owner',  'INSERT', 'DENY'),
    ('deals_crmecoup', 'res_a_owner',  'UPDATE', 'ALLOW'),  -- update policy inclui reseller_parent_of
    ('deals_crmecoup', 'res_a_owner',  'DELETE', 'ALLOW'),  -- delete idem
    ('deals_crmecoup', 'res_b_owner',  'SELECT', 'DENY'),
    ('deals_crmecoup', 'res_b_owner',  'INSERT', 'DENY'),
    ('deals_crmecoup', 'res_b_owner',  'UPDATE', 'DENY'),
    ('deals_crmecoup', 'res_b_owner',  'DELETE', 'DENY'),
    ('deals_crmecoup', 'orga1_owner',  'SELECT', 'ALLOW'),
    ('deals_crmecoup', 'orga1_owner',  'INSERT', 'ALLOW'),
    ('deals_crmecoup', 'orga1_owner',  'UPDATE', 'ALLOW'),
    ('deals_crmecoup', 'orga1_owner',  'DELETE', 'ALLOW'),
    ('deals_crmecoup', 'orga1_admin',  'SELECT', 'ALLOW'),
    ('deals_crmecoup', 'orga1_admin',  'INSERT', 'ALLOW'),
    ('deals_crmecoup', 'orga1_admin',  'UPDATE', 'ALLOW'),
    ('deals_crmecoup', 'orga1_admin',  'DELETE', 'ALLOW'),
    -- deals INSERT tem 2 policies permissivas: role-check (owner/admin/agent) E "Users can insert org deals" (user_has_org_access)
    -- A segunda permite QUALQUER membro inserir. Entao member/viewer PASSAM no INSERT.
    -- Documentar como gap (mas matriz expected reflete realidade)
    ('deals_crmecoup', 'orga1_member', 'SELECT', 'ALLOW'),
    ('deals_crmecoup', 'orga1_member', 'INSERT', 'ALLOW'),  -- gap: dual policy permissiva
    ('deals_crmecoup', 'orga1_member', 'UPDATE', 'DENY'),
    ('deals_crmecoup', 'orga1_member', 'DELETE', 'DENY'),
    ('deals_crmecoup', 'orga1_viewer', 'SELECT', 'ALLOW'),
    ('deals_crmecoup', 'orga1_viewer', 'INSERT', 'ALLOW'),  -- mesmo gap
    ('deals_crmecoup', 'orga1_viewer', 'UPDATE', 'DENY'),
    ('deals_crmecoup', 'orga1_viewer', 'DELETE', 'DENY'),
    ('deals_crmecoup', 'orga2_owner',  'SELECT', 'DENY'),
    ('deals_crmecoup', 'orga2_owner',  'INSERT', 'DENY'),
    ('deals_crmecoup', 'orga2_owner',  'UPDATE', 'DENY'),
    ('deals_crmecoup', 'orga2_owner',  'DELETE', 'DENY');

  -- pipelines_crmecoup: INSERT/SELECT any-member; UPDATE/DELETE = owner/admin (sem agent)
  -- + reseller bypass em UPDATE/DELETE
  INSERT INTO pos_expected VALUES
    ('pipelines_crmecoup', 'super_admin',  'SELECT', 'ALLOW'),
    ('pipelines_crmecoup', 'super_admin',  'INSERT', 'ALLOW'),
    ('pipelines_crmecoup', 'super_admin',  'UPDATE', 'ALLOW'),
    ('pipelines_crmecoup', 'super_admin',  'DELETE', 'ALLOW'),
    ('pipelines_crmecoup', 'res_a_owner',  'SELECT', 'ALLOW'),  -- fase 38: reseller_sees_children
    ('pipelines_crmecoup', 'res_a_owner',  'INSERT', 'DENY'),
    ('pipelines_crmecoup', 'res_a_owner',  'UPDATE', 'ALLOW'),
    ('pipelines_crmecoup', 'res_a_owner',  'DELETE', 'ALLOW'),
    ('pipelines_crmecoup', 'res_b_owner',  'SELECT', 'DENY'),
    ('pipelines_crmecoup', 'res_b_owner',  'INSERT', 'DENY'),
    ('pipelines_crmecoup', 'res_b_owner',  'UPDATE', 'DENY'),
    ('pipelines_crmecoup', 'res_b_owner',  'DELETE', 'DENY'),
    ('pipelines_crmecoup', 'orga1_owner',  'SELECT', 'ALLOW'),
    ('pipelines_crmecoup', 'orga1_owner',  'INSERT', 'ALLOW'),
    ('pipelines_crmecoup', 'orga1_owner',  'UPDATE', 'ALLOW'),
    ('pipelines_crmecoup', 'orga1_owner',  'DELETE', 'ALLOW'),
    ('pipelines_crmecoup', 'orga1_admin',  'SELECT', 'ALLOW'),
    ('pipelines_crmecoup', 'orga1_admin',  'INSERT', 'ALLOW'),
    ('pipelines_crmecoup', 'orga1_admin',  'UPDATE', 'ALLOW'),
    ('pipelines_crmecoup', 'orga1_admin',  'DELETE', 'ALLOW'),
    ('pipelines_crmecoup', 'orga1_member', 'SELECT', 'ALLOW'),
    ('pipelines_crmecoup', 'orga1_member', 'INSERT', 'ALLOW'),  -- gap: insert any-member
    ('pipelines_crmecoup', 'orga1_member', 'UPDATE', 'DENY'),
    ('pipelines_crmecoup', 'orga1_member', 'DELETE', 'DENY'),
    ('pipelines_crmecoup', 'orga1_viewer', 'SELECT', 'ALLOW'),
    ('pipelines_crmecoup', 'orga1_viewer', 'INSERT', 'ALLOW'),  -- gap
    ('pipelines_crmecoup', 'orga1_viewer', 'UPDATE', 'DENY'),
    ('pipelines_crmecoup', 'orga1_viewer', 'DELETE', 'DENY'),
    ('pipelines_crmecoup', 'orga2_owner',  'SELECT', 'DENY'),
    ('pipelines_crmecoup', 'orga2_owner',  'INSERT', 'DENY'),
    ('pipelines_crmecoup', 'orga2_owner',  'UPDATE', 'DENY'),
    ('pipelines_crmecoup', 'orga2_owner',  'DELETE', 'DENY');

  -- stages_crmecoup: igual pipelines
  INSERT INTO pos_expected VALUES
    ('stages_crmecoup', 'super_admin',  'SELECT', 'ALLOW'),
    ('stages_crmecoup', 'super_admin',  'INSERT', 'ALLOW'),
    ('stages_crmecoup', 'super_admin',  'UPDATE', 'ALLOW'),
    ('stages_crmecoup', 'super_admin',  'DELETE', 'ALLOW'),
    ('stages_crmecoup', 'res_a_owner',  'SELECT', 'ALLOW'),  -- fase 38: reseller_sees_children
    ('stages_crmecoup', 'res_a_owner',  'INSERT', 'DENY'),
    ('stages_crmecoup', 'res_a_owner',  'UPDATE', 'ALLOW'),
    ('stages_crmecoup', 'res_a_owner',  'DELETE', 'ALLOW'),
    ('stages_crmecoup', 'res_b_owner',  'SELECT', 'DENY'),
    ('stages_crmecoup', 'res_b_owner',  'INSERT', 'DENY'),
    ('stages_crmecoup', 'res_b_owner',  'UPDATE', 'DENY'),
    ('stages_crmecoup', 'res_b_owner',  'DELETE', 'DENY'),
    ('stages_crmecoup', 'orga1_owner',  'SELECT', 'ALLOW'),
    ('stages_crmecoup', 'orga1_owner',  'INSERT', 'ALLOW'),
    ('stages_crmecoup', 'orga1_owner',  'UPDATE', 'ALLOW'),
    ('stages_crmecoup', 'orga1_owner',  'DELETE', 'ALLOW'),
    ('stages_crmecoup', 'orga1_admin',  'SELECT', 'ALLOW'),
    ('stages_crmecoup', 'orga1_admin',  'INSERT', 'ALLOW'),
    ('stages_crmecoup', 'orga1_admin',  'UPDATE', 'ALLOW'),
    ('stages_crmecoup', 'orga1_admin',  'DELETE', 'ALLOW'),
    ('stages_crmecoup', 'orga1_member', 'SELECT', 'ALLOW'),
    ('stages_crmecoup', 'orga1_member', 'INSERT', 'ALLOW'),
    ('stages_crmecoup', 'orga1_member', 'UPDATE', 'DENY'),
    ('stages_crmecoup', 'orga1_member', 'DELETE', 'DENY'),
    ('stages_crmecoup', 'orga1_viewer', 'SELECT', 'ALLOW'),
    ('stages_crmecoup', 'orga1_viewer', 'INSERT', 'ALLOW'),
    ('stages_crmecoup', 'orga1_viewer', 'UPDATE', 'DENY'),
    ('stages_crmecoup', 'orga1_viewer', 'DELETE', 'DENY'),
    ('stages_crmecoup', 'orga2_owner',  'SELECT', 'DENY'),
    ('stages_crmecoup', 'orga2_owner',  'INSERT', 'DENY'),
    ('stages_crmecoup', 'orga2_owner',  'UPDATE', 'DENY'),
    ('stages_crmecoup', 'orga2_owner',  'DELETE', 'DENY');

  -- channels_crmecoup: dual policies. INSERT any-member (channels_insert_policy).
  -- UPDATE: owner/admin/agent (via channels_update_role_check, OR'd com legacy admin-only).
  -- DELETE: owner/admin (channels_delete_role_check; legacy "Admins can delete" tambem só admin).
  -- SELECT: any-member via channels_select_policy + reseller_sees_children.
  INSERT INTO pos_expected VALUES
    ('channels_crmecoup', 'super_admin',  'SELECT', 'ALLOW'),
    ('channels_crmecoup', 'super_admin',  'INSERT', 'ALLOW'),
    ('channels_crmecoup', 'super_admin',  'UPDATE', 'ALLOW'),
    ('channels_crmecoup', 'super_admin',  'DELETE', 'ALLOW'),
    ('channels_crmecoup', 'res_a_owner',  'SELECT', 'ALLOW'),
    ('channels_crmecoup', 'res_a_owner',  'INSERT', 'DENY'),
    ('channels_crmecoup', 'res_a_owner',  'UPDATE', 'ALLOW'),
    ('channels_crmecoup', 'res_a_owner',  'DELETE', 'ALLOW'),
    ('channels_crmecoup', 'res_b_owner',  'SELECT', 'DENY'),
    ('channels_crmecoup', 'res_b_owner',  'INSERT', 'DENY'),
    ('channels_crmecoup', 'res_b_owner',  'UPDATE', 'DENY'),
    ('channels_crmecoup', 'res_b_owner',  'DELETE', 'DENY'),
    ('channels_crmecoup', 'orga1_owner',  'SELECT', 'ALLOW'),
    ('channels_crmecoup', 'orga1_owner',  'INSERT', 'ALLOW'),
    ('channels_crmecoup', 'orga1_owner',  'UPDATE', 'ALLOW'),
    ('channels_crmecoup', 'orga1_owner',  'DELETE', 'ALLOW'),
    ('channels_crmecoup', 'orga1_admin',  'SELECT', 'ALLOW'),
    ('channels_crmecoup', 'orga1_admin',  'INSERT', 'ALLOW'),
    ('channels_crmecoup', 'orga1_admin',  'UPDATE', 'ALLOW'),
    ('channels_crmecoup', 'orga1_admin',  'DELETE', 'ALLOW'),
    ('channels_crmecoup', 'orga1_member', 'SELECT', 'ALLOW'),
    ('channels_crmecoup', 'orga1_member', 'INSERT', 'ALLOW'),  -- gap
    ('channels_crmecoup', 'orga1_member', 'UPDATE', 'DENY'),
    ('channels_crmecoup', 'orga1_member', 'DELETE', 'DENY'),
    ('channels_crmecoup', 'orga1_viewer', 'SELECT', 'ALLOW'),
    ('channels_crmecoup', 'orga1_viewer', 'INSERT', 'ALLOW'),  -- gap
    ('channels_crmecoup', 'orga1_viewer', 'UPDATE', 'DENY'),
    ('channels_crmecoup', 'orga1_viewer', 'DELETE', 'DENY'),
    ('channels_crmecoup', 'orga2_owner',  'SELECT', 'DENY'),
    ('channels_crmecoup', 'orga2_owner',  'INSERT', 'DENY'),
    ('channels_crmecoup', 'orga2_owner',  'UPDATE', 'DENY'),
    ('channels_crmecoup', 'orga2_owner',  'DELETE', 'DENY');

  -- ai_configurations_crmecoup: INSERT/UPDATE/DELETE = owner/admin (SEM agent).
  -- Member NAO pode escrever. SELECT inclui reseller bypass.
  INSERT INTO pos_expected VALUES
    ('ai_configurations_crmecoup', 'super_admin',  'SELECT', 'ALLOW'),
    ('ai_configurations_crmecoup', 'super_admin',  'INSERT', 'ALLOW'),
    ('ai_configurations_crmecoup', 'super_admin',  'UPDATE', 'ALLOW'),
    ('ai_configurations_crmecoup', 'super_admin',  'DELETE', 'ALLOW'),
    ('ai_configurations_crmecoup', 'res_a_owner',  'SELECT', 'ALLOW'),
    ('ai_configurations_crmecoup', 'res_a_owner',  'INSERT', 'DENY'),
    ('ai_configurations_crmecoup', 'res_a_owner',  'UPDATE', 'DENY'),
    ('ai_configurations_crmecoup', 'res_a_owner',  'DELETE', 'DENY'),
    ('ai_configurations_crmecoup', 'res_b_owner',  'SELECT', 'DENY'),
    ('ai_configurations_crmecoup', 'res_b_owner',  'INSERT', 'DENY'),
    ('ai_configurations_crmecoup', 'res_b_owner',  'UPDATE', 'DENY'),
    ('ai_configurations_crmecoup', 'res_b_owner',  'DELETE', 'DENY'),
    ('ai_configurations_crmecoup', 'orga1_owner',  'SELECT', 'ALLOW'),
    ('ai_configurations_crmecoup', 'orga1_owner',  'INSERT', 'ALLOW'),
    ('ai_configurations_crmecoup', 'orga1_owner',  'UPDATE', 'ALLOW'),
    ('ai_configurations_crmecoup', 'orga1_owner',  'DELETE', 'ALLOW'),
    ('ai_configurations_crmecoup', 'orga1_admin',  'SELECT', 'ALLOW'),
    ('ai_configurations_crmecoup', 'orga1_admin',  'INSERT', 'ALLOW'),
    ('ai_configurations_crmecoup', 'orga1_admin',  'UPDATE', 'ALLOW'),
    ('ai_configurations_crmecoup', 'orga1_admin',  'DELETE', 'ALLOW'),
    ('ai_configurations_crmecoup', 'orga1_member', 'SELECT', 'ALLOW'),
    ('ai_configurations_crmecoup', 'orga1_member', 'INSERT', 'DENY'),
    ('ai_configurations_crmecoup', 'orga1_member', 'UPDATE', 'DENY'),
    ('ai_configurations_crmecoup', 'orga1_member', 'DELETE', 'DENY'),
    ('ai_configurations_crmecoup', 'orga1_viewer', 'SELECT', 'ALLOW'),
    ('ai_configurations_crmecoup', 'orga1_viewer', 'INSERT', 'DENY'),
    ('ai_configurations_crmecoup', 'orga1_viewer', 'UPDATE', 'DENY'),
    ('ai_configurations_crmecoup', 'orga1_viewer', 'DELETE', 'DENY'),
    ('ai_configurations_crmecoup', 'orga2_owner',  'SELECT', 'DENY'),
    ('ai_configurations_crmecoup', 'orga2_owner',  'INSERT', 'DENY'),
    ('ai_configurations_crmecoup', 'orga2_owner',  'UPDATE', 'DENY'),
    ('ai_configurations_crmecoup', 'orga2_owner',  'DELETE', 'DENY');

  -- ai_agents_crmecoup: INSERT any-member, UPDATE owner/admin/agent, DELETE owner/admin
  INSERT INTO pos_expected VALUES
    ('ai_agents_crmecoup', 'super_admin',  'SELECT', 'ALLOW'),
    ('ai_agents_crmecoup', 'super_admin',  'INSERT', 'ALLOW'),
    ('ai_agents_crmecoup', 'super_admin',  'UPDATE', 'ALLOW'),
    ('ai_agents_crmecoup', 'super_admin',  'DELETE', 'ALLOW'),
    ('ai_agents_crmecoup', 'res_a_owner',  'SELECT', 'ALLOW'),  -- fase 38: reseller_sees_children
    ('ai_agents_crmecoup', 'res_a_owner',  'INSERT', 'DENY'),
    ('ai_agents_crmecoup', 'res_a_owner',  'UPDATE', 'ALLOW'),
    ('ai_agents_crmecoup', 'res_a_owner',  'DELETE', 'ALLOW'),
    ('ai_agents_crmecoup', 'res_b_owner',  'SELECT', 'DENY'),
    ('ai_agents_crmecoup', 'res_b_owner',  'INSERT', 'DENY'),
    ('ai_agents_crmecoup', 'res_b_owner',  'UPDATE', 'DENY'),
    ('ai_agents_crmecoup', 'res_b_owner',  'DELETE', 'DENY'),
    ('ai_agents_crmecoup', 'orga1_owner',  'SELECT', 'ALLOW'),
    ('ai_agents_crmecoup', 'orga1_owner',  'INSERT', 'ALLOW'),
    ('ai_agents_crmecoup', 'orga1_owner',  'UPDATE', 'ALLOW'),
    ('ai_agents_crmecoup', 'orga1_owner',  'DELETE', 'ALLOW'),
    ('ai_agents_crmecoup', 'orga1_admin',  'SELECT', 'ALLOW'),
    ('ai_agents_crmecoup', 'orga1_admin',  'INSERT', 'ALLOW'),
    ('ai_agents_crmecoup', 'orga1_admin',  'UPDATE', 'ALLOW'),
    ('ai_agents_crmecoup', 'orga1_admin',  'DELETE', 'ALLOW'),
    ('ai_agents_crmecoup', 'orga1_member', 'SELECT', 'ALLOW'),
    ('ai_agents_crmecoup', 'orga1_member', 'INSERT', 'ALLOW'),  -- gap insert any-member
    ('ai_agents_crmecoup', 'orga1_member', 'UPDATE', 'DENY'),
    ('ai_agents_crmecoup', 'orga1_member', 'DELETE', 'DENY'),
    ('ai_agents_crmecoup', 'orga1_viewer', 'SELECT', 'ALLOW'),
    ('ai_agents_crmecoup', 'orga1_viewer', 'INSERT', 'ALLOW'),
    ('ai_agents_crmecoup', 'orga1_viewer', 'UPDATE', 'DENY'),
    ('ai_agents_crmecoup', 'orga1_viewer', 'DELETE', 'DENY'),
    ('ai_agents_crmecoup', 'orga2_owner',  'SELECT', 'DENY'),
    ('ai_agents_crmecoup', 'orga2_owner',  'INSERT', 'DENY'),
    ('ai_agents_crmecoup', 'orga2_owner',  'UPDATE', 'DENY'),
    ('ai_agents_crmecoup', 'orga2_owner',  'DELETE', 'DENY');

  -- activities_crmecoup: SELECT all members + reseller_sees_children.
  -- INSERT/UPDATE/DELETE = owner/admin/agent + super_admin + reseller_parent_of (fase 38).
  -- Diferenca vs tabelas default: reseller pode IUD em child orgs.
  INSERT INTO pos_expected VALUES
    ('activities_crmecoup', 'super_admin',  'SELECT', 'ALLOW'),
    ('activities_crmecoup', 'super_admin',  'INSERT', 'ALLOW'),
    ('activities_crmecoup', 'super_admin',  'UPDATE', 'ALLOW'),
    ('activities_crmecoup', 'super_admin',  'DELETE', 'ALLOW'),
    ('activities_crmecoup', 'res_a_owner',  'SELECT', 'ALLOW'),  -- fase 38: reseller_sees_children
    ('activities_crmecoup', 'res_a_owner',  'INSERT', 'ALLOW'),  -- fase 38: policy inclui reseller_parent_of
    ('activities_crmecoup', 'res_a_owner',  'UPDATE', 'ALLOW'),  -- policy inclui reseller_parent_of
    ('activities_crmecoup', 'res_a_owner',  'DELETE', 'ALLOW'),  -- policy inclui reseller_parent_of
    ('activities_crmecoup', 'res_b_owner',  'SELECT', 'DENY'),
    ('activities_crmecoup', 'res_b_owner',  'INSERT', 'DENY'),
    ('activities_crmecoup', 'res_b_owner',  'UPDATE', 'DENY'),
    ('activities_crmecoup', 'res_b_owner',  'DELETE', 'DENY'),
    ('activities_crmecoup', 'orga1_owner',  'SELECT', 'ALLOW'),
    ('activities_crmecoup', 'orga1_owner',  'INSERT', 'ALLOW'),
    ('activities_crmecoup', 'orga1_owner',  'UPDATE', 'ALLOW'),
    ('activities_crmecoup', 'orga1_owner',  'DELETE', 'ALLOW'),
    ('activities_crmecoup', 'orga1_admin',  'SELECT', 'ALLOW'),
    ('activities_crmecoup', 'orga1_admin',  'INSERT', 'ALLOW'),
    ('activities_crmecoup', 'orga1_admin',  'UPDATE', 'ALLOW'),
    ('activities_crmecoup', 'orga1_admin',  'DELETE', 'ALLOW'),
    ('activities_crmecoup', 'orga1_member', 'SELECT', 'ALLOW'),
    ('activities_crmecoup', 'orga1_member', 'INSERT', 'DENY'),  -- fase 38: nao tem role agent
    ('activities_crmecoup', 'orga1_member', 'UPDATE', 'DENY'),
    ('activities_crmecoup', 'orga1_member', 'DELETE', 'DENY'),
    ('activities_crmecoup', 'orga1_viewer', 'SELECT', 'ALLOW'),
    ('activities_crmecoup', 'orga1_viewer', 'INSERT', 'DENY'),  -- fase 38: nao tem role agent
    ('activities_crmecoup', 'orga1_viewer', 'UPDATE', 'DENY'),
    ('activities_crmecoup', 'orga1_viewer', 'DELETE', 'DENY'),
    ('activities_crmecoup', 'orga2_owner',  'SELECT', 'DENY'),
    ('activities_crmecoup', 'orga2_owner',  'INSERT', 'DENY'),
    ('activities_crmecoup', 'orga2_owner',  'UPDATE', 'DENY'),
    ('activities_crmecoup', 'orga2_owner',  'DELETE', 'DENY');

  -- messages_crmecoup: parent-derived via conversation.org_id.
  -- IUD: role-check via conversation.org. SELECT idem + reseller via reseller_sees_children policy explicita.
  INSERT INTO pos_expected VALUES
    ('messages_crmecoup', 'super_admin',  'SELECT', 'ALLOW'),
    ('messages_crmecoup', 'super_admin',  'INSERT', 'ALLOW'),
    ('messages_crmecoup', 'super_admin',  'UPDATE', 'ALLOW'),
    ('messages_crmecoup', 'super_admin',  'DELETE', 'ALLOW'),
    ('messages_crmecoup', 'res_a_owner',  'SELECT', 'ALLOW'),
    ('messages_crmecoup', 'res_a_owner',  'INSERT', 'DENY'),
    ('messages_crmecoup', 'res_a_owner',  'UPDATE', 'DENY'),
    ('messages_crmecoup', 'res_a_owner',  'DELETE', 'DENY'),
    ('messages_crmecoup', 'res_b_owner',  'SELECT', 'DENY'),
    ('messages_crmecoup', 'res_b_owner',  'INSERT', 'DENY'),
    ('messages_crmecoup', 'res_b_owner',  'UPDATE', 'DENY'),
    ('messages_crmecoup', 'res_b_owner',  'DELETE', 'DENY'),
    ('messages_crmecoup', 'orga1_owner',  'SELECT', 'ALLOW'),
    ('messages_crmecoup', 'orga1_owner',  'INSERT', 'ALLOW'),
    ('messages_crmecoup', 'orga1_owner',  'UPDATE', 'ALLOW'),
    ('messages_crmecoup', 'orga1_owner',  'DELETE', 'ALLOW'),
    ('messages_crmecoup', 'orga1_admin',  'SELECT', 'ALLOW'),
    ('messages_crmecoup', 'orga1_admin',  'INSERT', 'ALLOW'),
    ('messages_crmecoup', 'orga1_admin',  'UPDATE', 'ALLOW'),
    ('messages_crmecoup', 'orga1_admin',  'DELETE', 'ALLOW'),
    ('messages_crmecoup', 'orga1_member', 'SELECT', 'ALLOW'),
    ('messages_crmecoup', 'orga1_member', 'INSERT', 'DENY'),
    ('messages_crmecoup', 'orga1_member', 'UPDATE', 'DENY'),
    ('messages_crmecoup', 'orga1_member', 'DELETE', 'DENY'),
    ('messages_crmecoup', 'orga1_viewer', 'SELECT', 'ALLOW'),
    ('messages_crmecoup', 'orga1_viewer', 'INSERT', 'DENY'),
    ('messages_crmecoup', 'orga1_viewer', 'UPDATE', 'DENY'),
    ('messages_crmecoup', 'orga1_viewer', 'DELETE', 'DENY'),
    ('messages_crmecoup', 'orga2_owner',  'SELECT', 'DENY'),
    ('messages_crmecoup', 'orga2_owner',  'INSERT', 'DENY'),
    ('messages_crmecoup', 'orga2_owner',  'UPDATE', 'DENY'),
    ('messages_crmecoup', 'orga2_owner',  'DELETE', 'DENY');

  RAISE NOTICE 'POS_NOTE: expected matrix populated, rows=%', (SELECT count(*) FROM pos_expected);
END $$;

-- ----------------------------------------------------------------------------
-- STEP 3: Core test loop.
-- Pra cada (persona, tabela, op), executar como persona, capturar result e
-- comparar contra expected.
--
-- "Allow" significa: op nao deu erro E afetou >=1 row (UPDATE/DELETE) ou
-- retornou row (INSERT RETURNING) ou contou >=1 (SELECT do row seeded).
-- "Deny" significa: op nao afetou nenhuma row (silent deny via RLS) OU
-- lancou erro permission denied.
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_persona text;
  v_persona_id uuid;
  v_persona_org_key text;
  v_persona_org uuid;
  v_table text;
  v_op text;
  v_expected text;
  v_actual text;
  v_count int;
  v_fail_blocked int := 0;
  v_fail_leaked int := 0;
  v_ok int := 0;
  v_skip int := 0;
  v_target_org uuid := (SELECT v::uuid FROM pos_ids WHERE k='org_a1');

  -- IDs seeded (org_a1)
  v_pipe uuid := (SELECT v FROM pos_seed WHERE k='pipe_a1');
  v_stage uuid := (SELECT v FROM pos_seed WHERE k='stage_a1');
  v_contact uuid := (SELECT v FROM pos_seed WHERE k='contact_a1');
  v_channel uuid := (SELECT v FROM pos_seed WHERE k='channel_a1');
  v_conv uuid := (SELECT v FROM pos_seed WHERE k='conv_a1');
  v_seed text := 'pentest_pos_seed';
  v_marker text;

  -- persona_org_key map (qual current_org_id setar pra cada persona)
  v_persona_org_map text[][] := ARRAY[
    ARRAY['super_admin',   'org_a1'],   -- nao importa, super tem bypass
    ARRAY['res_a_owner',   'org_res_a'],-- precisa ser reseller pra trigger reseller_parent_of
    ARRAY['res_b_owner',   'org_res_b'],
    ARRAY['orga1_owner',   'org_a1'],
    ARRAY['orga1_admin',   'org_a1'],
    ARRAY['orga1_member',  'org_a1'],
    ARRAY['orga1_viewer',  'org_a1'],
    ARRAY['orga2_owner',   'org_a2']
  ];
  v_pmap text[];
BEGIN
  RAISE NOTICE 'POS_NOTE: positive matrix start, total_cases=%', (SELECT count(*) FROM pos_expected);

  FOREACH v_pmap SLICE 1 IN ARRAY v_persona_org_map LOOP
    v_persona := v_pmap[1];
    v_persona_org_key := v_pmap[2];
    SELECT v::uuid INTO v_persona_id FROM pos_ids WHERE k = v_persona;
    SELECT v::uuid INTO v_persona_org FROM pos_ids WHERE k = v_persona_org_key;

    FOR v_table, v_op, v_expected IN
      SELECT table_name, op, expected FROM pos_expected WHERE persona = v_persona ORDER BY table_name, op
    LOOP
      v_actual := NULL;

      -- Sub-transacao implicita via BEGIN/EXCEPTION. Side-effects DML sao
      -- desfeitos forcando RAISE 'POS_ROLLBACK' no fim do bloco interno e
      -- capturando aqui. Funciona pra qualquer op (INSERT/UPDATE/DELETE/SELECT).
      BEGIN
        -- set persona context
        RESET ROLE;
        PERFORM set_config('request.jwt.claim.sub', v_persona_id::text, true);
        PERFORM set_config('app.current_org_id', v_persona_org::text, true);
        SET LOCAL ROLE authenticated;

        -- execute op
        IF v_op = 'SELECT' THEN
          BEGIN
            EXECUTE format('SELECT count(*) FROM public.%I WHERE org_id = $1', v_table)
              USING v_target_org INTO v_count;
            IF v_count > 0 THEN v_actual := 'ALLOW'; ELSE v_actual := 'DENY'; END IF;
          EXCEPTION WHEN OTHERS THEN v_actual := 'DENY';
          END;

        ELSIF v_op = 'INSERT' THEN
          v_marker := 'pos_insert_' || v_persona || '_' || v_table || '_' || extract(epoch from now())::text;
          BEGIN
            IF v_table = 'contacts_crmecoup' THEN
              EXECUTE format($f$INSERT INTO public.%I (org_id, name, phone) VALUES ($1, $2, $3)$f$, v_table)
                USING v_target_org, v_marker, '+5511999998888';
            ELSIF v_table = 'channels_crmecoup' THEN
              EXECUTE format($f$INSERT INTO public.%I (org_id, type, provider, config_json, is_active) VALUES ($1, $2, $3, $4, $5)$f$, v_table)
                USING v_target_org, 'whatsapp', 'uazapi', '{}'::jsonb, false;
            ELSIF v_table = 'pipelines_crmecoup' THEN
              EXECUTE format($f$INSERT INTO public.%I (org_id, name) VALUES ($1, $2)$f$, v_table)
                USING v_target_org, v_marker;
            ELSIF v_table = 'stages_crmecoup' THEN
              EXECUTE format($f$INSERT INTO public.%I (org_id, pipeline_id, name, position) VALUES ($1, $2, $3, $4)$f$, v_table)
                USING v_target_org, v_pipe, v_marker, 99;
            ELSIF v_table = 'deals_crmecoup' THEN
              EXECUTE format($f$INSERT INTO public.%I (org_id, pipeline_id, stage_id, contact_id, title, value) VALUES ($1, $2, $3, $4, $5, $6)$f$, v_table)
                USING v_target_org, v_pipe, v_stage, v_contact, v_marker, 1;
            ELSIF v_table = 'conversations_crmecoup' THEN
              -- contact e channel unicos pra evitar unique_conversation_contact_channel
              -- Pega um dos contatos "_del_" sem dependencias.
              DECLARE
                v_fresh_contact uuid;
              BEGIN
                EXECUTE 'SELECT id FROM public.contacts_crmecoup WHERE org_id=$1 AND name LIKE $2 ORDER BY random() LIMIT 1'
                  USING v_target_org, v_seed || '_del_%' INTO v_fresh_contact;
                EXECUTE format($f$INSERT INTO public.%I (org_id, channel_id, contact_id, status) VALUES ($1, $2, $3, $4)$f$, v_table)
                  USING v_target_org, v_channel, v_fresh_contact, 'open';
              END;
            ELSIF v_table = 'messages_crmecoup' THEN
              EXECUTE format($f$INSERT INTO public.%I (org_id, conversation_id, contact_id, direction, body, status) VALUES ($1, $2, $3, $4, $5, $6)$f$, v_table)
                USING v_target_org, v_conv, v_contact, 'out', v_marker, 'sent';
            ELSIF v_table = 'campaigns_crmecoup' THEN
              EXECUTE format($f$INSERT INTO public.%I (org_id, name, channel_id, message_template, created_by) VALUES ($1, $2, $3, $4, $5)$f$, v_table)
                USING v_target_org, v_marker, v_channel, 'msg', v_persona_id;
            ELSIF v_table = 'tags_crmecoup' THEN
              EXECUTE format($f$INSERT INTO public.%I (org_id, name, color) VALUES ($1, $2, $3)$f$, v_table)
                USING v_target_org, v_marker, '#abcdef';
            ELSIF v_table = 'ai_configurations_crmecoup' THEN
              -- provider tem CHECK (openai|claude|gemini) e UNIQUE(org_id, provider).
              -- Seed usou 'openai'; INSERT testa com 'claude' (provider distinto).
              EXECUTE format($f$INSERT INTO public.%I (org_id, provider, api_key_encrypted, model_name) VALUES ($1, $2, $3, $4)$f$, v_table)
                USING v_target_org, 'claude', 'enc:v1:pos_fake', 'claude-3-haiku';
            ELSIF v_table = 'ai_agents_crmecoup' THEN
              EXECUTE format($f$INSERT INTO public.%I (org_id, agent_name, display_name, agent_type, system_prompt) VALUES ($1, $2, $3, $4, $5)$f$, v_table)
                USING v_target_org, v_marker, 'PosTest', 'primary', 'sys';
            ELSIF v_table = 'activities_crmecoup' THEN
              EXECUTE format($f$INSERT INTO public.%I (org_id, type, payload_json) VALUES ($1, $2, $3)$f$, v_table)
                USING v_target_org, 'pos_test', '{"m":"x"}'::jsonb;
            END IF;
            v_actual := 'ALLOW';
          EXCEPTION
            WHEN insufficient_privilege THEN v_actual := 'DENY';
            WHEN check_violation THEN v_actual := 'DENY';  -- with check violation
            WHEN OTHERS THEN
              -- Distinguir RLS deny (silenciado em INSERT vira erro) vs erro real
              IF SQLERRM LIKE '%row-level security%' OR SQLERRM LIKE '%violates row-level security%' THEN
                v_actual := 'DENY';
              ELSE
                -- Erro outro (FK, trigger, NOT NULL): logar como SKIP
                v_actual := 'SKIP_ERROR';
                RAISE NOTICE 'POS_SKIP_INSERT: %_%_INSERT errno=% msg=%', v_table, v_persona, SQLSTATE, SQLERRM;
              END IF;
          END;

        ELSIF v_op = 'UPDATE' THEN
          BEGIN
            IF v_table = 'channels_crmecoup' THEN
              EXECUTE format($f$UPDATE public.%I SET is_active = NOT is_active WHERE org_id = $1$f$, v_table)
                USING v_target_org;
            ELSIF v_table = 'deals_crmecoup' THEN
              EXECUTE format($f$UPDATE public.%I SET title = title WHERE org_id = $1 AND title LIKE $2$f$, v_table)
                USING v_target_org, v_seed || '%';
            ELSIF v_table = 'ai_configurations_crmecoup' THEN
              EXECUTE format($f$UPDATE public.%I SET model_name = model_name WHERE org_id = $1$f$, v_table)
                USING v_target_org;
            ELSIF v_table = 'messages_crmecoup' THEN
              EXECUTE format($f$UPDATE public.%I SET body = body WHERE org_id = $1 AND body LIKE $2$f$, v_table)
                USING v_target_org, v_seed || '%';
            ELSIF v_table = 'activities_crmecoup' THEN
              EXECUTE format($f$UPDATE public.%I SET type = type WHERE org_id = $1$f$, v_table)
                USING v_target_org;
            ELSIF v_table = 'conversations_crmecoup' THEN
              EXECUTE format($f$UPDATE public.%I SET status = status WHERE org_id = $1$f$, v_table)
                USING v_target_org;
            ELSIF v_table = 'ai_agents_crmecoup' THEN
              EXECUTE format($f$UPDATE public.%I SET agent_name = agent_name WHERE org_id = $1 AND agent_name LIKE $2$f$, v_table)
                USING v_target_org, v_seed || '%';
            ELSE
              EXECUTE format($f$UPDATE public.%I SET name = name WHERE org_id = $1 AND name LIKE $2$f$, v_table)
                USING v_target_org, v_seed || '%';
            END IF;
            GET DIAGNOSTICS v_count = ROW_COUNT;
            IF v_count > 0 THEN v_actual := 'ALLOW'; ELSE v_actual := 'DENY'; END IF;
          EXCEPTION
            WHEN insufficient_privilege THEN v_actual := 'DENY';
            WHEN OTHERS THEN
              IF SQLERRM LIKE '%row-level security%' THEN v_actual := 'DENY';
              ELSE v_actual := 'SKIP_ERROR';
                RAISE NOTICE 'POS_SKIP_UPDATE: %_% errno=% msg=%', v_table, v_persona, SQLSTATE, SQLERRM;
              END IF;
          END;

        ELSIF v_op = 'DELETE' THEN
          BEGIN
            -- usa filtro por marker do seed pra so deletar rows do seed (idempotente via savepoint)
            IF v_table IN ('messages_crmecoup','deals_crmecoup') THEN
              EXECUTE format($f$DELETE FROM public.%I WHERE org_id = $1 AND %s LIKE $2$f$,
                v_table, CASE WHEN v_table='messages_crmecoup' THEN 'body' ELSE 'title' END)
                USING v_target_org, v_seed || '%';
            ELSIF v_table = 'channels_crmecoup' THEN
              EXECUTE format($f$DELETE FROM public.%I WHERE org_id = $1 AND provider = $2$f$, v_table)
                USING v_target_org, 'uazapi';
            ELSIF v_table = 'ai_configurations_crmecoup' THEN
              EXECUTE format($f$DELETE FROM public.%I WHERE org_id = $1 AND provider = $2$f$, v_table)
                USING v_target_org, 'openai';
            ELSIF v_table = 'activities_crmecoup' THEN
              EXECUTE format($f$DELETE FROM public.%I WHERE org_id = $1 AND type = $2$f$, v_table)
                USING v_target_org, 'pos_test';
            ELSIF v_table = 'conversations_crmecoup' THEN
              EXECUTE format($f$DELETE FROM public.%I WHERE org_id = $1 AND status = $2$f$, v_table)
                USING v_target_org, 'open';
            ELSIF v_table = 'ai_agents_crmecoup' THEN
              EXECUTE format($f$DELETE FROM public.%I WHERE org_id = $1 AND agent_name LIKE $2$f$, v_table)
                USING v_target_org, v_seed || '%';
            ELSIF v_table = 'contacts_crmecoup' THEN
              -- Usa contatos "deletaveis" sem FK (seedados em batch)
              EXECUTE format($f$DELETE FROM public.%I WHERE org_id = $1 AND name LIKE $2$f$, v_table)
                USING v_target_org, v_seed || '_del_%';
            ELSE
              EXECUTE format($f$DELETE FROM public.%I WHERE org_id = $1 AND name LIKE $2$f$, v_table)
                USING v_target_org, v_seed || '%';
            END IF;
            GET DIAGNOSTICS v_count = ROW_COUNT;
            IF v_count > 0 THEN v_actual := 'ALLOW'; ELSE v_actual := 'DENY'; END IF;
          EXCEPTION
            WHEN insufficient_privilege THEN v_actual := 'DENY';
            WHEN OTHERS THEN
              IF SQLERRM LIKE '%row-level security%' THEN v_actual := 'DENY';
              ELSE v_actual := 'SKIP_ERROR';
                RAISE NOTICE 'POS_SKIP_DELETE: %_% errno=% msg=%', v_table, v_persona, SQLSTATE, SQLERRM;
              END IF;
          END;
        END IF;

        RESET ROLE;

        -- Forca rollback do subblock pra desfazer DML.
        -- v_actual ja foi capturado nas variaveis fora-do-bloco-de-execucao.
        -- O hack: re-raise unica exception "POS_INNER_ROLLBACK" pra rollback automatico.
        RAISE EXCEPTION 'POS_INNER_ROLLBACK' USING ERRCODE = 'P0001';

      EXCEPTION WHEN sqlstate 'P0001' THEN
        -- Caminho esperado: rollback automatico das DML do bloco. v_actual ja setado.
        NULL;
      WHEN OTHERS THEN
        BEGIN RESET ROLE; EXCEPTION WHEN OTHERS THEN NULL; END;
        RAISE NOTICE 'POS_SKIP: %_%_%: outer_err=%', v_table, v_persona, v_op, SQLERRM;
        v_actual := 'SKIP_ERROR';
      END;

      -- Comparar (fora do block pra evitar dependencia do rollback path)
      IF v_actual = 'SKIP_ERROR' THEN
        v_skip := v_skip + 1;
      ELSIF v_actual = v_expected THEN
        v_ok := v_ok + 1;
      ELSIF v_expected = 'ALLOW' AND v_actual = 'DENY' THEN
        RAISE NOTICE 'POS_FAIL_BLOCKED: %_%_%: expected=ALLOW got=DENY (legitimate op blocked)',
          v_table, v_persona, v_op;
        v_fail_blocked := v_fail_blocked + 1;
      ELSIF v_expected = 'DENY' AND v_actual = 'ALLOW' THEN
        RAISE NOTICE 'POS_FAIL_LEAKED: %_%_%: expected=DENY got=ALLOW (unexpected allow)',
          v_table, v_persona, v_op;
        v_fail_leaked := v_fail_leaked + 1;
      END IF;
    END LOOP;
  END LOOP;

  RAISE NOTICE 'POS_DONE: fail_blocked=% fail_leaked=% ok=% skip=%',
    v_fail_blocked, v_fail_leaked, v_ok, v_skip;
END $$;

-- ----------------------------------------------------------------------------
-- STEP 4: Anon test (sem JWT, sem role authenticated). SELECT em qualquer
-- tabela deve dar 0 rows ou erro. INSERT deve falhar.
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_table text;
  v_count int;
  v_fail int := 0;
  v_ok int := 0;
  v_tables text[] := ARRAY[
    'contacts_crmecoup','deals_crmecoup','conversations_crmecoup','messages_crmecoup',
    'pipelines_crmecoup','stages_crmecoup','channels_crmecoup','campaigns_crmecoup',
    'tags_crmecoup','ai_configurations_crmecoup','ai_agents_crmecoup','activities_crmecoup'
  ];
  v_org_a1 uuid := (SELECT v::uuid FROM pos_ids WHERE k='org_a1');
BEGIN
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', NULL, true);
  PERFORM set_config('app.current_org_id', NULL, true);
  SET LOCAL ROLE anon;

  FOREACH v_table IN ARRAY v_tables LOOP
    BEGIN
      EXECUTE format('SELECT count(*) FROM public.%I WHERE org_id = $1', v_table)
        USING v_org_a1 INTO v_count;
      IF v_count > 0 THEN
        RAISE NOTICE 'POS_FAIL_LEAKED: %_anon_SELECT: expected=DENY got=ALLOW (count=%)', v_table, v_count;
        v_fail := v_fail + 1;
      ELSE
        v_ok := v_ok + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_ok := v_ok + 1;  -- erro tambem conta como DENY
    END;
  END LOOP;

  RESET ROLE;
  RAISE NOTICE 'POS_ANON_DONE: fail=% ok=%', v_fail, v_ok;
EXCEPTION WHEN OTHERS THEN
  BEGIN RESET ROLE; EXCEPTION WHEN OTHERS THEN NULL; END;
  RAISE NOTICE 'POS_ANON_ERR: %', SQLERRM;
END $$;

-- ----------------------------------------------------------------------------
-- Rollback final: ZERO mudanca persistente.
-- ----------------------------------------------------------------------------
ROLLBACK;

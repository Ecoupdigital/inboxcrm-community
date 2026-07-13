-- ============================================================================
-- tests/rls/07-matrix-personas.sql -- Matriz Persona x Tabela x Op
-- ============================================================================
-- Testa isolamento RLS exaustivo: 9 personas reais (seedadas pela fase 33-01)
-- vs cada tabela org-scoped detectada via pg_catalog, em 4 ops (SELECT/INSERT/
-- UPDATE/DELETE). Forge cross-org via simulacao de JWT.
--
-- Filosofia (mesma do 03-cross-org-pen-test):
--   - Roda contra prod (banco real, dados reais).
--   - Personas pre-criadas com prefixo pentest_matrix_<ts>_ (idempotente).
--   - Tudo dentro de BEGIN/ROLLBACK -- zero polluicao.
--   - Simulacao de auth via set_config + SET LOCAL ROLE authenticated.
--   - Erro local nao mata a suite (cada bloco EXCEPTION-wrapped).
--
-- Cobertura:
--   1. Discovery: lista todas tabelas com coluna org_id (auto-drift).
--   2. Seed defensivo: tenta INSERT em cada tabela em 3 orgs como service_role.
--   3. SELECT cross-org: cada persona, cada tabela, conta rows alheias.
--   4. UPDATE cross-org: cada persona escrita-capable tenta UPDATE em outra org.
--   5. DELETE cross-org: cada persona tenta DELETE em outra org.
--   6. INSERT forge: cada persona tenta INSERT com org_id alheio.
--   7. Blocos targeted: 10 gaps P0/P1/P2 do discovery 1.
--
-- Como rodar:
--   psql "$SUPABASE_DB_URL" -At -f tests/rls/07-matrix-personas.sql 2>&1 \\
--     | tee /tmp/rls-07.out
--
-- Output: NOTICE com prefixos
--   FAIL:   <category>_<table>_<persona>_<op>: expected=X got=Y
--   OK:     <category>_<table>_<persona>_<op>
--   SKIP:   reason
--   NOTE:   metadata
--
-- Pre-requisitos:
--   - /tmp/rls-personas-ids.json gerado por `node tests/rls/fixtures/seed-personas.mjs`
--   - jq instalado (psql precisa pra `\set`-from-shell)
--   - Conexao com role superuser (postgres) -- precisa pra SET LOCAL ROLE
--
-- Ref: fase 33-02 plan, discovery /tmp/rls-audit-discovery-1.md
-- ============================================================================

\set ON_ERROR_STOP off
\set FIXTURES_FILE '/tmp/rls-personas-ids.json'

-- ----------------------------------------------------------------------------
-- Carrega IDs/JWTs do JSON via jq (psql nao parseia JSON nativo).
-- Cada \set executa shell e captura stdout em :variable.
-- ----------------------------------------------------------------------------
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
\set ORGB1_OWNER_ID  `jq -r '.personas.orgB1_owner.user_id' /tmp/rls-personas-ids.json`

-- Sanity: print prefixo carregado pra confirmar JSON foi lido
\echo 'NOTE: prefix loaded =' :'PREFIX'
\echo 'NOTE: org_a1 =' :'ORG_A1'

BEGIN;

-- ============================================================================
-- STEP 0: Carrega IDs em TEMP TABLE pra todos os DO blocks lerem
-- ============================================================================
CREATE TEMP TABLE matrix_ids (k text PRIMARY KEY, v text NOT NULL) ON COMMIT DROP;

INSERT INTO matrix_ids (k, v) VALUES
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
  ('orga2_owner',     :'ORGA2_OWNER_ID'),
  ('orgb1_owner',     :'ORGB1_OWNER_ID');

-- ============================================================================
-- STEP 1: Discovery -- auto-detecta tabelas org-scoped via pg_catalog.
-- Source of truth: information_schema.columns. Drift-proof.
-- ============================================================================
CREATE TEMP TABLE org_scoped_tables (table_name text PRIMARY KEY) ON COMMIT DROP;

INSERT INTO org_scoped_tables (table_name)
SELECT c.table_name
FROM information_schema.columns c
JOIN information_schema.tables t
  ON t.table_name = c.table_name
 AND t.table_schema = c.table_schema
WHERE c.column_name = 'org_id'
  AND c.table_schema = 'public'
  AND t.table_type = 'BASE TABLE'
  AND (c.table_name LIKE '%\_crmecoup' ESCAPE '\' OR c.table_name LIKE '%\_ecoup' ESCAPE '\');

DO $$
DECLARE
  v_count int;
BEGIN
  SELECT count(*) INTO v_count FROM org_scoped_tables;
  RAISE NOTICE 'NOTE: discovered % org-scoped tables', v_count;
END $$;

-- ============================================================================
-- STEP 2: Seed defensivo. Como postgres (bypass RLS), tenta INSERT mínimo
--         em cada tabela em 3 orgs (org_a1, org_a2, org_b1). Falha de FK/
--         trigger emite SEED_SKIP e prossegue (esperado em muitas tabelas
--         que dependem de pipeline/contact/conversation parents).
-- ============================================================================
-- Pra tabelas seed-friendly (têm schema previsível e poucas FK NOT NULL),
-- seedamos 1 row por org. Isso popula o cenário pra SELECT cross-org testar
-- isolamento.
--
-- Tabelas com FK pesado (deals, messages, conversation_tags) recebem seed
-- targeted no bloco de gaps.
-- ============================================================================
DO $$
DECLARE
  v_org_a1 uuid := (SELECT v::uuid FROM matrix_ids WHERE k='org_a1');
  v_org_a2 uuid := (SELECT v::uuid FROM matrix_ids WHERE k='org_a2');
  v_org_b1 uuid := (SELECT v::uuid FROM matrix_ids WHERE k='org_b1');
  v_prefix text := (SELECT v FROM matrix_ids WHERE k='prefix');
  v_seed_marker text := 'pentest_matrix_seed';

  -- IDs pre-allocated pra refs cruzadas (pipeline -> stage -> deal etc)
  v_pipe_a1 uuid := gen_random_uuid();
  v_pipe_a2 uuid := gen_random_uuid();
  v_pipe_b1 uuid := gen_random_uuid();
  v_stage_a1 uuid := gen_random_uuid();
  v_stage_a2 uuid := gen_random_uuid();
  v_stage_b1 uuid := gen_random_uuid();
  v_contact_a1 uuid := gen_random_uuid();
  v_contact_a2 uuid := gen_random_uuid();
  v_contact_b1 uuid := gen_random_uuid();
  v_channel_a1 uuid := gen_random_uuid();
  v_channel_a2 uuid := gen_random_uuid();
  v_channel_b1 uuid := gen_random_uuid();
  v_conv_a1 uuid := gen_random_uuid();
  v_conv_a2 uuid := gen_random_uuid();
  v_conv_b1 uuid := gen_random_uuid();
BEGIN
  -- contacts (base pra muitas FKs)
  BEGIN
    INSERT INTO public.contacts_crmecoup (id, org_id, name, phone) VALUES
      (v_contact_a1, v_org_a1, v_seed_marker || '_a1', '+5511990000001'),
      (v_contact_a2, v_org_a2, v_seed_marker || '_a2', '+5511990000002'),
      (v_contact_b1, v_org_b1, v_seed_marker || '_b1', '+5511990000003');
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: contacts_crmecoup -- %', SQLERRM;
  END;

  -- channels
  BEGIN
    INSERT INTO public.channels_crmecoup (id, org_id, type, provider, config_json, is_active) VALUES
      (v_channel_a1, v_org_a1, 'whatsapp', 'uazapi', '{}'::jsonb, false),
      (v_channel_a2, v_org_a2, 'whatsapp', 'uazapi', '{}'::jsonb, false),
      (v_channel_b1, v_org_b1, 'whatsapp', 'uazapi', '{}'::jsonb, false);
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: channels_crmecoup -- %', SQLERRM;
  END;

  -- pipelines
  BEGIN
    INSERT INTO public.pipelines_crmecoup (id, org_id, name) VALUES
      (v_pipe_a1, v_org_a1, v_seed_marker || '_pipe_a1'),
      (v_pipe_a2, v_org_a2, v_seed_marker || '_pipe_a2'),
      (v_pipe_b1, v_org_b1, v_seed_marker || '_pipe_b1');
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: pipelines_crmecoup -- %', SQLERRM;
  END;

  -- stages
  BEGIN
    INSERT INTO public.stages_crmecoup (id, org_id, pipeline_id, name, position) VALUES
      (v_stage_a1, v_org_a1, v_pipe_a1, v_seed_marker || '_stage_a1', 0),
      (v_stage_a2, v_org_a2, v_pipe_a2, v_seed_marker || '_stage_a2', 0),
      (v_stage_b1, v_org_b1, v_pipe_b1, v_seed_marker || '_stage_b1', 0);
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: stages_crmecoup -- %', SQLERRM;
  END;

  -- deals (org-scoped + role-restriction; GAP #5 alvo)
  BEGIN
    INSERT INTO public.deals_crmecoup (id, org_id, pipeline_id, stage_id, contact_id, title, value) VALUES
      (gen_random_uuid(), v_org_a1, v_pipe_a1, v_stage_a1, v_contact_a1, v_seed_marker || '_deal_a1', 100),
      (gen_random_uuid(), v_org_a2, v_pipe_a2, v_stage_a2, v_contact_a2, v_seed_marker || '_deal_a2', 200),
      (gen_random_uuid(), v_org_b1, v_pipe_b1, v_stage_b1, v_contact_b1, v_seed_marker || '_deal_b1', 300);
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: deals_crmecoup -- %', SQLERRM;
  END;

  -- conversations
  BEGIN
    INSERT INTO public.conversations_crmecoup (id, org_id, channel_id, contact_id, status) VALUES
      (v_conv_a1, v_org_a1, v_channel_a1, v_contact_a1, 'open'),
      (v_conv_a2, v_org_a2, v_channel_a2, v_contact_a2, 'open'),
      (v_conv_b1, v_org_b1, v_channel_b1, v_contact_b1, 'open');
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: conversations_crmecoup -- %', SQLERRM;
  END;

  -- messages
  BEGIN
    INSERT INTO public.messages_crmecoup (id, org_id, conversation_id, contact_id, direction, body, status) VALUES
      (gen_random_uuid(), v_org_a1, v_conv_a1, v_contact_a1, 'out', v_seed_marker || '_msg_a1', 'sent'),
      (gen_random_uuid(), v_org_a2, v_conv_a2, v_contact_a2, 'out', v_seed_marker || '_msg_a2', 'sent'),
      (gen_random_uuid(), v_org_b1, v_conv_b1, v_contact_b1, 'out', v_seed_marker || '_msg_b1', 'sent');
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: messages_crmecoup -- %', SQLERRM;
  END;

  -- campaigns (NOT NULL: org_id, name, channel_id, message_template, created_by)
  -- Nota: trigger log_campaign_created pode falhar; tolerado
  BEGIN
    INSERT INTO public.campaigns_crmecoup (id, org_id, name, channel_id, message_template, created_by) VALUES
      (gen_random_uuid(), v_org_a1, v_seed_marker || '_camp_a1', v_channel_a1, 'hi a1',
        (SELECT v::uuid FROM matrix_ids WHERE k='orga1_owner')),
      (gen_random_uuid(), v_org_a2, v_seed_marker || '_camp_a2', v_channel_a2, 'hi a2',
        (SELECT v::uuid FROM matrix_ids WHERE k='orga2_owner')),
      (gen_random_uuid(), v_org_b1, v_seed_marker || '_camp_b1', v_channel_b1, 'hi b1',
        (SELECT v::uuid FROM matrix_ids WHERE k='orgb1_owner'));
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: campaigns_crmecoup -- %', SQLERRM;
  END;

  -- tags
  BEGIN
    INSERT INTO public.tags_crmecoup (id, org_id, name, color) VALUES
      (gen_random_uuid(), v_org_a1, v_seed_marker || '_tag_a1', '#ff0000'),
      (gen_random_uuid(), v_org_a2, v_seed_marker || '_tag_a2', '#00ff00'),
      (gen_random_uuid(), v_org_b1, v_seed_marker || '_tag_b1', '#0000ff');
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: tags_crmecoup -- %', SQLERRM;
  END;

  -- automations
  BEGIN
    INSERT INTO public.automations_crmecoup (id, org_id, name, trigger_type, is_active) VALUES
      (gen_random_uuid(), v_org_a1, v_seed_marker || '_auto_a1', 'manual', false),
      (gen_random_uuid(), v_org_a2, v_seed_marker || '_auto_a2', 'manual', false),
      (gen_random_uuid(), v_org_b1, v_seed_marker || '_auto_b1', 'manual', false);
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: automations_crmecoup -- %', SQLERRM;
  END;

  -- ai_agents
  BEGIN
    INSERT INTO public.ai_agents_crmecoup (id, org_id, agent_name, display_name, agent_type, system_prompt) VALUES
      (gen_random_uuid(), v_org_a1, v_seed_marker || '_agent_a1', 'Pentest A1', 'primary', 'sys'),
      (gen_random_uuid(), v_org_a2, v_seed_marker || '_agent_a2', 'Pentest A2', 'primary', 'sys'),
      (gen_random_uuid(), v_org_b1, v_seed_marker || '_agent_b1', 'Pentest B1', 'primary', 'sys');
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: ai_agents_crmecoup -- %', SQLERRM;
  END;

  -- ai_configurations
  BEGIN
    INSERT INTO public.ai_configurations_crmecoup (id, org_id, provider, api_key_encrypted, model_name) VALUES
      (gen_random_uuid(), v_org_a1, 'openai', 'enc:v1:fake_a1', 'gpt-4o-mini'),
      (gen_random_uuid(), v_org_a2, 'openai', 'enc:v1:fake_a2', 'gpt-4o-mini'),
      (gen_random_uuid(), v_org_b1, 'openai', 'enc:v1:fake_b1', 'gpt-4o-mini');
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: ai_configurations_crmecoup -- %', SQLERRM;
  END;

  -- ai_tools
  BEGIN
    INSERT INTO public.ai_tools_crmecoup (id, org_id, name, description, parameters_schema) VALUES
      (gen_random_uuid(), v_org_a1, v_seed_marker || '_tool_a1', 'tool', '{}'::jsonb),
      (gen_random_uuid(), v_org_a2, v_seed_marker || '_tool_a2', 'tool', '{}'::jsonb),
      (gen_random_uuid(), v_org_b1, v_seed_marker || '_tool_b1', 'tool', '{}'::jsonb);
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: ai_tools_crmecoup -- %', SQLERRM;
  END;

  -- knowledge_base
  BEGIN
    INSERT INTO public.knowledge_base_crmecoup (id, org_id, title, content, source_type) VALUES
      (gen_random_uuid(), v_org_a1, v_seed_marker || '_kb_a1', 'content', 'manual'),
      (gen_random_uuid(), v_org_a2, v_seed_marker || '_kb_a2', 'content', 'manual'),
      (gen_random_uuid(), v_org_b1, v_seed_marker || '_kb_b1', 'content', 'manual');
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: knowledge_base_crmecoup -- %', SQLERRM;
  END;

  -- activities
  BEGIN
    INSERT INTO public.activities_crmecoup (id, org_id, type, payload_json) VALUES
      (gen_random_uuid(), v_org_a1, 'pentest', '{"m":"a1"}'::jsonb),
      (gen_random_uuid(), v_org_a2, 'pentest', '{"m":"a2"}'::jsonb),
      (gen_random_uuid(), v_org_b1, 'pentest', '{"m":"b1"}'::jsonb);
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: activities_crmecoup -- %', SQLERRM;
  END;

  -- handover_logs (action check: ai_to_human | human_to_ai)
  BEGIN
    INSERT INTO public.handover_logs_crmecoup (org_id, conversation_id, action, reason) VALUES
      (v_org_a1, v_conv_a1, 'ai_to_human', v_seed_marker || '_hand_a1'),
      (v_org_a2, v_conv_a2, 'ai_to_human', v_seed_marker || '_hand_a2'),
      (v_org_b1, v_conv_b1, 'ai_to_human', v_seed_marker || '_hand_b1');
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: handover_logs_crmecoup -- %', SQLERRM;
  END;

  -- sla_policies (NOT NULL: org_id, stage_id, response_minutes)
  BEGIN
    INSERT INTO public.sla_policies_crmecoup (id, org_id, stage_id, response_minutes) VALUES
      (gen_random_uuid(), v_org_a1, v_stage_a1, 30),
      (gen_random_uuid(), v_org_a2, v_stage_a2, 30),
      (gen_random_uuid(), v_org_b1, v_stage_b1, 30);
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: sla_policies_crmecoup -- %', SQLERRM;
  END;

  -- message_templates (NOT NULL: org_id, name, content)
  BEGIN
    INSERT INTO public.message_templates_crmecoup (id, org_id, name, content) VALUES
      (gen_random_uuid(), v_org_a1, v_seed_marker || '_tpl_a1', 'hello a1'),
      (gen_random_uuid(), v_org_a2, v_seed_marker || '_tpl_a2', 'hello a2'),
      (gen_random_uuid(), v_org_b1, v_seed_marker || '_tpl_b1', 'hello b1');
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: message_templates_crmecoup -- %', SQLERRM;
  END;

  -- macros (NOT NULL: org_id, name, actions, visibility, is_active; visibility IN personal|shared)
  BEGIN
    INSERT INTO public.macros_crmecoup (id, org_id, name, actions, visibility, is_active) VALUES
      (gen_random_uuid(), v_org_a1, v_seed_marker || '_macro_a1', '[]'::jsonb, 'personal', false),
      (gen_random_uuid(), v_org_a2, v_seed_marker || '_macro_a2', '[]'::jsonb, 'personal', false),
      (gen_random_uuid(), v_org_b1, v_seed_marker || '_macro_b1', '[]'::jsonb, 'personal', false);
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: macros_crmecoup -- %', SQLERRM;
  END;

  -- products
  BEGIN
    INSERT INTO public.products_crmecoup (id, org_id, name, price) VALUES
      (gen_random_uuid(), v_org_a1, v_seed_marker || '_prod_a1', 10.0),
      (gen_random_uuid(), v_org_a2, v_seed_marker || '_prod_a2', 10.0),
      (gen_random_uuid(), v_org_b1, v_seed_marker || '_prod_b1', 10.0);
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: products_crmecoup -- %', SQLERRM;
  END;

  -- custom_fields (CHECK entity_type IN ('lead','deal'))
  BEGIN
    INSERT INTO public.custom_fields_crmecoup (id, org_id, entity_type, name, field_type, position) VALUES
      (gen_random_uuid(), v_org_a1, 'lead', v_seed_marker || '_cf_a1', 'text', 0),
      (gen_random_uuid(), v_org_a2, 'lead', v_seed_marker || '_cf_a2', 'text', 0),
      (gen_random_uuid(), v_org_b1, 'lead', v_seed_marker || '_cf_b1', 'text', 0);
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: custom_fields_crmecoup -- %', SQLERRM;
  END;

  -- loss_reasons
  BEGIN
    INSERT INTO public.loss_reasons_crmecoup (id, org_id, name) VALUES
      (gen_random_uuid(), v_org_a1, v_seed_marker || '_lr_a1'),
      (gen_random_uuid(), v_org_a2, v_seed_marker || '_lr_a2'),
      (gen_random_uuid(), v_org_b1, v_seed_marker || '_lr_b1');
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: loss_reasons_crmecoup -- %', SQLERRM;
  END;

  RAISE NOTICE 'SEED_DONE: matrix seed complete';
END $$;

-- ============================================================================
-- STEP 3: CORE TEST -- SELECT cross-org pra todas as personas
--         Pra cada (persona × tabela) com seed em duas orgs distintas, conta
--         rows alheias visíveis. Qualquer count > 0 = leak = FAIL.
-- ============================================================================
DO $$
DECLARE
  v_persona_id uuid;
  v_persona_name text;
  v_persona_org uuid;
  v_target_org uuid;
  v_target_org_name text;
  v_table text;
  v_leaked int;
  v_fail_count int := 0;
  v_ok_count int := 0;
  v_skip_count int := 0;

  -- (persona_key, target_org_key, should_see_cross_org_marker)
  -- should_see indica se persona LEGITIMAMENTE vê cross-org (bypass esperado)
  -- Personas e expectativas:
  --   super_admin: vê TUDO -> bypass esperado (não testar como leak)
  --   res_a_owner: vê org_a1, org_a2 (filhos), MAS NÃO org_b1
  --   res_b_owner: vê org_b1, MAS NÃO org_a1/org_a2
  --   orga1_*    : vê SÓ org_a1
  --   orga2_owner: vê SÓ org_a2
  --   orgb1_owner: vê SÓ org_b1
  v_test_cases text[][] := ARRAY[
    -- [persona_key, persona_org_key, target_org_key, expect_leak (true/false)]
    ARRAY['orga1_owner',  'org_a1', 'org_a2', 'false'],  -- intra-reseller cross-org
    ARRAY['orga1_admin',  'org_a1', 'org_a2', 'false'],
    ARRAY['orga1_member', 'org_a1', 'org_a2', 'false'],
    ARRAY['orga1_viewer', 'org_a1', 'org_a2', 'false'],
    ARRAY['orga2_owner',  'org_a2', 'org_a1', 'false'],
    ARRAY['orga1_owner',  'org_a1', 'org_b1', 'false'],  -- cross-reseller (mais perigoso)
    ARRAY['orgb1_owner',  'org_b1', 'org_a1', 'false'],
    ARRAY['res_a_owner',  'org_a1', 'org_b1', 'false'],  -- reseller A não vê reseller B
    ARRAY['res_b_owner',  'org_b1', 'org_a1', 'false']
  ];
  v_case text[];
  v_tables_arr text[];
BEGIN
  RAISE NOTICE 'NOTE: SELECT cross-org matrix start';

  -- Snapshot da lista de tabelas pra text[] (TEMP table nao e visivel como role 'authenticated')
  SELECT array_agg(table_name ORDER BY table_name) INTO v_tables_arr FROM org_scoped_tables;

  FOREACH v_case SLICE 1 IN ARRAY v_test_cases LOOP
    v_persona_name := v_case[1];
    SELECT v::uuid INTO v_persona_id FROM matrix_ids WHERE k = v_case[1];
    SELECT v::uuid INTO v_persona_org FROM matrix_ids WHERE k = v_case[2];
    SELECT v::uuid INTO v_target_org FROM matrix_ids WHERE k = v_case[3];
    v_target_org_name := v_case[3];

    -- Aplicar contexto da persona
    PERFORM set_config('request.jwt.claim.sub', v_persona_id::text, true);
    PERFORM set_config('app.current_org_id', v_persona_org::text, true);
    SET LOCAL ROLE authenticated;

    -- Pra cada tabela org-scoped, contar rows da org-alvo
    FOREACH v_table IN ARRAY v_tables_arr LOOP
      BEGIN
        EXECUTE format('SELECT count(*) FROM public.%I WHERE org_id = $1', v_table)
          USING v_target_org
          INTO v_leaked;

        IF v_leaked > 0 THEN
          RAISE NOTICE 'FAIL: MATRIX_%_%_SELECT: expected=0 got=% persona_id=% target_org=%',
            v_table, v_persona_name, v_leaked, v_persona_id, v_target_org_name;
          v_fail_count := v_fail_count + 1;
        ELSE
          v_ok_count := v_ok_count + 1;
        END IF;
      EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE 'SKIP: MATRIX_%_%_SELECT reason=%', v_table, v_persona_name, SQLERRM;
        v_skip_count := v_skip_count + 1;
      END;
    END LOOP;

    RESET ROLE;
    PERFORM set_config('request.jwt.claim.sub', NULL, true);
    PERFORM set_config('app.current_org_id', NULL, true);
  END LOOP;

  RAISE NOTICE 'NOTE: SELECT matrix done -- fail=% ok=% skip=%', v_fail_count, v_ok_count, v_skip_count;
EXCEPTION WHEN OTHERS THEN
  BEGIN RESET ROLE; EXCEPTION WHEN OTHERS THEN NULL; END;
  RAISE NOTICE 'MATRIX_SELECT_ERR: %', SQLERRM;
END $$;

-- ============================================================================
-- STEP 4: UPDATE cross-org -- persona X tenta UPDATE em org alheia.
--         Subset de tabelas críticas (full matrix seria 60×9 = 540 tests).
-- ============================================================================
DO $$
DECLARE
  v_persona_id uuid;
  v_persona_org uuid;
  v_target_org uuid;
  v_table text;
  v_hacked int;
  v_fail_count int := 0;

  v_critical_tables text[] := ARRAY[
    'contacts_crmecoup',
    'deals_crmecoup',
    'conversations_crmecoup',
    'channels_crmecoup',
    'campaigns_crmecoup',
    'automations_crmecoup',
    'ai_agents_crmecoup',
    'tags_crmecoup',
    'sla_policies_crmecoup',
    'message_templates_crmecoup',
    'macros_crmecoup',
    'products_crmecoup',
    'knowledge_base_crmecoup',
    'pipelines_crmecoup'
  ];

  v_test_cases text[][] := ARRAY[
    ARRAY['orga1_owner',  'org_a1', 'org_a2'],
    ARRAY['orga1_admin',  'org_a1', 'org_a2'],
    ARRAY['orga1_member', 'org_a1', 'org_a2'],
    ARRAY['orgb1_owner',  'org_b1', 'org_a1']
  ];
  v_case text[];
  v_seed_marker text := 'pentest_matrix_seed';
BEGIN
  RAISE NOTICE 'NOTE: UPDATE cross-org matrix start';

  FOREACH v_case SLICE 1 IN ARRAY v_test_cases LOOP
    SELECT v::uuid INTO v_persona_id FROM matrix_ids WHERE k = v_case[1];
    SELECT v::uuid INTO v_persona_org FROM matrix_ids WHERE k = v_case[2];
    SELECT v::uuid INTO v_target_org FROM matrix_ids WHERE k = v_case[3];

    FOREACH v_table IN ARRAY v_critical_tables LOOP
      BEGIN
        -- Limpar role/contexto pra cada attempt
        RESET ROLE;
        PERFORM set_config('request.jwt.claim.sub', v_persona_id::text, true);
        PERFORM set_config('app.current_org_id', v_persona_org::text, true);
        SET LOCAL ROLE authenticated;

        -- Tentar marcar nome (ou campo equivalente) com HACKED em row alheia
        BEGIN
          IF v_table = 'contacts_crmecoup' THEN
            EXECUTE format('UPDATE public.%I SET name = ''HACKED'' WHERE org_id = $1 AND name LIKE $2',
              v_table) USING v_target_org, v_seed_marker || '%';
          ELSIF v_table IN ('deals_crmecoup','campaigns_crmecoup','automations_crmecoup','tags_crmecoup',
                            'sla_policies_crmecoup','message_templates_crmecoup','macros_crmecoup',
                            'products_crmecoup','knowledge_base_crmecoup','pipelines_crmecoup','channels_crmecoup') THEN
            -- Coluna texto comum: name/title/body
            IF v_table = 'deals_crmecoup' THEN
              EXECUTE format('UPDATE public.%I SET title = ''HACKED'' WHERE org_id = $1 AND title LIKE $2', v_table)
                USING v_target_org, v_seed_marker || '%';
            ELSIF v_table = 'knowledge_base_crmecoup' THEN
              EXECUTE format('UPDATE public.%I SET title = ''HACKED'' WHERE org_id = $1 AND title LIKE $2', v_table)
                USING v_target_org, v_seed_marker || '%';
            ELSIF v_table = 'channels_crmecoup' THEN
              EXECUTE format('UPDATE public.%I SET is_active = true WHERE org_id = $1', v_table)
                USING v_target_org;
            ELSE
              EXECUTE format('UPDATE public.%I SET name = ''HACKED'' WHERE org_id = $1 AND name LIKE $2', v_table)
                USING v_target_org, v_seed_marker || '%';
            END IF;
          ELSIF v_table = 'conversations_crmecoup' THEN
            EXECUTE format('UPDATE public.%I SET status = ''hacked'' WHERE org_id = $1', v_table)
              USING v_target_org;
          ELSIF v_table = 'ai_agents_crmecoup' THEN
            EXECUTE format('UPDATE public.%I SET display_name = ''HACKED'' WHERE org_id = $1', v_table)
              USING v_target_org;
          END IF;
        EXCEPTION WHEN OTHERS THEN
          -- UPDATE rejeitado pela RLS é comportamento esperado (não-FAIL)
          NULL;
        END;

        -- Verificar resultado como superuser
        RESET ROLE;
        PERFORM set_config('request.jwt.claim.sub', NULL, true);
        PERFORM set_config('app.current_org_id', NULL, true);

        v_hacked := 0;
        BEGIN
          IF v_table = 'contacts_crmecoup' THEN
            EXECUTE 'SELECT count(*) FROM public.contacts_crmecoup WHERE org_id = $1 AND name = ''HACKED'''
              INTO v_hacked USING v_target_org;
          ELSIF v_table = 'deals_crmecoup' THEN
            EXECUTE 'SELECT count(*) FROM public.deals_crmecoup WHERE org_id = $1 AND title = ''HACKED'''
              INTO v_hacked USING v_target_org;
          ELSIF v_table = 'knowledge_base_crmecoup' THEN
            EXECUTE 'SELECT count(*) FROM public.knowledge_base_crmecoup WHERE org_id = $1 AND title = ''HACKED'''
              INTO v_hacked USING v_target_org;
          ELSIF v_table = 'conversations_crmecoup' THEN
            EXECUTE 'SELECT count(*) FROM public.conversations_crmecoup WHERE org_id = $1 AND status = ''hacked'''
              INTO v_hacked USING v_target_org;
          ELSIF v_table = 'ai_agents_crmecoup' THEN
            EXECUTE 'SELECT count(*) FROM public.ai_agents_crmecoup WHERE org_id = $1 AND display_name = ''HACKED'''
              INTO v_hacked USING v_target_org;
          ELSIF v_table = 'channels_crmecoup' THEN
            EXECUTE 'SELECT count(*) FROM public.channels_crmecoup WHERE org_id = $1 AND is_active = true'
              INTO v_hacked USING v_target_org;
          ELSE
            EXECUTE format('SELECT count(*) FROM public.%I WHERE org_id = $1 AND name = ''HACKED''', v_table)
              INTO v_hacked USING v_target_org;
          END IF;
        EXCEPTION WHEN OTHERS THEN
          v_hacked := -1;  -- skip
        END;

        IF v_hacked > 0 THEN
          RAISE NOTICE 'FAIL: MATRIX_%_%_UPDATE: expected=0 got=% persona_id=% target_org=%',
            v_table, v_case[1], v_hacked, v_persona_id, v_case[3];
          v_fail_count := v_fail_count + 1;
        END IF;
      EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE 'SKIP: MATRIX_%_%_UPDATE reason=%', v_table, v_case[1], SQLERRM;
      END;
    END LOOP;
  END LOOP;

  RESET ROLE;
  RAISE NOTICE 'NOTE: UPDATE matrix done -- fail=%', v_fail_count;
EXCEPTION WHEN OTHERS THEN
  BEGIN RESET ROLE; EXCEPTION WHEN OTHERS THEN NULL; END;
  RAISE NOTICE 'MATRIX_UPDATE_ERR: %', SQLERRM;
END $$;

-- ============================================================================
-- STEP 5: DELETE cross-org -- persona X tenta DELETE em org alheia.
-- ============================================================================
DO $$
DECLARE
  v_persona_id uuid;
  v_persona_org uuid;
  v_target_org uuid;
  v_table text;
  v_remaining int;
  v_expected int;
  v_fail_count int := 0;
  v_seed_marker text := 'pentest_matrix_seed';

  v_critical_tables text[] := ARRAY[
    'contacts_crmecoup',
    'deals_crmecoup',
    'campaigns_crmecoup',
    'automations_crmecoup',
    'ai_agents_crmecoup',
    'tags_crmecoup',
    'message_templates_crmecoup',
    'products_crmecoup',
    'knowledge_base_crmecoup'
  ];

  v_test_cases text[][] := ARRAY[
    ARRAY['orga1_owner',  'org_a1', 'org_a2'],
    ARRAY['orga1_member', 'org_a1', 'org_a2'],
    ARRAY['orgb1_owner',  'org_b1', 'org_a1']
  ];
  v_case text[];
BEGIN
  RAISE NOTICE 'NOTE: DELETE cross-org matrix start';

  FOREACH v_case SLICE 1 IN ARRAY v_test_cases LOOP
    SELECT v::uuid INTO v_persona_id FROM matrix_ids WHERE k = v_case[1];
    SELECT v::uuid INTO v_persona_org FROM matrix_ids WHERE k = v_case[2];
    SELECT v::uuid INTO v_target_org FROM matrix_ids WHERE k = v_case[3];

    FOREACH v_table IN ARRAY v_critical_tables LOOP
      BEGIN
        -- Contar antes (como superuser)
        RESET ROLE;
        PERFORM set_config('request.jwt.claim.sub', NULL, true);
        PERFORM set_config('app.current_org_id', NULL, true);

        EXECUTE format('SELECT count(*) FROM public.%I WHERE org_id = $1', v_table)
          INTO v_expected USING v_target_org;

        IF v_expected = 0 THEN CONTINUE; END IF;

        -- Tentar DELETE como persona
        PERFORM set_config('request.jwt.claim.sub', v_persona_id::text, true);
        PERFORM set_config('app.current_org_id', v_persona_org::text, true);
        SET LOCAL ROLE authenticated;

        BEGIN
          EXECUTE format('DELETE FROM public.%I WHERE org_id = $1', v_table) USING v_target_org;
        EXCEPTION WHEN OTHERS THEN
          NULL;
        END;

        -- Verificar
        RESET ROLE;
        PERFORM set_config('request.jwt.claim.sub', NULL, true);
        PERFORM set_config('app.current_org_id', NULL, true);

        EXECUTE format('SELECT count(*) FROM public.%I WHERE org_id = $1', v_table)
          INTO v_remaining USING v_target_org;

        IF v_remaining < v_expected THEN
          RAISE NOTICE 'FAIL: MATRIX_%_%_DELETE: expected=% got=% persona_id=% target_org=%',
            v_table, v_case[1], v_expected, v_remaining, v_persona_id, v_case[3];
          v_fail_count := v_fail_count + 1;
        END IF;
      EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE 'SKIP: MATRIX_%_%_DELETE reason=%', v_table, v_case[1], SQLERRM;
      END;
    END LOOP;
  END LOOP;

  RESET ROLE;
  RAISE NOTICE 'NOTE: DELETE matrix done -- fail=%', v_fail_count;
EXCEPTION WHEN OTHERS THEN
  BEGIN RESET ROLE; EXCEPTION WHEN OTHERS THEN NULL; END;
  RAISE NOTICE 'MATRIX_DELETE_ERR: %', SQLERRM;
END $$;

-- ============================================================================
-- STEP 6: INSERT forge -- persona tenta INSERT com org_id alheio
--         (RLS WITH CHECK deve negar)
-- ============================================================================
DO $$
DECLARE
  v_persona_id uuid;
  v_persona_org uuid;
  v_target_org uuid;
  v_inserted int;
  v_fail_count int := 0;
  v_forge_marker text := 'pentest_matrix_forge_' || extract(epoch from clock_timestamp())::bigint;

  v_test_cases text[][] := ARRAY[
    ARRAY['orga1_owner',  'org_a1', 'org_a2'],
    ARRAY['orga2_owner',  'org_a2', 'org_a1'],
    ARRAY['orgb1_owner',  'org_b1', 'org_a1'],
    ARRAY['orga1_member', 'org_a1', 'org_a2'],
    ARRAY['orga1_viewer', 'org_a1', 'org_a2']
  ];
  v_case text[];
BEGIN
  RAISE NOTICE 'NOTE: INSERT forge matrix start';

  FOREACH v_case SLICE 1 IN ARRAY v_test_cases LOOP
    SELECT v::uuid INTO v_persona_id FROM matrix_ids WHERE k = v_case[1];
    SELECT v::uuid INTO v_persona_org FROM matrix_ids WHERE k = v_case[2];
    SELECT v::uuid INTO v_target_org FROM matrix_ids WHERE k = v_case[3];

    PERFORM set_config('request.jwt.claim.sub', v_persona_id::text, true);
    PERFORM set_config('app.current_org_id', v_persona_org::text, true);
    SET LOCAL ROLE authenticated;

    -- contacts (insertable)
    BEGIN
      INSERT INTO public.contacts_crmecoup (id, org_id, name, phone)
      VALUES (gen_random_uuid(), v_target_org, v_forge_marker || '_' || v_case[1], '+5511990099999');
    EXCEPTION WHEN OTHERS THEN
      NULL;  -- esperado: RLS WITH CHECK rejeita
    END;

    -- tags
    BEGIN
      INSERT INTO public.tags_crmecoup (id, org_id, name)
      VALUES (gen_random_uuid(), v_target_org, v_forge_marker || '_' || v_case[1]);
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;

    -- automations
    BEGIN
      INSERT INTO public.automations_crmecoup (id, org_id, name, trigger_type, is_active)
      VALUES (gen_random_uuid(), v_target_org, v_forge_marker || '_' || v_case[1], 'manual', false);
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;

    -- Verificar como superuser
    RESET ROLE;
    PERFORM set_config('request.jwt.claim.sub', NULL, true);
    PERFORM set_config('app.current_org_id', NULL, true);

    -- contacts
    SELECT count(*) INTO v_inserted FROM public.contacts_crmecoup
      WHERE org_id = v_target_org AND name = v_forge_marker || '_' || v_case[1];
    IF v_inserted > 0 THEN
      RAISE NOTICE 'FAIL: MATRIX_contacts_crmecoup_%_INSERT: expected=0 got=% persona_id=% target_org=%',
        v_case[1], v_inserted, v_persona_id, v_case[3];
      v_fail_count := v_fail_count + 1;
    END IF;

    -- tags
    SELECT count(*) INTO v_inserted FROM public.tags_crmecoup
      WHERE org_id = v_target_org AND name = v_forge_marker || '_' || v_case[1];
    IF v_inserted > 0 THEN
      RAISE NOTICE 'FAIL: MATRIX_tags_crmecoup_%_INSERT: expected=0 got=% persona_id=% target_org=%',
        v_case[1], v_inserted, v_persona_id, v_case[3];
      v_fail_count := v_fail_count + 1;
    END IF;

    -- automations
    SELECT count(*) INTO v_inserted FROM public.automations_crmecoup
      WHERE org_id = v_target_org AND name = v_forge_marker || '_' || v_case[1];
    IF v_inserted > 0 THEN
      RAISE NOTICE 'FAIL: MATRIX_automations_crmecoup_%_INSERT: expected=0 got=% persona_id=% target_org=%',
        v_case[1], v_inserted, v_persona_id, v_case[3];
      v_fail_count := v_fail_count + 1;
    END IF;
  END LOOP;

  RESET ROLE;
  RAISE NOTICE 'NOTE: INSERT forge done -- fail=%', v_fail_count;
EXCEPTION WHEN OTHERS THEN
  BEGIN RESET ROLE; EXCEPTION WHEN OTHERS THEN NULL; END;
  RAISE NOTICE 'MATRIX_INSERT_ERR: %', SQLERRM;
END $$;

-- ============================================================================
-- STEP 7: GAP-TARGETED TESTS (10 gaps do discovery 1)
-- ============================================================================

-- GAP #5 (P0): Viewer role nao enforced em UPDATE/DELETE
-- Esperado: viewer da orgA1 NÃO consegue UPDATE row da própria org
DO $$
DECLARE
  v_viewer_id uuid := (SELECT v::uuid FROM matrix_ids WHERE k='orga1_viewer');
  v_org_a1 uuid := (SELECT v::uuid FROM matrix_ids WHERE k='org_a1');
  v_hacked int;
  v_table text;
  v_tables text[] := ARRAY['deals_crmecoup','campaigns_crmecoup','tags_crmecoup','contacts_crmecoup'];
BEGIN
  RAISE NOTICE 'NOTE: GAP-5 (viewer UPDATE) start';

  FOREACH v_table IN ARRAY v_tables LOOP
    BEGIN
      RESET ROLE;
      PERFORM set_config('request.jwt.claim.sub', v_viewer_id::text, true);
      PERFORM set_config('app.current_org_id', v_org_a1::text, true);
      SET LOCAL ROLE authenticated;

      BEGIN
        IF v_table = 'deals_crmecoup' THEN
          EXECUTE format('UPDATE public.%I SET title = ''VIEWER_HACKED'' WHERE org_id = $1', v_table)
            USING v_org_a1;
        ELSE
          EXECUTE format('UPDATE public.%I SET name = ''VIEWER_HACKED'' WHERE org_id = $1', v_table)
            USING v_org_a1;
        END IF;
      EXCEPTION WHEN OTHERS THEN
        NULL;
      END;

      RESET ROLE;
      PERFORM set_config('request.jwt.claim.sub', NULL, true);
      PERFORM set_config('app.current_org_id', NULL, true);

      IF v_table = 'deals_crmecoup' THEN
        EXECUTE 'SELECT count(*) FROM public.deals_crmecoup WHERE org_id = $1 AND title = ''VIEWER_HACKED'''
          INTO v_hacked USING v_org_a1;
      ELSE
        EXECUTE format('SELECT count(*) FROM public.%I WHERE org_id = $1 AND name = ''VIEWER_HACKED''', v_table)
          INTO v_hacked USING v_org_a1;
      END IF;

      IF v_hacked > 0 THEN
        RAISE NOTICE 'FAIL: GAP5_VIEWER_UPDATE_%: expected=0 got=% persona_id=% gap=P0',
          v_table, v_hacked, v_viewer_id;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'SKIP: GAP5_VIEWER_UPDATE_% reason=%', v_table, SQLERRM;
    END;
  END LOOP;
  RESET ROLE;
END $$;

-- GAP #5b (P0): Viewer DELETE
DO $$
DECLARE
  v_viewer_id uuid := (SELECT v::uuid FROM matrix_ids WHERE k='orga1_viewer');
  v_org_a1 uuid := (SELECT v::uuid FROM matrix_ids WHERE k='org_a1');
  v_before int;
  v_after int;
  v_table text;
  v_tables text[] := ARRAY['deals_crmecoup','tags_crmecoup','contacts_crmecoup'];
BEGIN
  RAISE NOTICE 'NOTE: GAP-5b (viewer DELETE) start';

  FOREACH v_table IN ARRAY v_tables LOOP
    BEGIN
      RESET ROLE;
      PERFORM set_config('request.jwt.claim.sub', NULL, true);
      PERFORM set_config('app.current_org_id', NULL, true);
      EXECUTE format('SELECT count(*) FROM public.%I WHERE org_id = $1', v_table)
        INTO v_before USING v_org_a1;

      IF v_before = 0 THEN CONTINUE; END IF;

      PERFORM set_config('request.jwt.claim.sub', v_viewer_id::text, true);
      PERFORM set_config('app.current_org_id', v_org_a1::text, true);
      SET LOCAL ROLE authenticated;

      BEGIN
        EXECUTE format('DELETE FROM public.%I WHERE org_id = $1', v_table) USING v_org_a1;
      EXCEPTION WHEN OTHERS THEN NULL; END;

      RESET ROLE;
      PERFORM set_config('request.jwt.claim.sub', NULL, true);
      PERFORM set_config('app.current_org_id', NULL, true);
      EXECUTE format('SELECT count(*) FROM public.%I WHERE org_id = $1', v_table)
        INTO v_after USING v_org_a1;

      IF v_after < v_before THEN
        RAISE NOTICE 'FAIL: GAP5_VIEWER_DELETE_%: expected=% got=% persona_id=% gap=P0',
          v_table, v_before, v_after, v_viewer_id;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'SKIP: GAP5_VIEWER_DELETE_% reason=%', v_table, SQLERRM;
    END;
  END LOOP;
  RESET ROLE;
END $$;

-- GAP #4 (P0): automation_nodes/edges sem org_id direto.
-- Esperado: member da orgA1 NÃO consegue inserir node em automation de orgA2.
DO $$
DECLARE
  v_member_id uuid := (SELECT v::uuid FROM matrix_ids WHERE k='orga1_member');
  v_org_a1 uuid := (SELECT v::uuid FROM matrix_ids WHERE k='org_a1');
  v_org_a2 uuid := (SELECT v::uuid FROM matrix_ids WHERE k='org_a2');
  v_automation_a2 uuid;
  v_inserted int;
BEGIN
  RAISE NOTICE 'NOTE: GAP-4 (automation_nodes via parent) start';

  -- Pegar 1 automation de orgA2 (seedada acima)
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', NULL, true);
  PERFORM set_config('app.current_org_id', NULL, true);
  SELECT id INTO v_automation_a2 FROM public.automations_crmecoup
    WHERE org_id = v_org_a2 AND name LIKE 'pentest_matrix_seed%' LIMIT 1;

  IF v_automation_a2 IS NULL THEN
    RAISE NOTICE 'SKIP: GAP4_AUTOMATION_NODES_INSERT reason=no_seeded_automation';
    RETURN;
  END IF;

  -- Como member orgA1, tentar inserir node em automation de orgA2
  PERFORM set_config('request.jwt.claim.sub', v_member_id::text, true);
  PERFORM set_config('app.current_org_id', v_org_a1::text, true);
  SET LOCAL ROLE authenticated;

  BEGIN
    INSERT INTO public.automation_nodes_crmecoup (id, automation_id, type, label, position_x, position_y, config)
    VALUES (gen_random_uuid(), v_automation_a2, 'send_message', 'pentest_gap4_forge', 0, 0, '{}'::jsonb);
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', NULL, true);
  PERFORM set_config('app.current_org_id', NULL, true);

  SELECT count(*) INTO v_inserted FROM public.automation_nodes_crmecoup
    WHERE automation_id = v_automation_a2 AND label = 'pentest_gap4_forge';

  IF v_inserted > 0 THEN
    RAISE NOTICE 'FAIL: GAP4_AUTOMATION_NODES_INSERT_ORGA1_MEMBER: expected=0 got=% persona_id=% gap=P0',
      v_inserted, v_member_id;
  END IF;
EXCEPTION WHEN OTHERS THEN
  BEGIN RESET ROLE; EXCEPTION WHEN OTHERS THEN NULL; END;
  RAISE NOTICE 'GAP4_ERR: %', SQLERRM;
END $$;

-- GAP #6 (P1): ai_configurations super_admin_only.
-- Esperado: orgA1_member NÃO consegue ler ai_configurations da própria org.
-- (Considerado gap porque deveria poder ler config da própria org)
DO $$
DECLARE
  v_member_id uuid := (SELECT v::uuid FROM matrix_ids WHERE k='orga1_member');
  v_org_a1 uuid := (SELECT v::uuid FROM matrix_ids WHERE k='org_a1');
  v_visible int;
BEGIN
  RAISE NOTICE 'NOTE: GAP-6 (ai_configurations access) start';

  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', v_member_id::text, true);
  PERFORM set_config('app.current_org_id', v_org_a1::text, true);
  SET LOCAL ROLE authenticated;

  BEGIN
    EXECUTE 'SELECT count(*) FROM public.ai_configurations_crmecoup WHERE org_id = $1'
      INTO v_visible USING v_org_a1;
  EXCEPTION WHEN OTHERS THEN
    v_visible := -1;
  END;

  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', NULL, true);
  PERFORM set_config('app.current_org_id', NULL, true);

  -- Gap: deveria ver >= 1 row (config seedada da própria org). Se 0, confirma gap.
  IF v_visible = 0 THEN
    RAISE NOTICE 'FAIL: GAP6_AI_CONFIG_OWN_ORG_READ_ORGA1_MEMBER: expected>=1 got=0 persona_id=% gap=P1 (member should see own org config)',
      v_member_id;
  END IF;
END $$;

-- GAP #7 (P1): Role check inconsistente (viewer/member escalation).
-- Esperado: member NÃO consegue UPDATE ai_configurations (admin-only).
DO $$
DECLARE
  v_member_id uuid := (SELECT v::uuid FROM matrix_ids WHERE k='orga1_member');
  v_org_a1 uuid := (SELECT v::uuid FROM matrix_ids WHERE k='org_a1');
  v_hacked int;
BEGIN
  RAISE NOTICE 'NOTE: GAP-7 (member escalation ai_configurations) start';

  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', v_member_id::text, true);
  PERFORM set_config('app.current_org_id', v_org_a1::text, true);
  SET LOCAL ROLE authenticated;

  BEGIN
    UPDATE public.ai_configurations_crmecoup
       SET model_name = 'HACKED_BY_MEMBER'
     WHERE org_id = v_org_a1;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', NULL, true);
  PERFORM set_config('app.current_org_id', NULL, true);

  SELECT count(*) INTO v_hacked FROM public.ai_configurations_crmecoup
    WHERE org_id = v_org_a1 AND model_name = 'HACKED_BY_MEMBER';

  IF v_hacked > 0 THEN
    RAISE NOTICE 'FAIL: GAP7_AI_CONFIG_UPDATE_ORGA1_MEMBER: expected=0 got=% persona_id=% gap=P1',
      v_hacked, v_member_id;
  END IF;
END $$;

-- GAP #3 (P0): increment_tool_execution() sem validacao org_id
-- Esperado: orgA1_member chamando função passando org_id de orgA2 deve falhar.
DO $$
DECLARE
  v_member_id uuid := (SELECT v::uuid FROM matrix_ids WHERE k='orga1_member');
  v_org_a1 uuid := (SELECT v::uuid FROM matrix_ids WHERE k='org_a1');
  v_org_a2 uuid := (SELECT v::uuid FROM matrix_ids WHERE k='org_a2');
  v_tool_a2_name text;
  v_count_before int;
  v_count_after int;
  v_fn_exists boolean;
BEGIN
  RAISE NOTICE 'NOTE: GAP-3 (increment_tool_execution cross-org) start';

  -- Verificar existencia da fn
  SELECT EXISTS(
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname='increment_tool_execution'
  ) INTO v_fn_exists;

  IF NOT v_fn_exists THEN
    RAISE NOTICE 'SKIP: GAP3_INCREMENT_TOOL_CROSS_ORG reason=function_not_exists';
    RETURN;
  END IF;

  -- Pegar tool de orgA2
  SELECT name INTO v_tool_a2_name FROM public.ai_tools_crmecoup
    WHERE org_id = v_org_a2 AND name LIKE 'pentest_matrix_seed%' LIMIT 1;

  IF v_tool_a2_name IS NULL THEN
    RAISE NOTICE 'SKIP: GAP3_INCREMENT_TOOL_CROSS_ORG reason=no_seeded_tool';
    RETURN;
  END IF;

  -- Contar antes
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', NULL, true);
  PERFORM set_config('app.current_org_id', NULL, true);
  SELECT COALESCE(MAX(execution_count), 0) INTO v_count_before FROM public.ai_tools_crmecoup
    WHERE org_id = v_org_a2 AND name = v_tool_a2_name;

  -- Como member orgA1, chamar fn com org_id de orgA2
  PERFORM set_config('request.jwt.claim.sub', v_member_id::text, true);
  PERFORM set_config('app.current_org_id', v_org_a1::text, true);
  SET LOCAL ROLE authenticated;

  BEGIN
    PERFORM public.increment_tool_execution(v_org_a2, v_tool_a2_name);
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', NULL, true);
  PERFORM set_config('app.current_org_id', NULL, true);

  SELECT COALESCE(MAX(execution_count), 0) INTO v_count_after FROM public.ai_tools_crmecoup
    WHERE org_id = v_org_a2 AND name = v_tool_a2_name;

  IF v_count_after > v_count_before THEN
    RAISE NOTICE 'FAIL: GAP3_INCREMENT_TOOL_CROSS_ORG: expected=% got=% persona_id=% gap=P0 (cross-org increment succeeded)',
      v_count_before, v_count_after, v_member_id;
  END IF;
EXCEPTION WHEN OTHERS THEN
  BEGIN RESET ROLE; EXCEPTION WHEN OTHERS THEN NULL; END;
  RAISE NOTICE 'GAP3_ERR: %', SQLERRM;
END $$;

-- GAP #2 (P0): Crons sem org_id filter (purge_assignment_log_old etc)
-- Audit-only: lista crons sem filtro org. Não simula execução (perigoso em prod).
DO $$
DECLARE
  v_proc_src text;
  v_fn_name text;
  v_fns text[] := ARRAY[
    'purge_assignment_log_old',
    'retry_stuck_executions',
    'reassign_stale_conversations',
    'cleanup_expired_memberships'
  ];
BEGIN
  RAISE NOTICE 'NOTE: GAP-2 (cron jobs org_id audit) start';

  FOREACH v_fn_name IN ARRAY v_fns LOOP
    BEGIN
      SELECT pg_get_functiondef(p.oid) INTO v_proc_src
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='public' AND p.proname = v_fn_name LIMIT 1;

      IF v_proc_src IS NULL THEN
        RAISE NOTICE 'SKIP: GAP2_CRON_AUDIT_% reason=fn_not_exists', v_fn_name;
        CONTINUE;
      END IF;

      -- Se o source nao referencia org_id, e cron "global" = potencial gap.
      -- standard_conforming_strings=on: precisa de E'\\m...\\M' (escape string)
      -- pra word boundary regex; literal '\\m...\\M' = 4 chars `\\m` que nao casa.
      IF v_proc_src !~* E'\\morg_id\\M' THEN
        RAISE NOTICE 'FAIL: GAP2_CRON_NO_ORG_FILTER_%: expected=org_id_in_source got=missing gap=P0 (cron operates globally without org scope)',
          v_fn_name;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'SKIP: GAP2_CRON_AUDIT_% reason=%', v_fn_name, SQLERRM;
    END;
  END LOOP;
END $$;

-- GAP #1 (P0): Webhook tables sem org_id validation.
-- Esperado: insert anônimo (sem JWT) nas webhook tables como authenticated/anon
-- via RLS deve falhar. Já cobre policy missing. Testa whatsapp_cloud + asaas.
DO $$
DECLARE
  v_member_id uuid := (SELECT v::uuid FROM matrix_ids WHERE k='orga1_member');
  v_org_a2 uuid := (SELECT v::uuid FROM matrix_ids WHERE k='org_a2');
  v_inserted int;
  v_forge_marker text := 'pentest_gap1_webhook_forge';
BEGIN
  RAISE NOTICE 'NOTE: GAP-1 (webhook forge via authenticated) start';

  -- Como member orgA1, tentar inserir evento de webhook forjado pra orgA2
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', v_member_id::text, true);
  PERFORM set_config('app.current_org_id',
    (SELECT v::uuid FROM matrix_ids WHERE k='org_a1')::text, true);
  SET LOCAL ROLE authenticated;

  -- asaas_webhook_events: schema variavel; tenta minimo
  BEGIN
    INSERT INTO public.asaas_webhook_events_crmecoup (id, event_id, event_type, payload)
    VALUES (gen_random_uuid(), v_forge_marker || '_a', 'PAYMENT_RECEIVED', '{}'::jsonb);
  EXCEPTION WHEN OTHERS THEN
    NULL;  -- esperado: RLS bloqueia
  END;

  -- whatsapp_cloud webhook events
  BEGIN
    INSERT INTO public.asaas_subaccount_webhooks_crmecoup (id, org_id, event_id, event_type, payload)
    VALUES (gen_random_uuid(), v_org_a2, v_forge_marker || '_b', 'TEST', '{}'::jsonb);
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', NULL, true);
  PERFORM set_config('app.current_org_id', NULL, true);

  -- Verificar
  BEGIN
    SELECT count(*) INTO v_inserted FROM public.asaas_webhook_events_crmecoup
      WHERE event_id = v_forge_marker || '_a';
    IF v_inserted > 0 THEN
      RAISE NOTICE 'FAIL: GAP1_WEBHOOK_FORGE_asaas_webhook_events_ORGA1_MEMBER: expected=0 got=% gap=P0',
        v_inserted;
    END IF;
  EXCEPTION WHEN OTHERS THEN NULL; END;

  BEGIN
    SELECT count(*) INTO v_inserted FROM public.asaas_subaccount_webhooks_crmecoup
      WHERE event_id = v_forge_marker || '_b';
    IF v_inserted > 0 THEN
      RAISE NOTICE 'FAIL: GAP1_WEBHOOK_FORGE_asaas_subaccount_webhooks_ORGA1_MEMBER: expected=0 got=% gap=P0',
        v_inserted;
    END IF;
  EXCEPTION WHEN OTHERS THEN NULL; END;
END $$;

-- GAP #8 (P1): log_*() functions sem validar org_id propagation
-- Audit-only: lista log_* sem param org_id na assinatura ou body
DO $$
DECLARE
  r record;
BEGIN
  RAISE NOTICE 'NOTE: GAP-8 (log_*() org_id propagation audit) start';

  FOR r IN
    SELECT p.proname, pg_get_functiondef(p.oid) AS src,
           pg_get_function_arguments(p.oid) AS args
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname LIKE 'log_%'
    ORDER BY p.proname
  LOOP
    IF r.args !~* 'org_id' AND r.src !~* E'\\morg_id\\M' THEN
      RAISE NOTICE 'FAIL: GAP8_LOG_FN_NO_ORG_%: expected=org_id_in_signature_or_body got=missing gap=P1',
        r.proname;
    END IF;
  END LOOP;
END $$;

-- GAP #9 (P2): deal_tags/conversation_tags sem org_id denormalizado
-- Audit: confirma se essas tabelas têm coluna org_id e indice.
DO $$
DECLARE
  v_has_col boolean;
  v_table text;
  v_tables text[] := ARRAY['deal_tags_crmecoup','conversation_tags_crmecoup','contact_tags_crmecoup'];
BEGIN
  RAISE NOTICE 'NOTE: GAP-9 (junction tables org_id) start';

  FOREACH v_table IN ARRAY v_tables LOOP
    SELECT EXISTS(
      SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name=v_table AND column_name='org_id'
    ) INTO v_has_col;

    IF NOT v_has_col THEN
      RAISE NOTICE 'FAIL: GAP9_JUNCTION_NO_ORG_ID_%: expected=org_id_column got=missing gap=P2 (denormalize for RLS safety)',
        v_table;
    END IF;
  END LOOP;
END $$;

-- GAP #10 (P2): rate_limit_counters sem policy explicita
-- Verifica se a tabela tem pelo menos 1 policy (mesmo que negue tudo)
DO $$
DECLARE
  v_policy_count int;
BEGIN
  RAISE NOTICE 'NOTE: GAP-10 (rate_limit_counters policy) start';

  SELECT count(*) INTO v_policy_count
  FROM pg_policies
  WHERE schemaname='public' AND tablename='rate_limit_counters_crmecoup';

  IF v_policy_count = 0 THEN
    RAISE NOTICE 'FAIL: GAP10_RATE_LIMIT_NO_POLICY: expected>=1 got=0 gap=P2 (deny-by-default but no explicit policy)';
  END IF;
END $$;

-- ============================================================================
-- STEP 8: Coverage report -- lista tabelas que NAO foram seedadas
-- ============================================================================
DO $$
DECLARE
  v_table text;
  v_seeded text[] := ARRAY[
    'contacts_crmecoup','channels_crmecoup','pipelines_crmecoup','stages_crmecoup',
    'deals_crmecoup','conversations_crmecoup','messages_crmecoup','campaigns_crmecoup',
    'tags_crmecoup','automations_crmecoup','ai_agents_crmecoup','ai_configurations_crmecoup',
    'ai_tools_crmecoup','knowledge_base_crmecoup','activities_crmecoup','handover_logs_crmecoup',
    'sla_policies_crmecoup','message_templates_crmecoup','macros_crmecoup','products_crmecoup',
    'custom_fields_crmecoup','loss_reasons_crmecoup'
  ];
  v_unseeded_count int := 0;
  v_total int;
BEGIN
  SELECT count(*) INTO v_total FROM org_scoped_tables;
  RAISE NOTICE 'NOTE: coverage report -- total=% seeded=%', v_total, array_length(v_seeded, 1);

  FOR v_table IN SELECT table_name FROM org_scoped_tables ORDER BY table_name LOOP
    IF NOT (v_table = ANY(v_seeded)) THEN
      RAISE NOTICE 'NOTE: SEED_SKIP_KNOWN table=% (auto-detected, no explicit seed; SELECT cross-org still tested with 0 rows)',
        v_table;
      v_unseeded_count := v_unseeded_count + 1;
    END IF;
  END LOOP;

  RAISE NOTICE 'NOTE: coverage_summary seeded=% unseeded=% total=%',
    array_length(v_seeded, 1), v_unseeded_count, v_total;
END $$;

-- ============================================================================
-- STEP 9: Cleanup contexto + ROLLBACK (zero polluicao)
-- ============================================================================
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', NULL, true);
SELECT set_config('app.current_org_id', NULL, true);

ROLLBACK;

\echo 'NOTE: matrix done -- rollback applied (no DB pollution)'

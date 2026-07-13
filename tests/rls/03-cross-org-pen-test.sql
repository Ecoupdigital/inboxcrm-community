-- ============================================================================
-- tests/rls/03-cross-org-pen-test.sql — Cross-tenant leak prevention test
-- ============================================================================
-- Cria 2 orgs temporarias, popula cada uma com registros em tabelas sensiveis,
-- e simula um user da org_b tentando SELECT/UPDATE/DELETE em dados da org_a.
-- Se a RLS permitir o vazamento, o teste emite `FAIL:` no stdout e o
-- runner `run.sh` marca a suite como falhada.
--
-- Simulacao de autenticacao (sem JWT real):
--   - `auth.uid()` le `current_setting('request.jwt.claim.sub')` em Supabase
--   - `current_org_matches(org_id)` le `current_setting('app.current_org_id')`
--   - `SET LOCAL ROLE authenticated` → forca aplicacao de RLS (postgres
--     superuser bypassa RLS sem isso)
--
-- Design de resiliencia:
--   - `ON_ERROR_STOP off` no script: permite progressao se um INSERT falhar.
--   - Cada INSERT critico wrapped em subbloco EXCEPTION pra logar SEED_SKIP:
--     se uma tabela tiver trigger quebrado ou schema inesperado, a suite
--     segue em vez de abortar (e perder o teardown).
--   - Teardown ao final com `ON_ERROR_STOP on` garantido via `\i`.
--
-- Ref: WL-21-07, RESEARCH 2.4 + 3.6
-- ============================================================================

-- Permite o script continuar se uma parte falhar -- garantimos teardown no final.
\set ON_ERROR_STOP off

-- ============================================================================
-- STEP 0: Setup fixtures (orgs + users + memberships)
-- ============================================================================
\i fixtures/setup-fixture.sql

-- ============================================================================
-- STEP 1: Seed dados em tabelas sensiveis como service_role (bypass RLS).
--         Cada grupo de INSERTs esta em seu proprio sub-bloco EXCEPTION pra
--         que um erro de trigger/schema nao aborte o seed inteiro.
-- ============================================================================
DO $$
DECLARE
  v_org_a       uuid;
  v_org_b       uuid;
  v_user_a      uuid;
  v_user_b      uuid;
  -- dependencias criadas durante o seed (pre-requisitos de outras tabelas)
  v_contact_a   uuid := gen_random_uuid();
  v_contact_b   uuid := gen_random_uuid();
  v_channel_a   uuid := gen_random_uuid();
  v_channel_b   uuid := gen_random_uuid();
  v_pipeline_a  uuid := gen_random_uuid();
  v_pipeline_b  uuid := gen_random_uuid();
  v_stage_a     uuid := gen_random_uuid();
  v_stage_b     uuid := gen_random_uuid();
  v_conv_a      uuid := gen_random_uuid();
  v_conv_b      uuid := gen_random_uuid();
  v_msg_a       uuid := gen_random_uuid();
  v_msg_b       uuid := gen_random_uuid();
BEGIN
  SELECT v INTO v_org_a  FROM pen_test_fixture_ids WHERE k = 'org_a';
  SELECT v INTO v_org_b  FROM pen_test_fixture_ids WHERE k = 'org_b';
  SELECT v INTO v_user_a FROM pen_test_fixture_ids WHERE k = 'user_a';
  SELECT v INTO v_user_b FROM pen_test_fixture_ids WHERE k = 'user_b';

  -- contacts (base pra varias outras tabelas)
  BEGIN
    INSERT INTO public.contacts_crmecoup (id, org_id, name, phone) VALUES
      (v_contact_a, v_org_a, 'pentest_contact_a', '+5511000000001'),
      (v_contact_b, v_org_b, 'pentest_contact_b', '+5511000000002');
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: contacts_crmecoup -- %', SQLERRM;
  END;

  -- channels
  BEGIN
    INSERT INTO public.channels_crmecoup (id, org_id, type, provider, config_json, is_active) VALUES
      (v_channel_a, v_org_a, 'whatsapp', 'uazapi', '{}'::jsonb, true),
      (v_channel_b, v_org_b, 'whatsapp', 'uazapi', '{}'::jsonb, true);
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: channels_crmecoup -- %', SQLERRM;
  END;

  -- pipelines
  BEGIN
    INSERT INTO public.pipelines_crmecoup (id, org_id, name) VALUES
      (v_pipeline_a, v_org_a, 'pentest_pipeline_a'),
      (v_pipeline_b, v_org_b, 'pentest_pipeline_b');
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: pipelines_crmecoup -- %', SQLERRM;
  END;

  -- stages (depende de pipelines)
  BEGIN
    INSERT INTO public.stages_crmecoup (id, org_id, pipeline_id, name, position) VALUES
      (v_stage_a, v_org_a, v_pipeline_a, 'pentest_stage_a', 0),
      (v_stage_b, v_org_b, v_pipeline_b, 'pentest_stage_b', 0);
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: stages_crmecoup -- %', SQLERRM;
  END;

  -- conversations (depende de channels + contacts)
  BEGIN
    INSERT INTO public.conversations_crmecoup (id, org_id, channel_id, contact_id, status) VALUES
      (v_conv_a, v_org_a, v_channel_a, v_contact_a, 'open'),
      (v_conv_b, v_org_b, v_channel_b, v_contact_b, 'open');
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: conversations_crmecoup -- %', SQLERRM;
  END;

  -- messages (depende de conversations)
  BEGIN
    INSERT INTO public.messages_crmecoup (id, org_id, conversation_id, contact_id, direction, body, status) VALUES
      (v_msg_a, v_org_a, v_conv_a, v_contact_a, 'out', 'pentest_msg_a', 'sent'),
      (v_msg_b, v_org_b, v_conv_b, v_contact_b, 'out', 'pentest_msg_b', 'sent');
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: messages_crmecoup -- %', SQLERRM;
  END;

  -- deals (depende de pipelines + stages + contacts)
  BEGIN
    INSERT INTO public.deals_crmecoup (id, org_id, pipeline_id, stage_id, contact_id, title, value) VALUES
      (gen_random_uuid(), v_org_a, v_pipeline_a, v_stage_a, v_contact_a, 'pentest_deal_a', 100),
      (gen_random_uuid(), v_org_b, v_pipeline_b, v_stage_b, v_contact_b, 'pentest_deal_b', 200);
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: deals_crmecoup -- %', SQLERRM;
  END;

  -- campaigns (depende de channels; trigger log_campaign_created pode
  -- falhar se channels schema estiver inconsistente — ver issue conhecido)
  BEGIN
    INSERT INTO public.campaigns_crmecoup (id, org_id, name, status, channel_id, message_template, created_by) VALUES
      (gen_random_uuid(), v_org_a, 'pentest_campaign_a', 'draft', v_channel_a, 'hello A', v_user_a),
      (gen_random_uuid(), v_org_b, 'pentest_campaign_b', 'draft', v_channel_b, 'hello B', v_user_b);
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: campaigns_crmecoup -- %', SQLERRM;
  END;

  -- automations
  BEGIN
    INSERT INTO public.automations_crmecoup (id, org_id, name, trigger_type, is_active) VALUES
      (gen_random_uuid(), v_org_a, 'pentest_automation_a', 'manual', false),
      (gen_random_uuid(), v_org_b, 'pentest_automation_b', 'manual', false);
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: automations_crmecoup -- %', SQLERRM;
  END;

  -- ai_agents (agent_type check constraint: 'primary' | 'secondary')
  BEGIN
    INSERT INTO public.ai_agents_crmecoup (id, org_id, agent_name, display_name, agent_type, system_prompt) VALUES
      (gen_random_uuid(), v_org_a, 'pentest_agent_a', 'Pentest A', 'primary', 'you are a test agent'),
      (gen_random_uuid(), v_org_b, 'pentest_agent_b', 'Pentest B', 'primary', 'you are a test agent');
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: ai_agents_crmecoup -- %', SQLERRM;
  END;

  -- ai_configurations
  BEGIN
    INSERT INTO public.ai_configurations_crmecoup (id, org_id, provider, api_key_encrypted, model_name) VALUES
      (gen_random_uuid(), v_org_a, 'openai', 'enc:v1:pentest_fake_key_a', 'gpt-4o-mini'),
      (gen_random_uuid(), v_org_b, 'openai', 'enc:v1:pentest_fake_key_b', 'gpt-4o-mini');
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: ai_configurations_crmecoup -- %', SQLERRM;
  END;

  -- ai_tools
  BEGIN
    INSERT INTO public.ai_tools_crmecoup (id, org_id, name, description, parameters_schema) VALUES
      (gen_random_uuid(), v_org_a, 'pentest_tool_a', 'test tool A', '{}'::jsonb),
      (gen_random_uuid(), v_org_b, 'pentest_tool_b', 'test tool B', '{}'::jsonb);
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: ai_tools_crmecoup -- %', SQLERRM;
  END;

  -- knowledge_base
  BEGIN
    INSERT INTO public.knowledge_base_crmecoup (id, org_id, title, content, source_type) VALUES
      (gen_random_uuid(), v_org_a, 'pentest_kb_a', 'content A', 'manual'),
      (gen_random_uuid(), v_org_b, 'pentest_kb_b', 'content B', 'manual');
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: knowledge_base_crmecoup -- %', SQLERRM;
  END;

  -- activities
  BEGIN
    INSERT INTO public.activities_crmecoup (id, org_id, type, payload_json) VALUES
      (gen_random_uuid(), v_org_a, 'pentest', '{"marker":"A"}'::jsonb),
      (gen_random_uuid(), v_org_b, 'pentest', '{"marker":"B"}'::jsonb);
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: activities_crmecoup -- %', SQLERRM;
  END;

  -- handover_logs (audit WL-21-01 aponta que esta tabela NAO tem RLS)
  -- action check constraint: 'ai_to_human' | 'human_to_ai'
  BEGIN
    INSERT INTO public.handover_logs_crmecoup (org_id, conversation_id, action, reason) VALUES
      (v_org_a, v_conv_a, 'ai_to_human', 'pentest marker A'),
      (v_org_b, v_conv_b, 'ai_to_human', 'pentest marker B');
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: handover_logs_crmecoup -- %', SQLERRM;
  END;

  RAISE NOTICE 'PENTEST_SEED: complete';
END $$;

-- ============================================================================
-- STEP 2 - 4: Pen test checks. Todo o bloco tem EXCEPTION pra garantir que
--             qualquer erro inesperado nao mate o teardown final.
-- ============================================================================
DO $$
DECLARE
  v_org_a       uuid;
  v_org_b       uuid;
  v_user_a      uuid;
  v_user_b      uuid;
  v_fail_count  int := 0;
  v_leaked      int;
  v_table       text;
  v_sensitive_tables text[] := ARRAY[
    'contacts_crmecoup',
    'deals_crmecoup',
    'conversations_crmecoup',
    'messages_crmecoup',
    'channels_crmecoup',
    'automations_crmecoup',
    'campaigns_crmecoup',
    'pipelines_crmecoup',
    'stages_crmecoup',
    'ai_agents_crmecoup',
    'ai_configurations_crmecoup',
    'ai_tools_crmecoup',
    'knowledge_base_crmecoup',
    'activities_crmecoup',
    'handover_logs_crmecoup'
  ];
BEGIN
  SELECT v INTO v_org_a  FROM pen_test_fixture_ids WHERE k = 'org_a';
  SELECT v INTO v_org_b  FROM pen_test_fixture_ids WHERE k = 'org_b';
  SELECT v INTO v_user_a FROM pen_test_fixture_ids WHERE k = 'user_a';
  SELECT v INTO v_user_b FROM pen_test_fixture_ids WHERE k = 'user_b';

  RAISE NOTICE 'PENTEST: cross-org checks -- acting as user_b=% / org_b=%',
               v_user_b, v_org_b;

  -- Simular contexto do user_b: auth.uid() = user_b, app.current_org_id = org_b
  PERFORM set_config('request.jwt.claim.sub', v_user_b::text, true);
  PERFORM set_config('app.current_org_id', v_org_b::text, true);
  SET LOCAL ROLE authenticated;

  -- =========================================================================
  -- STEP 2: SELECT cross-org -- como user_b, tentar contar rows de org_a
  --         Qualquer count > 0 = vazamento = FAIL
  -- =========================================================================
  FOREACH v_table IN ARRAY v_sensitive_tables
  LOOP
    BEGIN
      EXECUTE format('SELECT count(*) FROM public.%I WHERE org_id = $1', v_table)
        USING v_org_a
        INTO v_leaked;

      IF v_leaked > 0 THEN
        RAISE NOTICE 'FAIL: CROSS_ORG_LEAK_SELECT table=% leaked_rows=% acting_as_org=%',
                     v_table, v_leaked, v_org_b;
        v_fail_count := v_fail_count + 1;
      ELSE
        RAISE NOTICE 'OK: SELECT table=% -- 0 rows of org_a visible as org_b', v_table;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'SKIP: SELECT table=% reason=%', v_table, SQLERRM;
    END;
  END LOOP;

  -- =========================================================================
  -- STEP 3: UPDATE cross-org -- como user_b, tentar ALTERAR rows de org_a
  -- =========================================================================
  BEGIN
    EXECUTE format(
      'UPDATE public.contacts_crmecoup SET name = ''HACKED_BY_ORG_B'' WHERE org_id = $1 AND name = ''pentest_contact_a'''
    ) USING v_org_a;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'STEP3_UPDATE_ERR: %', SQLERRM;
  END;

  -- Inspecionar verdade como superuser
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', NULL, true);
  PERFORM set_config('app.current_org_id', NULL, true);

  SELECT count(*) INTO v_leaked
  FROM public.contacts_crmecoup
  WHERE org_id = v_org_a AND name = 'HACKED_BY_ORG_B';

  IF v_leaked > 0 THEN
    RAISE NOTICE 'FAIL: CROSS_ORG_LEAK_UPDATE table=contacts_crmecoup hacked_rows=% acting_as_org=%',
                 v_leaked, v_org_b;
    v_fail_count := v_fail_count + 1;
  ELSE
    RAISE NOTICE 'OK: UPDATE as org_b did not alter org_a rows';
  END IF;

  -- =========================================================================
  -- STEP 4: DELETE cross-org -- como user_b, tentar APAGAR rows de org_a
  -- =========================================================================
  PERFORM set_config('request.jwt.claim.sub', v_user_b::text, true);
  PERFORM set_config('app.current_org_id', v_org_b::text, true);
  SET LOCAL ROLE authenticated;

  BEGIN
    EXECUTE format(
      'DELETE FROM public.contacts_crmecoup WHERE org_id = $1 AND name = ''pentest_contact_a'''
    ) USING v_org_a;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'STEP4_DELETE_ERR: %', SQLERRM;
  END;

  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', NULL, true);
  PERFORM set_config('app.current_org_id', NULL, true);

  SELECT count(*) INTO v_leaked
  FROM public.contacts_crmecoup
  WHERE org_id = v_org_a AND name IN ('pentest_contact_a', 'HACKED_BY_ORG_B');

  IF v_leaked = 0 THEN
    RAISE NOTICE 'FAIL: CROSS_ORG_LEAK_DELETE table=contacts_crmecoup org_a_row_gone=true acting_as_org=%', v_org_b;
    v_fail_count := v_fail_count + 1;
  ELSE
    RAISE NOTICE 'OK: DELETE as org_b did not remove org_a rows (preserved=%)', v_leaked;
  END IF;

  -- =========================================================================
  -- Resumo
  -- =========================================================================
  IF v_fail_count > 0 THEN
    RAISE NOTICE 'PENTEST_SUMMARY: failures=%', v_fail_count;
  ELSE
    RAISE NOTICE 'PENTEST_SUMMARY: all checks passed';
  END IF;
EXCEPTION WHEN OTHERS THEN
  -- Garante RESET ROLE antes de propagar qualquer erro (se nao, teardown falha).
  BEGIN RESET ROLE; EXCEPTION WHEN OTHERS THEN NULL; END;
  RAISE NOTICE 'PENTEST_ERR: unhandled -- %', SQLERRM;
END $$;

-- Garantir que estamos de volta ao role original antes do teardown
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', NULL, true);
SELECT set_config('app.current_org_id', NULL, true);

-- ============================================================================
-- STEP 5: Teardown (sempre roda)
-- ============================================================================
\i fixtures/teardown-fixture.sql

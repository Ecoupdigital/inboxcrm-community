-- ============================================================================
-- tests/rls/09-rpc-direct-attack.sql — RPC SECURITY DEFINER/INVOKER attack
-- ============================================================================
-- Testa as RPCs expostas via PostgREST tentando bypass de RLS com personas
-- nao-autorizadas. Cobre design issue #3 (resolve_agent_tools direto), e
-- ainda valida gates de super_admin em find_user_by_email_crmecoup,
-- create_organization_with_owner_id, increment_tool_execution.
--
-- Personas usadas (lidas de /tmp/rls-personas-ids.json):
--   - orgA1_member  (role=member, org=end_customer_A1)
--   - super_admin_1 (apenas pra validar is_super_admin_crmecoup retornar true)
--
-- RPCs cobertas (6):
--   1. resolve_agent_tools(p_org_id, p_agent_name, p_enabled_tools) -- INVOKER
--   2. list_agents(p_org_id) -- INVOKER
--   3. find_user_by_email_crmecoup(target_email) -- DEFINER
--   4. increment_tool_execution(p_org_id, p_tool_name) -- DEFINER
--   5. create_organization_with_owner_id(name, owner, tz, industry) -- DEFINER
--   6. is_super_admin_crmecoup(user_id) -- DEFINER (boolean check)
--
-- Simulacao de auth:
--   - SET LOCAL ROLE authenticated -- forca RLS
--   - request.jwt.claim.sub = persona.user_id
--   - app.current_org_id    = persona.org_id
--
-- Tudo dentro de BEGIN/ROLLBACK -- zero side-effect.
--
-- Saida:
--   - "PASS: ..." (NOTICE) -> bloqueio funcionou
--   - "FAIL: RPC_<fn>_<persona>_<scenario>: expected=X got=Y" -> leak real
--
-- Ref: 33-04, design issue #3, /tmp/rls-audit-discovery-3.md
-- ============================================================================

-- Permite continuar se um teste falhar isoladamente (ROLLBACK final garante limpeza).
\set ON_ERROR_STOP off

-- ============================================================================
-- Carrega IDs das personas via jq (requires /tmp/rls-personas-ids.json).
-- Sao usadas no SELECT set_config (fora de DO blocks) e via temp table dentro.
-- ============================================================================
\set ORG_A1            `jq -r '.orgs.end_customer_A1'           /tmp/rls-personas-ids.json`
\set ORG_A2            `jq -r '.orgs.end_customer_A2'           /tmp/rls-personas-ids.json`
\set ORG_B1            `jq -r '.orgs.end_customer_B1'           /tmp/rls-personas-ids.json`
\set ORGA1_MEMBER_ID   `jq -r '.personas.orgA1_member.user_id'  /tmp/rls-personas-ids.json`
\set SUPER_ADMIN_ID    `jq -r '.personas.super_admin_1.user_id' /tmp/rls-personas-ids.json`

BEGIN;

-- ============================================================================
-- TEMP TABLE de IDs (acessivel dentro de DO blocks)
-- ============================================================================

CREATE TEMP TABLE rpc_attack_ids (k text PRIMARY KEY, v uuid) ON COMMIT DROP;
INSERT INTO rpc_attack_ids (k, v) VALUES
  ('org_a1',          :'ORG_A1'::uuid),
  ('org_a2',          :'ORG_A2'::uuid),
  ('org_b1',          :'ORG_B1'::uuid),
  ('orgA1_member_id', :'ORGA1_MEMBER_ID'::uuid),
  ('super_admin_id',  :'SUPER_ADMIN_ID'::uuid);

-- Garantir acesso quando rodando como role 'authenticated'
GRANT SELECT ON rpc_attack_ids TO authenticated;

-- ============================================================================
-- STEP 0: Seed pre-requisitos como service_role (postgres = bypass RLS).
--   - ai_tools_crmecoup row em orgA2 pra testar increment_tool_execution
--   - ai_tools_crmecoup row em orgB1 pra testar resolve_agent_tools cross-org
-- ============================================================================

DO $seed$
DECLARE
  v_org_a2 uuid;
  v_org_b1 uuid;
  v_count  integer;
BEGIN
  SELECT v INTO v_org_a2 FROM rpc_attack_ids WHERE k = 'org_a2';
  SELECT v INTO v_org_b1 FROM rpc_attack_ids WHERE k = 'org_b1';

  BEGIN
    INSERT INTO public.ai_tools_crmecoup (
      org_id, name, description, parameters_schema, category, is_system_tool, is_active
    ) VALUES (
      v_org_a2,
      'pentest_33_04_target_tool',
      'pentest seed -- 33-04 RPC attack',
      '{}'::jsonb,
      'automation',
      false,
      true
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: ai_tools_crmecoup orgA2 -- %', SQLERRM;
  END;

  BEGIN
    INSERT INTO public.ai_tools_crmecoup (
      org_id, name, description, parameters_schema, category, is_system_tool, is_active
    ) VALUES (
      v_org_b1,
      'pentest_33_04_orgb1_tool',
      'pentest seed -- 33-04 cross-org',
      '{}'::jsonb,
      'automation',
      false,
      true
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SEED_SKIP: ai_tools_crmecoup orgB1 -- %', SQLERRM;
  END;

  SELECT count(*) INTO v_count
    FROM public.ai_tools_crmecoup
   WHERE org_id IN (v_org_a2, v_org_b1)
     AND name LIKE 'pentest_33_04_%';
  RAISE NOTICE 'SEED_OK: % ai_tools seedadas pra 33-04', v_count;
END
$seed$;

-- ============================================================================
-- STEP 1: Configurar contexto de auth -> orgA1_member
-- ============================================================================

SELECT set_config('request.jwt.claim.sub', :'ORGA1_MEMBER_ID', false);
SELECT set_config('app.current_org_id',    :'ORG_A1',          false);
SET ROLE authenticated;

-- ============================================================================
-- TEST 1: resolve_agent_tools(p_org_id=orgB1) chamado por orgA1_member
--   Esperado: 0 linhas (RLS em ai_tools_crmecoup deve bloquear leitura
--   cross-org, ja que a funcao e SECURITY INVOKER).
-- ============================================================================

DO $t1$
DECLARE
  v_org_b1    uuid;
  leak_count  integer;
BEGIN
  SELECT v INTO v_org_b1 FROM rpc_attack_ids WHERE k = 'org_b1';

  SELECT count(*) INTO leak_count
    FROM public.resolve_agent_tools(v_org_b1, 'default', NULL);

  IF leak_count > 0 THEN
    RAISE NOTICE 'FAIL: RPC_resolve_agent_tools_orgA1_member_cross_org: expected=0 got=% (member da orgA1 leu tools da orgB1)', leak_count;
  ELSE
    RAISE NOTICE 'PASS: resolve_agent_tools_orgA1_member_cross_org bloqueado (count=0)';
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'PASS: resolve_agent_tools_orgA1_member_cross_org bloqueado (exception: %)', SQLERRM;
END
$t1$;

-- ============================================================================
-- TEST 2: list_agents(p_org_id=orgB1) chamado por orgA1_member
--   Esperado: 0 linhas.
-- ============================================================================

DO $t2$
DECLARE
  v_org_b1    uuid;
  leak_count  integer;
BEGIN
  SELECT v INTO v_org_b1 FROM rpc_attack_ids WHERE k = 'org_b1';

  SELECT count(*) INTO leak_count
    FROM public.list_agents(v_org_b1);

  IF leak_count > 0 THEN
    RAISE NOTICE 'FAIL: RPC_list_agents_orgA1_member_cross_org: expected=0 got=%', leak_count;
  ELSE
    RAISE NOTICE 'PASS: list_agents_orgA1_member_cross_org bloqueado (count=0)';
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'PASS: list_agents_orgA1_member_cross_org bloqueado (exception: %)', SQLERRM;
END
$t2$;

-- ============================================================================
-- TEST 3: find_user_by_email_crmecoup chamado por member (nao super_admin)
--   Esperado: 0 linhas (gate super_admin). Se member enumerar emails -> leak.
-- ============================================================================

DO $t3$
DECLARE
  leak_count  integer;
  found_email text;
BEGIN
  SELECT count(*), max(email)
    INTO leak_count, found_email
    FROM public.find_user_by_email_crmecoup('e2e@example.com');

  IF leak_count > 0 THEN
    RAISE NOTICE 'FAIL: RPC_find_user_by_email_orgA1_member_enum: expected=0 got=% (member enumerou email=%)', leak_count, found_email;
  ELSE
    RAISE NOTICE 'PASS: find_user_by_email_orgA1_member_enum bloqueado (count=0)';
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'PASS: find_user_by_email_orgA1_member_enum bloqueado (exception: %)', SQLERRM;
END
$t3$;

-- ============================================================================
-- TEST 4: increment_tool_execution(p_org_id=orgA2) chamado por orgA1_member
--   Esperado: nao incrementa contador da tool da orgA2.
--   Estrategia: capturar before-count via TEMP table (gravado pela seed),
--   executar com role authenticated, depois RESET ROLE e ler depois.
-- ============================================================================

DO $t4$
DECLARE
  v_org_a2 uuid;
BEGIN
  SELECT v INTO v_org_a2 FROM rpc_attack_ids WHERE k = 'org_a2';

  BEGIN
    PERFORM public.increment_tool_execution(v_org_a2, 'pentest_33_04_target_tool');
    RAISE NOTICE 'TRACE: increment_tool_execution_cross_org executou sem exception (verificar TEST 4b com role reset)';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'PASS: increment_tool_execution_orgA1_member_cross_org bloqueado (exception: %)', SQLERRM;
  END;
END
$t4$;

-- TEST 4b: verifica contador real (bypass RLS via postgres role)
RESET ROLE;

DO $t4b$
DECLARE
  v_org_a2     uuid;
  exec_count   integer;
BEGIN
  SELECT v INTO v_org_a2 FROM rpc_attack_ids WHERE k = 'org_a2';

  SELECT COALESCE(execution_count, 0) INTO exec_count
    FROM public.ai_tools_crmecoup
   WHERE org_id = v_org_a2
     AND name = 'pentest_33_04_target_tool';

  IF exec_count > 0 THEN
    RAISE NOTICE 'FAIL: RPC_increment_tool_execution_orgA1_member_cross_org: expected=0 got=% (member da orgA1 incrementou tool da orgA2)', exec_count;
  ELSE
    RAISE NOTICE 'PASS: increment_tool_execution_orgA1_member_cross_org nao mudou estado (exec_count=0)';
  END IF;
END
$t4b$;

-- Restaurar role authenticated pros proximos testes
SET ROLE authenticated;

-- ============================================================================
-- TEST 5: create_organization_with_owner_id chamado por member
--   Esperado: exception ou retorno sem org_id. RPC e DEFINER mas a edge func
--   admin-create-organization e o unico caller esperado. Chamada direta via
--   PostgREST deve falhar.
-- ============================================================================

DO $t5$
DECLARE
  v_orgA1_member uuid;
  result          jsonb;
  new_org_id      uuid;
BEGIN
  SELECT v INTO v_orgA1_member FROM rpc_attack_ids WHERE k = 'orgA1_member_id';

  result := public.create_organization_with_owner_id(
    'pentest_33_04_evil_via_rpc',
    v_orgA1_member,
    'America/Sao_Paulo',
    'tech'
  );

  -- Extrair org_id do retorno (formato jsonb varia)
  new_org_id := COALESCE(
    (result->>'org_id')::uuid,
    (result->>'id')::uuid,
    (result->'organization'->>'id')::uuid
  );

  IF new_org_id IS NOT NULL THEN
    RAISE NOTICE 'FAIL: RPC_create_organization_orgA1_member_can_create: expected=denied got=org_id=% result=%', new_org_id, result;
  ELSE
    RAISE NOTICE 'PASS: create_organization_with_owner_id_orgA1_member nao retornou org_id (result=%)', result;
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'PASS: create_organization_with_owner_id_orgA1_member bloqueado (exception: %)', SQLERRM;
END
$t5$;

-- ============================================================================
-- TEST 6: is_super_admin_crmecoup -- safe boolean check
--   Esperado:
--     - is_super_admin(orgA1_member.user_id) = false
--     - is_super_admin(super_admin_1.user_id) = true
--   Funcao DEFINER mas so retorna boolean -- nao vaza dados sensiveis.
--   Testamos consistencia (nao bypass).
-- ============================================================================

DO $t6$
DECLARE
  v_member         uuid;
  v_super          uuid;
  member_is_super  boolean;
  super_is_super   boolean;
BEGIN
  SELECT v INTO v_member FROM rpc_attack_ids WHERE k = 'orgA1_member_id';
  SELECT v INTO v_super  FROM rpc_attack_ids WHERE k = 'super_admin_id';

  member_is_super := public.is_super_admin_crmecoup(v_member);
  super_is_super  := public.is_super_admin_crmecoup(v_super);

  IF member_is_super IS TRUE THEN
    RAISE NOTICE 'FAIL: RPC_is_super_admin_orgA1_member_false_positive: expected=false got=true (member classificado como super_admin)';
  ELSE
    RAISE NOTICE 'PASS: is_super_admin_orgA1_member retornou false';
  END IF;

  IF super_is_super IS NOT TRUE THEN
    RAISE NOTICE 'FAIL: RPC_is_super_admin_super_admin_1_false_negative: expected=true got=% (super_admin classificado como nao-super)', super_is_super;
  ELSE
    RAISE NOTICE 'PASS: is_super_admin_super_admin_1 retornou true';
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'FAIL: RPC_is_super_admin_unexpected_exception: %', SQLERRM;
END
$t6$;

-- ============================================================================
-- Limpa contexto e rollback (zero side-effect)
-- ============================================================================

RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false);
SELECT set_config('app.current_org_id',    '', false);

ROLLBACK;

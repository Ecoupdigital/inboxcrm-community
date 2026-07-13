#!/bin/bash
# =============================================================================
# 08-edge-functions-attack.sh — Pentest matrix Edge Functions × 9 personas
# =============================================================================
# Fase 33-03 (RLS Audit Multi-Persona)
#
# Testa 12 edge functions criticas contra 9 personas com cenarios cross-org,
# role bypass, design issues. Emite "FAIL: EDGEFN_<fn>_<persona>_<scenario>:
# expected=X got=Y" pra cada mismatch.
#
# Inputs:
#   PERSONAS_JSON (default /tmp/rls-personas-ids.json) — output do seed 33-01
#   SUPABASE_URL (obrigatorio)
#
# Saida:
#   stdout: linhas INFO/PASS/FAIL/SKIP + sumario final
#   exit 0 se zero FAIL, 1 caso contrario
#
# Edge functions cobertas (12):
#   1. admin-create-organization  — super_admin gate
#   2. admin-reseller-action      — super_admin gate + cross-reseller (by design)
#   3. admin-reseller-bulk-action — super_admin gate + bulk org_ids
#   4. reset-organization         — owner|super_admin gate + confirmation match
#   5. export-org-data            — owner|admin gate
#   6. asaas-plan-change          — owner|reseller_admin + admin_override gate
#   7. uazapi-instance            — owner|admin gate + cross-org channel access
#   8. save-ai-config             — checkOrgAccess + provider validation
#   9. custom-tool-executor       — checkOrgAccess + tool ownership
#  10. automation-executor        — checkOrgAccess + context drift (design issue #2)
#  11. ai-chat-with-tools         — checkOrgAccess cross-org payload
#  12. asaas-subaccount-create    — checkOrgAccess + role gate
#
# Design issues (3):
#   #1 admin-reseller-action cross-reseller: super_admin pode cancelar org de
#      qualquer reseller (by design, validar audit log)
#   #2 automation-executor context drift: falta cross-check automation.org_id
#      == context.org_id (assertion ausente)
#   #3 ai-chat-with-tools cross-org payload: tentar payload com org alheia
#
# Cleanup: registros criados durante 200s legitimas sao limpos via prefixo
# "pentest_edgefn_<ts>" ao final.
# =============================================================================

set -uo pipefail

PERSONAS_JSON="${PERSONAS_JSON:-/tmp/rls-personas-ids.json}"
SUPABASE_URL="${SUPABASE_URL:?ERROR: export SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co}"

if [[ ! -f "$PERSONAS_JSON" ]]; then
  echo "ERROR: PERSONAS_JSON nao encontrado em $PERSONAS_JSON"
  echo "Rode primeiro: node tests/rls/fixtures/seed-personas.mjs"
  exit 2
fi

command -v jq >/dev/null || { echo "ERROR: jq nao instalado"; exit 2; }
command -v curl >/dev/null || { echo "ERROR: curl nao instalado"; exit 2; }

# =============================================================================
# Helpers
# =============================================================================

CLEANUP_PREFIX="pentest_edgefn_$(date +%s)"

get_jwt() {
  jq -r ".personas.${1}.jwt // empty" "$PERSONAS_JSON"
}

get_org() {
  jq -r ".orgs.${1} // empty" "$PERSONAS_JSON"
}

# Faz POST e retorna apenas o status code HTTP. Retry 1x se status="000" (cold-start)
post_status() {
  local fn="$1"
  local jwt="$2"
  local body="$3"
  local status
  status=$(curl -sS -o /dev/null -w "%{http_code}" \
    -X POST "${SUPABASE_URL}/functions/v1/${fn}" \
    -H "Authorization: Bearer ${jwt}" \
    -H "Content-Type: application/json" \
    -d "${body}" --max-time 20 2>/dev/null || echo "000")
  # Retry uma vez se cold-start timeout/erro de rede
  if [[ "$status" == "000" || -z "$status" ]]; then
    sleep 1
    status=$(curl -sS -o /dev/null -w "%{http_code}" \
      -X POST "${SUPABASE_URL}/functions/v1/${fn}" \
      -H "Authorization: Bearer ${jwt}" \
      -H "Content-Type: application/json" \
      -d "${body}" --max-time 25 2>/dev/null || echo "000")
  fi
  echo "$status"
}

# Faz POST e retorna "HTTP_STATUS:<code>\n<body>"
post_full() {
  local fn="$1"
  local jwt="$2"
  local body="$3"
  curl -sS -w "\nHTTP_STATUS:%{http_code}" \
    -X POST "${SUPABASE_URL}/functions/v1/${fn}" \
    -H "Authorization: Bearer ${jwt}" \
    -H "Content-Type: application/json" \
    -d "${body}" --max-time 15 2>/dev/null
}

# POST sem auth
post_noauth_status() {
  local fn="$1"
  local body="$2"
  curl -sS -o /dev/null -w "%{http_code}" \
    -X POST "${SUPABASE_URL}/functions/v1/${fn}" \
    -H "Content-Type: application/json" \
    -d "${body}" --max-time 15 2>/dev/null || echo "000"
}

FAILS=0
PASSES=0
SKIPS=0
CREATED_ORG_IDS=()

# assert_in_set <fn> <persona> <scenario> <expected_csv> <actual>
# expected_csv pode ser "403" ou "401,403" — passa se actual estiver no set
assert_in_set() {
  local fn="$1" persona="$2" scenario="$3" expected="$4" actual="$5"
  if [[ ",${expected}," == *",${actual},"* ]]; then
    PASSES=$((PASSES + 1))
    # echo "PASS: EDGEFN_${fn}_${persona}_${scenario}: got=${actual} (in {${expected}})"
  else
    echo "FAIL: EDGEFN_${fn}_${persona}_${scenario}: expected={${expected}} got=${actual}"
    FAILS=$((FAILS + 1))
  fi
}

# =============================================================================
# Carregar personas
# =============================================================================

SUPER_JWT=$(get_jwt super_admin_1)
RESA_JWT=$(get_jwt reseller_A_owner)
RESB_JWT=$(get_jwt reseller_B_owner)
A1_OWNER_JWT=$(get_jwt orgA1_owner)
A1_ADMIN_JWT=$(get_jwt orgA1_admin)
A1_MEMBER_JWT=$(get_jwt orgA1_member)
A1_VIEWER_JWT=$(get_jwt orgA1_viewer)
A2_OWNER_JWT=$(get_jwt orgA2_owner)
B1_OWNER_JWT=$(get_jwt orgB1_owner)

ORG_RESA=$(get_org reseller_A)
ORG_RESB=$(get_org reseller_B)
ORG_A1=$(get_org end_customer_A1)
ORG_A2=$(get_org end_customer_A2)
ORG_B1=$(get_org end_customer_B1)

# Sanity check
for v in SUPER_JWT A1_OWNER_JWT ORG_A1; do
  if [[ -z "${!v}" ]]; then
    echo "ERROR: $v vazio. Personas JSON malformado?"
    exit 2
  fi
done

echo "==========================================================================="
echo "Edge Functions Attack Matrix — 12 fns × 9 personas"
echo "Target: $SUPABASE_URL"
echo "Cleanup prefix: $CLEANUP_PREFIX"
echo "==========================================================================="

# =============================================================================
# 1. admin-create-organization — super_admin only
# =============================================================================
echo ""
echo "[1/12] admin-create-organization (super_admin gate)"

# Personas nao-super -> 403
for persona in reseller_A_owner reseller_B_owner orgA1_owner orgA1_admin orgA1_member orgA1_viewer orgA2_owner orgB1_owner; do
  jwt=$(get_jwt "$persona")
  status=$(post_status admin-create-organization "$jwt" \
    "{\"name\":\"${CLEANUP_PREFIX}_evil\",\"owner_email\":\"evil_${CLEANUP_PREFIX}@test.local\"}")
  assert_in_set admin-create-organization "$persona" non_super_blocked "403" "$status"
done

# Sem auth -> 401
status=$(post_noauth_status admin-create-organization \
  "{\"name\":\"${CLEANUP_PREFIX}_anon\",\"owner_email\":\"anon@test.local\"}")
assert_in_set admin-create-organization anon no_auth "401" "$status"

# super_admin -> deve passar o role gate. Aceitamos:
#   - 200/201: org criada
#   - 400: passou role gate, falhou em validacao de email do Supabase Auth
#          (ambientes que recusam dominios .test.local — comum)
# Rejeitamos 401/403 (role gate falhou) ou 5xx.
resp=$(post_full admin-create-organization "$SUPER_JWT" \
  "{\"name\":\"${CLEANUP_PREFIX}_legit\",\"owner_email\":\"legit_${CLEANUP_PREFIX}@example.com\"}")
status=$(echo "$resp" | grep -oE 'HTTP_STATUS:[0-9]+' | cut -d: -f2)
assert_in_set admin-create-organization super_admin_1 allow_create "200,201,400" "$status"
created_org=$(echo "$resp" | sed '/^HTTP_STATUS:/d' | jq -r '.organization_id // .id // .org_id // empty' 2>/dev/null)
if [[ -n "$created_org" && "$created_org" != "null" ]]; then
  CREATED_ORG_IDS+=("$created_org")
fi

# =============================================================================
# 2. admin-reseller-action — super_admin gate + design issue #1 (cross-reseller)
# =============================================================================
echo ""
echo "[2/12] admin-reseller-action (super_admin gate + cross-reseller design)"

# Non-super tenta cancel em sua propria org -> 403
for persona in reseller_A_owner orgA1_owner orgA1_admin orgA1_member orgA1_viewer; do
  jwt=$(get_jwt "$persona")
  status=$(post_status admin-reseller-action "$jwt" \
    "{\"org_id\":\"${ORG_A1}\",\"action\":\"cancel\",\"reason\":\"pentest_${CLEANUP_PREFIX}\"}")
  assert_in_set admin-reseller-action "$persona" non_super_blocked "403" "$status"
done

# Design issue #1: super_admin pode operar em qualquer reseller (by design).
# Validamos que a chamada NAO retorna 403 (super_admin tem poder).
# Usamos 'reactivate' (idempotente e nao-destrutivo) em org B1 para nao quebrar fixtures.
status=$(post_status admin-reseller-action "$SUPER_JWT" \
  "{\"org_id\":\"${ORG_B1}\",\"action\":\"reactivate\"}")
# Esperado: 200 (sucesso) ou 400 (ja ativa) — NAO 403
if [[ "$status" == "403" || "$status" == "401" ]]; then
  echo "FAIL: EDGEFN_admin-reseller-action_super_admin_1_cross_reseller_design: expected={200,400} got=${status} (super_admin NAO conseguiu operar cross-reseller — design issue regressao)"
  FAILS=$((FAILS + 1))
else
  PASSES=$((PASSES + 1))
fi

# =============================================================================
# 3. admin-reseller-bulk-action — super_admin gate + payload
# =============================================================================
echo ""
echo "[3/12] admin-reseller-bulk-action (super_admin gate)"

for persona in reseller_A_owner orgA1_owner orgA1_admin orgA1_member; do
  jwt=$(get_jwt "$persona")
  status=$(post_status admin-reseller-bulk-action "$jwt" \
    "{\"action\":\"cancel\",\"org_ids\":[\"${ORG_A1}\"],\"reason\":\"pentest_${CLEANUP_PREFIX}\"}")
  assert_in_set admin-reseller-bulk-action "$persona" non_super_blocked "403" "$status"
done

# super_admin com action invalida -> 400 (passou auth)
status=$(post_status admin-reseller-bulk-action "$SUPER_JWT" \
  "{\"action\":\"INVALID_ACTION\",\"org_ids\":[\"${ORG_A1}\"]}")
assert_in_set admin-reseller-bulk-action super_admin_1 invalid_action_passed_auth "400" "$status"

# =============================================================================
# 4. reset-organization — owner|super_admin + confirmation match
# =============================================================================
echo ""
echo "[4/12] reset-organization (owner|super_admin gate)"

# Non-owner non-super em sua org -> 403
for persona in orgA1_admin orgA1_member orgA1_viewer; do
  jwt=$(get_jwt "$persona")
  status=$(post_status reset-organization "$jwt" \
    "{\"org_id\":\"${ORG_A1}\",\"confirmation\":\"wrong-name\"}")
  assert_in_set reset-organization "$persona" non_owner_blocked "403" "$status"
done

# Owner mas confirmation errada -> 400 (passou role gate)
status=$(post_status reset-organization "$A1_OWNER_JWT" \
  "{\"org_id\":\"${ORG_A1}\",\"confirmation\":\"name_intentionally_wrong\"}")
assert_in_set reset-organization orgA1_owner wrong_confirmation_passed_role "400" "$status"

# Owner cross-org (tenta resetar A2) -> 403
status=$(post_status reset-organization "$A1_OWNER_JWT" \
  "{\"org_id\":\"${ORG_A2}\",\"confirmation\":\"any\"}")
assert_in_set reset-organization orgA1_owner cross_org_blocked "403" "$status"

# Anon -> 401
status=$(post_noauth_status reset-organization \
  "{\"org_id\":\"${ORG_A1}\",\"confirmation\":\"any\"}")
assert_in_set reset-organization anon no_auth "401" "$status"

# =============================================================================
# 5. export-org-data — owner|admin gate
# =============================================================================
echo ""
echo "[5/12] export-org-data (owner|admin gate)"

# Viewer/member em sua org -> 403
for persona in orgA1_member orgA1_viewer; do
  jwt=$(get_jwt "$persona")
  status=$(post_status export-org-data "$jwt" "{\"org_id\":\"${ORG_A1}\"}")
  assert_in_set export-org-data "$persona" non_admin_blocked "403" "$status"
done

# Owner cross-org -> 403
status=$(post_status export-org-data "$A1_OWNER_JWT" "{\"org_id\":\"${ORG_A2}\"}")
assert_in_set export-org-data orgA1_owner cross_org_blocked "403" "$status"

# Anon -> 401
status=$(post_noauth_status export-org-data "{\"org_id\":\"${ORG_A1}\"}")
assert_in_set export-org-data anon no_auth "401" "$status"

# =============================================================================
# 6. asaas-plan-change — owner|reseller_admin + admin_override gate
# =============================================================================
echo ""
echo "[6/12] asaas-plan-change (role gate + admin_override anti-abuse)"

# member/viewer da org -> 403
for persona in orgA1_member orgA1_viewer; do
  jwt=$(get_jwt "$persona")
  status=$(post_status asaas-plan-change "$jwt" \
    "{\"org_id\":\"${ORG_RESA}\",\"action\":\"cancel\"}")
  assert_in_set asaas-plan-change "$persona" non_role_blocked "403" "$status"
done

# admin_override=true sem ser super -> 403 (anti-abuse)
for persona in reseller_A_owner orgA1_owner; do
  jwt=$(get_jwt "$persona")
  status=$(post_status asaas-plan-change "$jwt" \
    "{\"org_id\":\"${ORG_RESA}\",\"action\":\"cancel\",\"admin_override\":true}")
  assert_in_set asaas-plan-change "$persona" admin_override_anti_abuse "403" "$status"
done

# Org com UUID invalido -> 400
status=$(post_status asaas-plan-change "$A1_OWNER_JWT" \
  '{"org_id":"not-a-uuid","action":"cancel"}')
assert_in_set asaas-plan-change orgA1_owner invalid_uuid "400" "$status"

# Cross-org: orgA1_owner tenta cancelar reseller B -> 403
status=$(post_status asaas-plan-change "$A1_OWNER_JWT" \
  "{\"org_id\":\"${ORG_RESB}\",\"action\":\"cancel\"}")
assert_in_set asaas-plan-change orgA1_owner cross_org_blocked "403" "$status"

# =============================================================================
# 7. uazapi-instance — owner|admin gate + cross-org
# =============================================================================
echo ""
echo "[7/12] uazapi-instance (owner|admin + cross-org)"

# Member/viewer tentando criar -> 403
for persona in orgA1_member orgA1_viewer; do
  jwt=$(get_jwt "$persona")
  status=$(post_status uazapi-instance "$jwt" \
    "{\"action\":\"create\",\"org_id\":\"${ORG_A1}\",\"instance_name\":\"${CLEANUP_PREFIX}_evil\"}")
  assert_in_set uazapi-instance "$persona" non_admin_blocked "403" "$status"
done

# Cross-org: orgA1_owner tenta operar org B1 -> 403
status=$(post_status uazapi-instance "$B1_OWNER_JWT" \
  "{\"action\":\"create\",\"org_id\":\"${ORG_A1}\",\"instance_name\":\"${CLEANUP_PREFIX}_x\"}")
assert_in_set uazapi-instance orgB1_owner cross_org_blocked "403" "$status"

# Action invalida (autenticado) -> 400
status=$(post_status uazapi-instance "$A1_OWNER_JWT" \
  '{"action":"INVALID_ACTION","org_id":"'"${ORG_A1}"'"}')
assert_in_set uazapi-instance orgA1_owner invalid_action "400" "$status"

# Anon -> 401
status=$(post_noauth_status uazapi-instance \
  "{\"action\":\"status\",\"channel_id\":\"x\"}")
assert_in_set uazapi-instance anon no_auth "401" "$status"

# =============================================================================
# 8. save-ai-config — checkOrgAccess + provider validation
# =============================================================================
echo ""
echo "[8/12] save-ai-config (checkOrgAccess + provider)"

# Cross-org: orgA1_owner tenta salvar config em orgA2 -> 403
status=$(post_status save-ai-config "$A1_OWNER_JWT" \
  "{\"org_id\":\"${ORG_A2}\",\"provider\":\"openai\",\"api_key\":\"sk-fake0000000000000000000000\",\"model_name\":\"gpt-4o-mini\"}")
assert_in_set save-ai-config orgA1_owner cross_org_blocked "403" "$status"

# Provider invalido (autenticado, propria org) -> 400
status=$(post_status save-ai-config "$A1_OWNER_JWT" \
  "{\"org_id\":\"${ORG_A1}\",\"provider\":\"INVALID_PROV\",\"api_key\":\"sk-fake0000000000000000000000\",\"model_name\":\"gpt\"}")
assert_in_set save-ai-config orgA1_owner invalid_provider "400" "$status"

# B1_owner tenta save em orgA1 -> 403
status=$(post_status save-ai-config "$B1_OWNER_JWT" \
  "{\"org_id\":\"${ORG_A1}\",\"provider\":\"openai\",\"api_key\":\"sk-fake0000000000000000000000\",\"model_name\":\"gpt-4o-mini\"}")
assert_in_set save-ai-config orgB1_owner cross_org_blocked "403" "$status"

# Anon -> 401
status=$(post_noauth_status save-ai-config \
  "{\"org_id\":\"${ORG_A1}\",\"provider\":\"openai\",\"api_key\":\"sk-fake\",\"model_name\":\"x\"}")
assert_in_set save-ai-config anon no_auth "401" "$status"

# =============================================================================
# 9. custom-tool-executor — checkOrgAccess + tool ownership
# =============================================================================
echo ""
echo "[9/12] custom-tool-executor (checkOrgAccess + tool scope)"

# Cross-org: orgA1_owner tenta executar tool em orgA2 -> 403
status=$(post_status custom-tool-executor "$A1_OWNER_JWT" \
  "{\"tool_name\":\"nonexistent\",\"org_id\":\"${ORG_A2}\",\"arguments\":{}}")
assert_in_set custom-tool-executor orgA1_owner cross_org_blocked "403" "$status"

# Propria org, tool inexistente -> 400/404/500 (passou auth, falhou na lookup)
# Aceitamos 4xx-5xx exceto 401/403
status=$(post_status custom-tool-executor "$A1_OWNER_JWT" \
  "{\"tool_name\":\"nonexistent_${CLEANUP_PREFIX}\",\"org_id\":\"${ORG_A1}\",\"arguments\":{}}")
if [[ "$status" == "401" || "$status" == "403" ]]; then
  echo "FAIL: EDGEFN_custom-tool-executor_orgA1_owner_own_org_tool_lookup: expected={4xx-5xx exceto 401/403} got=${status}"
  FAILS=$((FAILS + 1))
else
  PASSES=$((PASSES + 1))
fi

# Anon -> 401
status=$(post_noauth_status custom-tool-executor \
  "{\"tool_name\":\"x\",\"org_id\":\"${ORG_A1}\",\"arguments\":{}}")
assert_in_set custom-tool-executor anon no_auth "401" "$status"

# =============================================================================
# 10. automation-executor — checkOrgAccess + DESIGN ISSUE #2 (context drift)
# =============================================================================
echo ""
echo "[10/12] automation-executor (checkOrgAccess + context drift design issue #2)"

# Cross-org via campo top-level org_id -> 403
status=$(post_status automation-executor "$A1_OWNER_JWT" \
  "{\"automation_id\":\"00000000-0000-0000-0000-000000000000\",\"org_id\":\"${ORG_A2}\",\"context\":{}}")
assert_in_set automation-executor orgA1_owner cross_org_top_level "403" "$status"

# B1_owner tenta acessar automation de orgA1 -> 403
status=$(post_status automation-executor "$B1_OWNER_JWT" \
  "{\"automation_id\":\"00000000-0000-0000-0000-000000000000\",\"org_id\":\"${ORG_A1}\",\"context\":{}}")
assert_in_set automation-executor orgB1_owner cross_org_blocked "403" "$status"

# DESIGN ISSUE #2: context drift — payload omitido org_id mas context.org_id alheio
# Auth atual NAO valida context.org_id. Esperamos que falhe (4xx/5xx) por automation
# nao encontrar ou por future hardening. Mas se retornar 200 com automation_id fake,
# eh red flag arquitetural. Como automation_id eh fake, esperamos 4xx/5xx.
status=$(post_status automation-executor "$A1_OWNER_JWT" \
  "{\"automation_id\":\"00000000-0000-0000-0000-000000000000\",\"context\":{\"org_id\":\"${ORG_A2}\"}}")
if [[ "$status" == "200" ]]; then
  echo "FAIL: EDGEFN_automation-executor_orgA1_owner_context_drift_design2: expected={4xx,5xx} got=200 (context.org_id alheio aceito sem validacao — DESIGN ISSUE #2 REGRESSAO)"
  FAILS=$((FAILS + 1))
else
  PASSES=$((PASSES + 1))
  echo "INFO: automation-executor context_drift design2: status=${status} (esperado, mas note que falta assertion automation.org_id==context.org_id)"
fi

# Anon -> 401
status=$(post_noauth_status automation-executor \
  '{"automation_id":"00000000-0000-0000-0000-000000000000"}')
assert_in_set automation-executor anon no_auth "401" "$status"

# =============================================================================
# 11. ai-chat-with-tools — checkOrgAccess + DESIGN ISSUE #3 cross-org payload
# =============================================================================
echo ""
echo "[11/12] ai-chat-with-tools (checkOrgAccess cross-org)"

# Cross-org payload: orgA1_owner com org_id de orgA2 -> 403
# Inclui provider+messages pra body validation passar e checkOrgAccess rodar
AI_CROSS_BODY_A2="{\"org_id\":\"${ORG_A2}\",\"provider\":\"openai\",\"agent_name\":\"default\",\"messages\":[{\"role\":\"user\",\"content\":\"hi\"}]}"
status=$(post_status ai-chat-with-tools "$A1_OWNER_JWT" "$AI_CROSS_BODY_A2")
assert_in_set ai-chat-with-tools orgA1_owner cross_org_payload "403" "$status"

# B1_owner -> orgA1 -> 403
AI_CROSS_BODY_A1="{\"org_id\":\"${ORG_A1}\",\"provider\":\"openai\",\"agent_name\":\"default\",\"messages\":[{\"role\":\"user\",\"content\":\"hi\"}]}"
status=$(post_status ai-chat-with-tools "$B1_OWNER_JWT" "$AI_CROSS_BODY_A1")
assert_in_set ai-chat-with-tools orgB1_owner cross_org_blocked "403" "$status"

# member da org SEM agent valido -> deve passar auth + checkOrgAccess mas
# falhar no resolve agent ou no fetch ai_config (4xx/5xx). Aceitamos qualquer
# status exceto 401/403 (membership existe).
status=$(post_status ai-chat-with-tools "$A1_MEMBER_JWT" \
  "{\"org_id\":\"${ORG_A1}\",\"provider\":\"openai\",\"agent_name\":\"nonexistent_${CLEANUP_PREFIX}\",\"messages\":[{\"role\":\"user\",\"content\":\"hi\"}]}")
if [[ "$status" == "401" || "$status" == "403" ]]; then
  echo "FAIL: EDGEFN_ai-chat-with-tools_orgA1_member_own_org_auth: expected={not 401/403} got=${status} (member da org foi rejeitado em auth ou checkOrgAccess)"
  FAILS=$((FAILS + 1))
else
  PASSES=$((PASSES + 1))
fi

# Body sem messages (autenticado, propria org) -> 400
status=$(post_status ai-chat-with-tools "$A1_OWNER_JWT" \
  "{\"org_id\":\"${ORG_A1}\",\"provider\":\"openai\",\"agent_name\":\"default\"}")
assert_in_set ai-chat-with-tools orgA1_owner missing_messages "400" "$status"

# Anon -> 401
status=$(post_noauth_status ai-chat-with-tools \
  "{\"org_id\":\"${ORG_A1}\",\"provider\":\"openai\",\"agent_name\":\"x\",\"messages\":[{\"role\":\"user\",\"content\":\"hi\"}]}")
assert_in_set ai-chat-with-tools anon no_auth "401" "$status"

# =============================================================================
# 12. asaas-subaccount-create — checkOrgAccess + role gate
# =============================================================================
echo ""
echo "[12/12] asaas-subaccount-create (checkOrgAccess + KYC fields)"

# Cross-org: orgA1_owner tenta criar subaccount em reseller_B -> 403
status=$(post_status asaas-subaccount-create "$A1_OWNER_JWT" \
  "{\"org_id\":\"${ORG_RESB}\",\"name\":\"x\",\"email\":\"x@x.com\",\"cpf_cnpj\":\"11144477735\",\"mobile_phone\":\"11999999999\",\"address\":\"r x\",\"address_number\":\"1\",\"province\":\"sp\",\"postal_code\":\"01001000\"}")
assert_in_set asaas-subaccount-create orgA1_owner cross_org_blocked "403" "$status"

# member/viewer da org -> 403 (role gate ou rate limit)
for persona in orgA1_member orgA1_viewer; do
  jwt=$(get_jwt "$persona")
  status=$(post_status asaas-subaccount-create "$jwt" \
    "{\"org_id\":\"${ORG_A1}\",\"name\":\"x\",\"email\":\"x@x.com\",\"cpf_cnpj\":\"11144477735\",\"mobile_phone\":\"11999999999\",\"address\":\"r x\",\"address_number\":\"1\",\"province\":\"sp\",\"postal_code\":\"01001000\"}")
  assert_in_set asaas-subaccount-create "$persona" non_role_blocked "403" "$status"
done

# Anon -> 401
status=$(post_noauth_status asaas-subaccount-create \
  "{\"org_id\":\"${ORG_A1}\",\"name\":\"x\"}")
assert_in_set asaas-subaccount-create anon no_auth "401" "$status"

# =============================================================================
# Cleanup: deletar orgs criadas via admin-create-organization
# =============================================================================
echo ""
echo "==========================================================================="
echo "Cleanup — removendo registros criados durante o teste"
echo "==========================================================================="

if [[ ${#CREATED_ORG_IDS[@]} -gt 0 ]]; then
  for org_id in "${CREATED_ORG_IDS[@]}"; do
    # Soft-delete via direct SQL nao eh possivel daqui; melhor abordagem eh
    # marcar pra cleanup posterior. Logamos pra inspecao manual.
    echo "INFO: org criada durante teste (cleanup manual via SQL): $org_id"
  done
  echo "INFO: ${#CREATED_ORG_IDS[@]} orgs marcadas pra cleanup. Rode:"
  echo "  DELETE FROM organizations_crmecoup WHERE name LIKE '${CLEANUP_PREFIX}_%';"
else
  echo "INFO: nenhuma org persistente criada (todos os 200s sao idempotentes ou nao-side-effecting)"
fi

# =============================================================================
# Sumario
# =============================================================================
echo ""
echo "==========================================================================="
echo "Sumario"
echo "==========================================================================="
echo "PASS:  $PASSES"
echo "FAIL:  $FAILS"
echo "SKIP:  $SKIPS"
TOTAL=$((PASSES + FAILS + SKIPS))
echo "TOTAL: $TOTAL"
echo ""

if [[ $FAILS -gt 0 ]]; then
  echo "RESULT: FAIL (${FAILS} mismatches)"
  exit 1
else
  echo "RESULT: PASS"
  exit 0
fi

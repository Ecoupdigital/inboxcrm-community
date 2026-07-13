#!/usr/bin/env bash
# Roda suite completa em PRODUÇÃO com dados reais do Jonathan.
#
# Segurança:
# - NÃO roda seed (não toca dados existentes)
# - Todo objeto criado leva prefixo [E2E] pra cleanup seguro
# - Cleanup só apaga o que começa com [E2E]
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$ROOT_DIR"

if [[ -f "tests/.env.test" ]]; then
  set -a; source tests/.env.test; set +a
fi

: "${E2E_EMAIL:?E2E_EMAIL não setado em tests/.env.test}"
: "${UAZAPI_INSTANCE_TOKEN:?UAZAPI_INSTANCE_TOKEN não setado}"

echo "════════════════════════════════════════════════════════════"
echo " Inbox Deal Flow — E2E contra PROD (dados reais)"
echo " Login:   $E2E_EMAIL"
echo " Org:     ${E2E_ORG_NAME:-?}"
echo " UazAPI:  $UAZAPI_CONNECTED_NUMBER ↔ $E2E_PERSONAL_NUMBER"
echo " Prefixo: ${E2E_PREFIX:-[E2E]}"
echo "════════════════════════════════════════════════════════════"

START=$SECONDS
FAILED=()

run_stage() {
  local name="$1"; shift
  echo ""
  echo "━━━ $name ━━━"
  if ! "$@"; then
    FAILED+=("$name")
    echo "❌ $name falhou"
  else
    echo "✅ $name OK"
  fi
}

# A — RLS read-only (não cria dados, só valida estrutura)
run_stage "A — RLS read-only"  bash tests/rls/run.sh

# B — Edge Functions (só verifica auth/validação, não dispara side effects)
run_stage "B — Edge Functions" bash tests/functions/run.sh

# C — Frontend smoke (login + carrega cada rota)
run_stage "C — Frontend smoke" npm run test:e2e -- tests/e2e/00-smoke tests/e2e/10-inbox tests/e2e/20-crm tests/e2e/30-contacts tests/e2e/40-campaigns tests/e2e/80-settings

# G — Jornadas REAIS (usa UazAPI + chat Jonathan Renan)
run_stage "G — Jornadas reais" npm run test:e2e -- tests/e2e/90-journeys

# Cleanup (lista — você decide se apaga)
echo ""
echo "━━━ Cleanup (dry-run) ━━━"
node tests/utils/cleanup.mjs || true

DURATION=$((SECONDS - START))
echo ""
echo "════════════════════════════════════════════════════════════"
echo " Duração: ${DURATION}s"
if [[ ${#FAILED[@]} -gt 0 ]]; then
  echo " ❌ Falhas: ${FAILED[*]}"
  exit 1
fi
echo " ✅ Todas as camadas passaram"
echo " ℹ️  Pra apagar objetos [E2E]: node tests/utils/cleanup.mjs --delete"
echo "════════════════════════════════════════════════════════════"

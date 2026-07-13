#!/usr/bin/env bash
# Testa todas as 27 Edge Functions contra o Supabase configurado.
# Cada .test.sh retorna 0 (pass) ou !=0 (fail).
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"

if [[ -f "$ROOT_DIR/tests/.env.test" ]]; then
  set -a; source "$ROOT_DIR/tests/.env.test"; set +a
fi

: "${SUPABASE_URL:?SUPABASE_URL não setado}"
: "${SUPABASE_ANON_KEY:?SUPABASE_ANON_KEY não setado}"

export FN_BASE="$SUPABASE_URL/functions/v1"
export ANON="$SUPABASE_ANON_KEY"
export SERVICE="${SUPABASE_SERVICE_ROLE_KEY:-}"

PASS=0
FAIL=0
FAILED_TESTS=()

echo "━━━ Edge Functions Tests ━━━"
echo "Base: $FN_BASE"
echo ""

for test in "$SCRIPT_DIR"/*.test.sh; do
  [[ -f "$test" ]] || continue
  name=$(basename "$test" .test.sh)
  printf "  %-40s " "$name"
  if bash "$test" >/tmp/fn-test-"$name".log 2>&1; then
    echo "✓"
    PASS=$((PASS+1))
  else
    echo "✗"
    FAIL=$((FAIL+1))
    FAILED_TESTS+=("$name")
  fi
done

echo ""
echo "━━━ Resultado ━━━"
echo "Pass: $PASS"
echo "Fail: $FAIL"
if [[ $FAIL -gt 0 ]]; then
  echo ""
  echo "Falhas:"
  for t in "${FAILED_TESTS[@]}"; do
    echo "  - $t  (log: /tmp/fn-test-$t.log)"
  done
  exit 1
fi

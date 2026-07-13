#!/usr/bin/env bash
# Suite RLS — valida isolamento multi-tenant em todas as tabelas _crmecoup/_ecoup.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"

if [[ -f "$ROOT_DIR/tests/.env.test" ]]; then
  set -a; source "$ROOT_DIR/tests/.env.test"; set +a
fi

: "${SUPABASE_DB_URL:?SUPABASE_DB_URL não setado}"

# Audit mode (discovery, nao bloqueia CI):
#   RLS_AUDIT_ONLY=1 bash tests/rls/run.sh
if [[ "${RLS_AUDIT_ONLY:-0}" == "1" ]]; then
  echo "━━━ RLS Audit (discovery mode) ━━━"
  psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -At -f "$SCRIPT_DIR/audit.sql" 2>&1 \
    | tee /tmp/rls-audit-raw.txt
  echo ""
  echo "Raw output: /tmp/rls-audit-raw.txt"
  echo "Relatorio:  .plano/fases/21-hardening-multi-tenant/RLS-AUDIT.md"
  exit 0
fi

echo "━━━ RLS Test Suite ━━━"

FAIL=0
for f in "$SCRIPT_DIR"/*.sql; do
  [[ -f "$f" ]] || continue
  # audit.sql nao e teste — skip no modo normal
  [[ "$(basename "$f")" == "audit.sql" ]] && continue
  name=$(basename "$f" .sql)
  printf "  %-40s " "$name"
  # Rodar a partir do SCRIPT_DIR pra permitir `\i fixtures/setup-fixture.sql`
  # com caminho relativo (usado pelo 03-cross-org-pen-test.sql).
  if out=$(cd "$SCRIPT_DIR" && psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -At -f "$(basename "$f")" 2>&1); then
    # Qualquer ocorrencia de "FAIL:" no output -> suite falhou. Psql emite
    # `RAISE NOTICE 'FAIL: ...'` como `psql:file:NN: NOTICE:  FAIL: ...`,
    # entao nao conseguimos ancorar a ^ (inicio de linha). Grep por "FAIL:"
    # em qualquer posicao usando delimitacao de palavra (\b).
    if echo "$out" | grep -qE '\bFAIL:'; then
      echo "✗"
      echo "$out" | grep -E '\bFAIL:' | sed 's/^/      /'
      FAIL=$((FAIL+1))
    else
      echo "✓"
    fi
  else
    # Nao permitir SEED_SKIP/PENTEST_SUMMARY: failures=N ser confundido com
    # pass quando psql retorna erro (ex: statement fora de DO block falhou).
    echo "✗ (psql error)"
    echo "$out" | tail -10 | sed 's/^/      /'
    FAIL=$((FAIL+1))
  fi
done

echo ""
if [[ $FAIL -gt 0 ]]; then
  echo "❌ $FAIL suite(s) com falha"
  exit 1
fi
echo "✅ RLS OK"

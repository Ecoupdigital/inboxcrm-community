#!/usr/bin/env bash
# tests/rls/run-matrix.sh
#
# Orquestrador end-to-end da matriz de pen test RLS multi-persona (Fase 33).
#
# Pipeline:
#   wave 0: seed (cria 9 personas + 5 orgs em prod via Supabase Admin API)
#   wave 1: 6 scripts em PARALELO
#     - 07-matrix-personas.sql       (matriz NEGATIVA: cross-org deny)
#     - 08-edge-functions-attack.sh  (admin-* + reseller-* + asaas-* endpoints)
#     - 09-rpc-direct-attack.sql     (chamadas diretas a RPCs sensiveis)
#     - 10-webhook-forge.sh          (webhooks forjados: asaas, instagram, uazapi)
#     - 11-cron-audit.sql            (pg_cron jobs + retention policies)
#     - 12-positive-matrix.sql       (matriz POSITIVA: persona x CRUD na propria org -- fase 37)
#   wave 2: reporter (gera RLS_AUDIT_REPORT.md + opcionalmente abre GitHub issues)
#   teardown: garantido por trap EXIT (limpa fixtures prefixo `pentest_matrix_`)
#
# Tempo alvo: <5min total.
#
# Uso:
#   bash tests/rls/run-matrix.sh
#
# Exit code:
#   0  -> zero FAILs em todos os 5 outputs
#   >0 -> >=1 FAIL detectado (ver tests/rls/report/RLS_AUDIT_REPORT.md)
#
# Variaveis de ambiente (carregadas de tests/.env.test se existir):
#   SUPABASE_URL
#   SUPABASE_SERVICE_ROLE_KEY
#   SUPABASE_DB_URL
#
# IMPORTANTE: roda contra o banco apontado por SUPABASE_DB_URL. Em prod,
# isso inclui o projeto `YOUR_PROJECT_REF`. As fixtures usam prefixo
# `pentest_matrix_` e sao removidas no teardown, mas qualquer aborto
# inesperado pode deixar rastros — re-rodar `node tests/rls/fixtures/teardown-personas.mjs --all`
# para limpar manualmente.

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"

cd "$ROOT_DIR"

# ---------------------------------------------------------------------------
# Env
# ---------------------------------------------------------------------------
if [[ -f tests/.env.test ]]; then
  set -a; source tests/.env.test; set +a
fi

: "${SUPABASE_URL:?SUPABASE_URL required (set in tests/.env.test)}"
: "${SUPABASE_SERVICE_ROLE_KEY:?SUPABASE_SERVICE_ROLE_KEY required (set in tests/.env.test)}"
: "${SUPABASE_DB_URL:?SUPABASE_DB_URL required (set in tests/.env.test)}"

# ---------------------------------------------------------------------------
# Output dir
# ---------------------------------------------------------------------------
TS=$(date +%s)
OUT_DIR="/tmp/rls-matrix-${TS}"
mkdir -p "$OUT_DIR"

echo "━━━ RLS Matrix Pen Test (Fase 33) ━━━"
echo "Output dir: $OUT_DIR"
echo "DB:         $(echo "$SUPABASE_DB_URL" | sed -E 's|(://[^:]+:)[^@]+(@)|\1***\2|')"
echo ""

# ---------------------------------------------------------------------------
# Teardown garantido (trap EXIT)
# ---------------------------------------------------------------------------
cleanup() {
  local exit_code=$?
  echo ""
  echo "━━━ Teardown (fixtures pentest_matrix_*) ━━━"
  # --all garante limpeza mesmo se /tmp/rls-personas-ids.json sumiu.
  # `|| true` impede que falha do teardown sobrescreva o exit code original.
  node tests/rls/fixtures/teardown-personas.mjs --all 2>&1 | tail -10 || true
  exit $exit_code
}
trap cleanup EXIT

# ---------------------------------------------------------------------------
# Wave 0: Seed personas
# ---------------------------------------------------------------------------
echo "━━━ Wave 0: Seed Personas ━━━"
SEED_START=$(date +%s)
if ! node tests/rls/fixtures/seed-personas.mjs 2>&1 | tee "$OUT_DIR/seed.log"; then
  echo ""
  echo "❌ FATAL: seed-personas.mjs falhou (exit nao-zero)"
  exit 1
fi
if [[ ! -f /tmp/rls-personas-ids.json ]]; then
  echo ""
  echo "❌ FATAL: /tmp/rls-personas-ids.json nao foi criado pelo seed"
  exit 1
fi
SEED_ELAPSED=$(( $(date +%s) - SEED_START ))
echo "Seed OK em ${SEED_ELAPSED}s"
echo ""

# ---------------------------------------------------------------------------
# Wave 1: 5 scripts em paralelo
# ---------------------------------------------------------------------------
echo "━━━ Wave 1: Parallel Tests (5 scripts) ━━━"
WAVE1_START=$(date +%s)

# Cada script ja sabe ler /tmp/rls-personas-ids.json e tests/.env.test.
# psql usa ON_ERROR_STOP=1 pra falhar cedo em erros de SQL.

psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -At \
  -f "$SCRIPT_DIR/07-matrix-personas.sql" \
  > "$OUT_DIR/07-matrix-personas.out" 2>&1 &
PID_07=$!

bash "$SCRIPT_DIR/08-edge-functions-attack.sh" \
  > "$OUT_DIR/08-edge-functions-attack.out" 2>&1 &
PID_08=$!

psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -At \
  -f "$SCRIPT_DIR/09-rpc-direct-attack.sql" \
  > "$OUT_DIR/09-rpc-direct-attack.out" 2>&1 &
PID_09=$!

bash "$SCRIPT_DIR/10-webhook-forge.sh" \
  > "$OUT_DIR/10-webhook-forge.out" 2>&1 &
PID_10=$!

psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -At \
  -f "$SCRIPT_DIR/11-cron-audit.sql" \
  > "$OUT_DIR/11-cron-audit.out" 2>&1 &
PID_11=$!

# 12-positive-matrix.sql -- nao usa ON_ERROR_STOP pois SAVEPOINTs/sub-tx
# precisam continuar apos erros locais (BEGIN..EXCEPTION). Padrao do 07.
psql "$SUPABASE_DB_URL" -At \
  -f "$SCRIPT_DIR/12-positive-matrix.sql" \
  > "$OUT_DIR/12-positive-matrix.out" 2>&1 &
PID_12=$!

# 13-session-security-regression.sql -- guards do loop a50/a51 (views/matviews/SECDEF/cron/etc).
# Read-only (metadata/ACL), independe do fixture de personas. ON_ERROR_STOP=1 (padrao 07/09/11).
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -At \
  -f "$SCRIPT_DIR/13-session-security-regression.sql" \
  > "$OUT_DIR/13-session-security-regression.out" 2>&1 &
PID_13=$!

echo "  PIDs: 07=$PID_07 08=$PID_08 09=$PID_09 10=$PID_10 11=$PID_11 12=$PID_12 13=$PID_13"
echo "  Aguardando..."

# `wait <pid>` retorna o exit code daquele pid. Coletamos cada um para
# distinguir "psql crashou" de "psql rodou e emitiu FAILs". `set +e` evita
# que `pipefail` mate a suite prematuramente.
set +e
wait $PID_07; RC_07=$?
wait $PID_08; RC_08=$?
wait $PID_09; RC_09=$?
wait $PID_10; RC_10=$?
wait $PID_11; RC_11=$?
wait $PID_12; RC_12=$?
wait $PID_13; RC_13=$?
set -e

WAVE1_ELAPSED=$(( $(date +%s) - WAVE1_START ))
echo "Wave 1 OK em ${WAVE1_ELAPSED}s"
echo ""

# ---------------------------------------------------------------------------
# Sumario por script
# ---------------------------------------------------------------------------
echo "━━━ Per-script summary ━━━"
declare -A RC_MAP=(
  [07-matrix-personas]=$RC_07
  [08-edge-functions-attack]=$RC_08
  [09-rpc-direct-attack]=$RC_09
  [10-webhook-forge]=$RC_10
  [11-cron-audit]=$RC_11
  [12-positive-matrix]=$RC_12
  [13-session-security-regression]=$RC_13
)

TOTAL_FAILS=0
SCRIPT_ERRORS=0
for name in 07-matrix-personas 08-edge-functions-attack 09-rpc-direct-attack 10-webhook-forge 11-cron-audit 12-positive-matrix 13-session-security-regression; do
  f="$OUT_DIR/${name}.out"
  rc=${RC_MAP[$name]}
  # Padrao do run.sh: psql emite NOTICE prefixado, entao usar \bFAIL: (palavra)
  # ao inves de ^FAIL: (inicio de linha) pra pegar tanto bash echos quanto
  # psql NOTICEs. POS_FAIL_BLOCKED e POS_FAIL_LEAKED tambem matcham via \bFAIL.
  if [[ -f "$f" ]]; then
    # grep -c imprime "0" e sai com codigo 1 quando ha 0 matches -> `|| true` absorve o exit
    # (com `|| echo 0` o output virava "0\n0" e `$(( ))` quebrava).
    # Exclui a linha de SUMARIO "FAIL:  <N>" (contador PASS/FAIL/SKIP dos scripts bash, ex 08/10),
    # que NAO e uma falha real -- a ancora $ casa so quando o numero e o fim da linha; falhas reais
    # tem descricao ("FAIL: EDGEFN_...") ou texto apos o numero.
    fails=$(grep -E '\bFAIL(:|_BLOCKED|_LEAKED)' "$f" 2>/dev/null | grep -cvE '\bFAIL:[[:space:]]+[0-9]+[[:space:]]*$') || true
  else
    fails=0
  fi
  TOTAL_FAILS=$(( TOTAL_FAILS + fails ))

  status="✓"
  if [[ $rc -ne 0 ]]; then
    status="✗ (script exit=$rc)"
    SCRIPT_ERRORS=$(( SCRIPT_ERRORS + 1 ))
  elif [[ $fails -gt 0 ]]; then
    status="✗ ($fails FAILs)"
  fi
  printf "  %-32s %s\n" "$name" "$status"
done
echo ""

# ---------------------------------------------------------------------------
# Wave 2: Reporter
# ---------------------------------------------------------------------------
echo "━━━ Wave 2: Reporter ━━━"
REPORTER_START=$(date +%s)
node tests/rls/report/rls-issue-reporter.mjs \
  "$OUT_DIR/07-matrix-personas.out" \
  "$OUT_DIR/08-edge-functions-attack.out" \
  "$OUT_DIR/09-rpc-direct-attack.out" \
  "$OUT_DIR/10-webhook-forge.out" \
  "$OUT_DIR/11-cron-audit.out" \
  "$OUT_DIR/13-session-security-regression.out" \
  2>&1 | tee "$OUT_DIR/reporter.log" || true
REPORTER_ELAPSED=$(( $(date +%s) - REPORTER_START ))
echo "Reporter OK em ${REPORTER_ELAPSED}s"
echo ""

# ---------------------------------------------------------------------------
# Final
# ---------------------------------------------------------------------------
TOTAL_ELAPSED=$(( $(date +%s) - SEED_START ))
echo "━━━ Final ━━━"
echo "Outputs:      $OUT_DIR/"
echo "Report:       tests/rls/report/RLS_AUDIT_REPORT.md"
echo "Total time:   ${TOTAL_ELAPSED}s"
echo "Total FAILs:  $TOTAL_FAILS"
echo "Script errors: $SCRIPT_ERRORS"

# Exit code: 0 se zero FAILs E zero script errors, caso contrario >0.
if [[ $TOTAL_FAILS -gt 0 || $SCRIPT_ERRORS -gt 0 ]]; then
  echo "❌ Matriz com falhas — revisar RLS_AUDIT_REPORT.md"
  exit 1
fi
echo "✅ Matriz RLS OK (zero FAILs)"
exit 0

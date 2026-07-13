#!/usr/bin/env bash
# automation-executor — execução de flow (dry-run)
set -uo pipefail
source "$(dirname "$0")/_helpers.sh"

# Carrega credenciais de tests/.env.test se as variáveis de env não estão definidas
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="$SCRIPT_DIR/../.env.test"
if [ -f "$ENV_FILE" ]; then
  set -a; source "$ENV_FILE"; set +a
fi

# Derivar FN_BASE e ANON das variáveis do .env.test se não definidos
FN_BASE="${FN_BASE:-${SUPABASE_URL}/functions/v1}"
ANON="${ANON:-${SUPABASE_ANON_KEY:-}}"

# Obter user JWT real via signInWithPassword (verifyJWTOrCron rejeita anon key)
E2E_EMAIL="${E2E_EMAIL:-}"
E2E_PASSWORD="${E2E_PASSWORD:-}"
if [ -z "$E2E_EMAIL" ] || [ -z "$E2E_PASSWORD" ]; then
  echo "ERRO: E2E_EMAIL e E2E_PASSWORD requeridos para o teste [2]"
  echo "  carregue: set -a; source tests/.env.test; set +a"
  exit 1
fi

USER_JWT=$(curl -sS -X POST "${SUPABASE_URL}/auth/v1/token?grant_type=password" \
  -H "apikey: $ANON" \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"$E2E_EMAIL\",\"password\":\"$E2E_PASSWORD\"}" \
  | grep -o '"access_token":"[^"]*"' | cut -d'"' -f4)

if [ -z "$USER_JWT" ]; then
  echo "ERRO: falha ao obter user JWT — login falhou"
  exit 1
fi
echo "[setup] user JWT obtido com sucesso"

echo "[1] sem auth → 401"
r=$(http_no_auth POST /automation-executor '{}')
assert_status 401 "$(status_of "$r")" || exit 1

echo "[2] automation_id inexistente com user JWT → nao 401 (qualquer 4xx/5xx de neg. logico)"
r=$(curl -sS -X POST "${FN_BASE}/automation-executor" \
  -H "Authorization: Bearer $USER_JWT" \
  -H "Content-Type: application/json" \
  -d '{"automation_id":"00000000-0000-0000-0000-000000000000","dry_run":true}' \
  -w "\nHTTP_STATUS:%{http_code}")
s=$(status_of "$r")
# O edge function retorna 400/404/500 para ID inexistente (autenticado via user JWT)
# O importante e que NAO retorna 401 (que indicaria auth falhou = bug de anon key)
[[ "$s" != "401" && "$s" != "000" ]] || { echo "FAIL: esperado qualquer codigo != 401 com user JWT, veio $s. Body: $(body_of "$r")"; exit 1; }
echo "  [2] status=$s (autenticado, ID inexistente rejeitado logicamente)"

echo "OK"

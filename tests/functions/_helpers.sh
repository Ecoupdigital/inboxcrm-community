# Helpers pros testes de Edge Functions. Source em cada .test.sh.

# Faz request autenticado; imprime HTTP_STATUS na linha final, body no stdout
# Uso: http POST /automation-executor '{"automation_id":"..."}'
http() {
  local method="$1"; shift
  local path="$1"; shift
  local body="${1:-}"
  curl -sS -X "$method" "${FN_BASE}${path}" \
    -H "Authorization: Bearer $ANON" \
    -H "Content-Type: application/json" \
    ${body:+-d "$body"} \
    -w "\nHTTP_STATUS:%{http_code}"
}

http_no_auth() {
  local method="$1"; shift
  local path="$1"; shift
  local body="${1:-}"
  curl -sS -X "$method" "${FN_BASE}${path}" \
    -H "Content-Type: application/json" \
    ${body:+-d "$body"} \
    -w "\nHTTP_STATUS:%{http_code}"
}

# Extrai status da resposta gerada por http()
status_of() { echo "$1" | grep -oE 'HTTP_STATUS:[0-9]+' | cut -d: -f2; }
body_of()   { echo "$1" | sed '/^HTTP_STATUS:/d'; }

assert_status() {
  local expected="$1"; shift
  local actual="$1"; shift
  local msg="${1:-}"
  if [[ "$actual" != "$expected" ]]; then
    echo "FAIL: expected $expected, got $actual. $msg"
    return 1
  fi
  return 0
}

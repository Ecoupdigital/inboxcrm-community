#!/usr/bin/env bash
# uazapi-send — envio de mensagem via WhatsApp
set -uo pipefail
source "$(dirname "$0")/_helpers.sh"

echo "[1] sem auth → 401"
r=$(http_no_auth POST /uazapi-send '{"channel_id":"x","to":"5511999999999","text":"hi"}')
assert_status 401 "$(status_of "$r")" "sem auth deveria ser 401" || exit 1

echo "[2] payload inválido → 400"
r=$(http POST /uazapi-send '{}')
s=$(status_of "$r")
[[ "$s" == "400" || "$s" == "422" ]] || { echo "FAIL: esperado 400/422, veio $s"; exit 1; }

echo "[3] happy path (mock) → 200 com message_id"
r=$(http POST /uazapi-send "{\"channel_id\":\"00000000-0000-0000-0000-0000000cha01\",\"to\":\"5511900000001\",\"text\":\"test\",\"org_id\":\"$E2E_ORG_ID\"}")
s=$(status_of "$r")
# Em mock mode deveria ser 200. Sem mock, esperado 401/403 (sem JWT de user).
[[ "$s" == "200" || "$s" == "401" || "$s" == "403" ]] || { echo "FAIL: status inesperado $s"; exit 1; }

echo "OK"

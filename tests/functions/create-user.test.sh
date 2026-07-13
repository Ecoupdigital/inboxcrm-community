#!/usr/bin/env bash
# create-user — admin cria usuário
set -uo pipefail
source "$(dirname "$0")/_helpers.sh"

echo "[1] sem auth → 401"
r=$(http_no_auth POST /create-user '{"email":"x@y.z","role":"viewer"}')
assert_status 401 "$(status_of "$r")" || exit 1

echo "[2] payload inválido → 400"
r=$(http POST /create-user '{}')
s=$(status_of "$r")
[[ "$s" == "400" || "$s" == "422" ]] || { echo "FAIL: esperado 400/422, veio $s"; exit 1; }

echo "OK"

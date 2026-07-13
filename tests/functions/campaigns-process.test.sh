#!/usr/bin/env bash
# campaigns-process — processamento de campanhas
set -uo pipefail
source "$(dirname "$0")/_helpers.sh"

echo "[1] sem auth → 401"
r=$(http_no_auth POST /campaigns-process '{}')
assert_status 401 "$(status_of "$r")" || exit 1

echo "[2] campaign_id inválido → 400/404"
r=$(http POST /campaigns-process '{"campaign_id":"00000000-0000-0000-0000-000000000000"}')
s=$(status_of "$r")
[[ "$s" == "400" || "$s" == "404" ]] || { echo "FAIL: esperado 400/404, veio $s"; exit 1; }

echo "OK"

#!/usr/bin/env bash
# link-preview-unfurl — extrai metadados OG de URL
set -uo pipefail
source "$(dirname "$0")/_helpers.sh"

echo "[1] sem auth → 401"
r=$(http_no_auth POST /link-preview-unfurl '{"url":"https://example.com"}')
assert_status 401 "$(status_of "$r")" || exit 1

echo "[2] url inválida → 400"
r=$(http POST /link-preview-unfurl '{}')
s=$(status_of "$r")
[[ "$s" == "400" || "$s" == "422" ]] || { echo "FAIL: esperado 400/422, veio $s"; exit 1; }

echo "OK"

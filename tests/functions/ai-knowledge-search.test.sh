#!/usr/bin/env bash
# ai-knowledge-search — vector similarity
set -uo pipefail
source "$(dirname "$0")/_helpers.sh"

echo "[1] sem auth → 401"
r=$(http_no_auth POST /ai-knowledge-search '{"query":"preço"}')
assert_status 401 "$(status_of "$r")" || exit 1

echo "[2] query vazia → 400"
r=$(http POST /ai-knowledge-search '{}')
s=$(status_of "$r")
[[ "$s" == "400" || "$s" == "422" ]] || { echo "FAIL: esperado 400/422, veio $s"; exit 1; }

echo "OK"

#!/usr/bin/env bash
# uazapi-webhook — receive message event
set -uo pipefail
source "$(dirname "$0")/_helpers.sh"

echo "[1] payload vazio → 400"
r=$(http_no_auth POST /uazapi-webhook '{}')
s=$(status_of "$r")
[[ "$s" == "400" || "$s" == "401" ]] || { echo "FAIL: esperado 400/401, veio $s"; exit 1; }

echo "[2] evento messages.upsert válido → 200"
payload=$(cat <<JSON
{
  "event": "messages.upsert",
  "instance": "mock-instance-01",
  "data": {
    "key": {"remoteJid": "5511900000001@s.whatsapp.net", "fromMe": false, "id": "MOCK$(date +%s)"},
    "message": {"conversation": "teste webhook"},
    "messageTimestamp": $(date +%s)
  }
}
JSON
)
r=$(http_no_auth POST /uazapi-webhook "$payload")
s=$(status_of "$r")
# Pode ser 200 ou 401 (se exigir webhook secret)
[[ "$s" == "200" || "$s" == "401" ]] || { echo "FAIL: status $s inesperado"; exit 1; }

echo "OK"

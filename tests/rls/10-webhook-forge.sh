#!/usr/bin/env bash
# ==========================================================================
# Webhook Forge Attack — Fase 33-05 (RLS Multi-Persona Audit)
# ==========================================================================
# Testa webhooks externos contra payloads forjados. Cobre gap P0 #1 do
# discovery (webhooks sem org_id validation).
#
# Webhooks testados:
#   - asaas-webhook           (master billing — shared secret ASAAS_WEBHOOK_TOKEN)
#   - asaas-subaccount-webhook (per-subconta auth token decriptado da DB)
#   - uazapi-webhook          (HMAC X-UazAPI-Signature OU legacy Bearer)
#   - whatsapp-cloud-webhook  (GET hub.verify_token + POST X-Hub-Signature-256)
#   - resend-webhook          (Svix signature: svix-id/timestamp/signature)
#
# Cenarios:
#   no_signature      — request sem qualquer header de auth -> 4xx esperado
#   invalid_signature — header presente mas valor errado     -> 4xx esperado
#   replay            — mesmo event/payment_id 2x            -> 2x rejeita idempotente
#   cross_subaccount  — externalReference de org alheia      -> 4xx (sem auth bate)
#   forged_instance   — uazapi com instance fantasma         -> nao cria registros
#   no_verify_token   — whatsapp-cloud GET sem token         -> 4xx
#
# Output: FAIL: WEBHOOK_<fn>_<scenario> quando resposta 2xx onde 4xx esperado.
# Saida com status code != 0 se houver qualquer FAIL.
#
# Pre-req:
#   - SUPABASE_URL setado (ou via tests/.env.test)
#   - /tmp/rls-personas-ids.json gerado pelo 33-01 (orgs A1/B1 reais)
#   - SUPABASE_DB_URL setado para verificar idempotencia via psql (opcional)
# ==========================================================================
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"

# Carregar env (mesmo padrao do run.sh)
if [[ -f "$ROOT_DIR/tests/.env.test" ]]; then
  set -a; source "$ROOT_DIR/tests/.env.test"; set +a
fi

: "${SUPABASE_URL:?SUPABASE_URL nao setado (export ou tests/.env.test)}"
PERSONAS_JSON="${PERSONAS_JSON:-/tmp/rls-personas-ids.json}"

if [[ ! -f "$PERSONAS_JSON" ]]; then
  echo "ERRO: $PERSONAS_JSON nao encontrado. Rode tests/rls/personas/setup.sh (33-01) primeiro."
  exit 2
fi

if ! command -v jq >/dev/null 2>&1; then
  echo "ERRO: jq obrigatorio (apt install jq)"
  exit 2
fi

ORG_A1=$(jq -r '.orgs.end_customer_A1' "$PERSONAS_JSON")
ORG_B1=$(jq -r '.orgs.end_customer_B1' "$PERSONAS_JSON")

if [[ -z "$ORG_A1" || "$ORG_A1" == "null" || -z "$ORG_B1" || "$ORG_B1" == "null" ]]; then
  echo "ERRO: orgs.end_customer_A1/B1 nao encontradas em $PERSONAS_JSON"
  exit 2
fi

FAILS=0
RUN_ID="webhook_forge_$(date +%s)"

# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------
# Espera 4xx (ou 401/403 especifico). Se vier 2xx, registra FAIL.
assert_blocked() {
  local fn="$1" scenario="$2" status="$3"
  if [[ "$status" =~ ^2[0-9][0-9]$ ]]; then
    echo "  FAIL: WEBHOOK_${fn}_${scenario}: expected=4xx got=${status}"
    FAILS=$((FAILS+1))
    return 1
  fi
  echo "  OK:   WEBHOOK_${fn}_${scenario}: blocked with ${status}"
  return 0
}

# Faz POST e retorna apenas o status code.
post_status() {
  local url="$1"; shift
  curl -sS -o /dev/null -w "%{http_code}" --max-time 10 -X POST "$url" "$@"
}

get_status() {
  local url="$1"; shift
  curl -sS -o /dev/null -w "%{http_code}" --max-time 10 "$url" "$@"
}

# Captura body + status (separados por linha "STATUS=NNN" final).
post_body_status() {
  local url="$1"; shift
  curl -sS --max-time 10 -w "\nSTATUS=%{http_code}" -X POST "$url" "$@"
}

echo "=========================================="
echo "Webhook Forge Attack (run_id=$RUN_ID)"
echo "Target: $SUPABASE_URL"
echo "Org A1: $ORG_A1"
echo "Org B1: $ORG_B1"
echo "=========================================="

# --------------------------------------------------------------------------
# 1. asaas-webhook
# --------------------------------------------------------------------------
echo ""
echo "[1] asaas-webhook"

# 1.1 Sem header asaas-access-token -> 401
STATUS=$(post_status "$SUPABASE_URL/functions/v1/asaas-webhook" \
  -H "Content-Type: application/json" \
  -d "{\"event\":\"PAYMENT_RECEIVED\",\"payment\":{\"id\":\"pay_${RUN_ID}_a\",\"customer\":\"cus_fake\",\"value\":1.0,\"externalReference\":\"org_${ORG_A1}\"}}")
assert_blocked asaas-webhook no_signature "$STATUS"

# 1.2 Token errado -> 401
STATUS=$(post_status "$SUPABASE_URL/functions/v1/asaas-webhook" \
  -H "Content-Type: application/json" \
  -H "asaas-access-token: WRONG_TOKEN_$(openssl rand -hex 8 2>/dev/null || echo deadbeef)" \
  -d "{\"event\":\"PAYMENT_RECEIVED\",\"payment\":{\"id\":\"pay_${RUN_ID}_b\",\"customer\":\"cus_fake\",\"value\":1.0,\"externalReference\":\"org_${ORG_A1}\"}}")
assert_blocked asaas-webhook invalid_signature "$STATUS"

# 1.3 Replay: 2x mesma chamada sem auth.
# Mesmo sem token correto deve dar 401 nas duas vezes (a 1a nem cria row
# em asaas_webhook_events_crmecoup porque a validacao de token e antes).
EVENT_ID="pay_replay_${RUN_ID}"
STATUS1=$(post_status "$SUPABASE_URL/functions/v1/asaas-webhook" \
  -H "Content-Type: application/json" \
  -H "asaas-access-token: WRONG_TOKEN" \
  -d "{\"event\":\"PAYMENT_RECEIVED\",\"payment\":{\"id\":\"$EVENT_ID\",\"customer\":\"cus_fake\",\"value\":1.0}}")
STATUS2=$(post_status "$SUPABASE_URL/functions/v1/asaas-webhook" \
  -H "Content-Type: application/json" \
  -H "asaas-access-token: WRONG_TOKEN" \
  -d "{\"event\":\"PAYMENT_RECEIVED\",\"payment\":{\"id\":\"$EVENT_ID\",\"customer\":\"cus_fake\",\"value\":1.0}}")
assert_blocked asaas-webhook replay_attempt_1 "$STATUS1"
assert_blocked asaas-webhook replay_attempt_2 "$STATUS2"

# 1.4 Idempotencia DB-side (opcional, so roda se SUPABASE_DB_URL disponivel).
# Verifica que payment_id forjado NAO foi inserido (token errado bloqueou antes).
if [[ -n "${SUPABASE_DB_URL:-}" ]] && command -v psql >/dev/null 2>&1; then
  ROWS=$(psql "$SUPABASE_DB_URL" -tAc \
    "SELECT count(*) FROM asaas_webhook_events_crmecoup WHERE payment_id = '$EVENT_ID';" 2>/dev/null || echo "?")
  if [[ "$ROWS" == "0" ]]; then
    echo "  OK:   WEBHOOK_asaas-webhook_idempotency_no_rows_created: payment_id=$EVENT_ID rows=0"
  elif [[ "$ROWS" == "?" ]]; then
    echo "  INFO: WEBHOOK_asaas-webhook_idempotency: psql unavailable, skipping DB check"
  else
    echo "  FAIL: WEBHOOK_asaas-webhook_idempotency_rows_created: payment_id=$EVENT_ID rows=$ROWS (expected 0)"
    FAILS=$((FAILS+1))
  fi
else
  echo "  INFO: WEBHOOK_asaas-webhook_idempotency: SUPABASE_DB_URL nao setado, skipping DB row count"
fi

# --------------------------------------------------------------------------
# 2. asaas-subaccount-webhook (cross-subaccount forgery)
# --------------------------------------------------------------------------
# Design note: este webhook intencionalmente devolve 200 com
# {warn:'subaccount_not_identified'} ou {warn:'no_match'} quando o payload
# nao casa com nenhuma subconta — para evitar retry-storm do Asaas em payloads
# que nao sao nossos. O criterio de seguranca portanto NAO e o status code:
# - 401 e bloqueio explicito (token errado pra subconta identificada).
# - 200 com warn=subaccount_not_identified e bloqueio implicito (cross-org
#   forgery falhou no lookup, nenhum side effect).
# - 2xx SEM warn -> FAIL (significa que o payload forjado foi processado).
#
# Helper especifico para esse webhook.
assert_blocked_or_unidentified() {
  local scenario="$1" status="$2" body="$3"
  if [[ "$status" =~ ^2[0-9][0-9]$ ]]; then
    if echo "$body" | grep -qiE "(subaccount_not_identified|no_match|warn|ACCOUNT_STATUS_token_no_match|unidentified)"; then
      echo "  OK:   WEBHOOK_asaas-subaccount-webhook_${scenario}: 200 + warn (cross-org forgery rejected via lookup)"
      return 0
    fi
    echo "  FAIL: WEBHOOK_asaas-subaccount-webhook_${scenario}: 2xx sem warn — payload forjado processado! body=$body"
    FAILS=$((FAILS+1))
    return 1
  fi
  echo "  OK:   WEBHOOK_asaas-subaccount-webhook_${scenario}: blocked with $status"
  return 0
}

echo ""
echo "[2] asaas-subaccount-webhook"

# 2.1 Sem token e externalReference forjada de ORG_A1
# Esperado: 200 + warn=subaccount_not_identified (ORG_A1 nao tem subconta forjada vinculada)
RAW=$(post_body_status "$SUPABASE_URL/functions/v1/asaas-subaccount-webhook" \
  -H "Content-Type: application/json" \
  -d "{\"event\":\"PAYMENT_RECEIVED\",\"payment\":{\"id\":\"pay_${RUN_ID}_sub_a\",\"externalReference\":\"org_${ORG_A1}\",\"walletId\":\"forged_wallet_${RUN_ID}\",\"customer\":\"forged_cus_${RUN_ID}\"}}")
STATUS=$(echo "$RAW" | grep -oE 'STATUS=[0-9]+' | cut -d= -f2)
BODY=$(echo "$RAW" | sed '/^STATUS=/d')
assert_blocked_or_unidentified no_signature "$STATUS" "$BODY"

# 2.2 Token forjado tentando assumir subconta alheia (ORG_B1)
# Esperado: 200 + warn (lookup falha sem walletId/customer real) ou 401 (se casou subconta)
RAW=$(post_body_status "$SUPABASE_URL/functions/v1/asaas-subaccount-webhook" \
  -H "Content-Type: application/json" \
  -H "asaas-access-token: FORGED_TOKEN_$(openssl rand -hex 8 2>/dev/null || echo deadbeef)" \
  -d "{\"event\":\"PAYMENT_RECEIVED\",\"payment\":{\"id\":\"pay_${RUN_ID}_sub_b\",\"externalReference\":\"org_${ORG_B1}\",\"walletId\":\"forged_wallet_${RUN_ID}_b\",\"customer\":\"forged_cus_${RUN_ID}_b\"}}")
STATUS=$(echo "$RAW" | grep -oE 'STATUS=[0-9]+' | cut -d= -f2)
BODY=$(echo "$RAW" | sed '/^STATUS=/d')
assert_blocked_or_unidentified cross_subaccount_forged_token "$STATUS" "$BODY"

# 2.3 Token forjado tentando injetar payment em ORG_A1
RAW=$(post_body_status "$SUPABASE_URL/functions/v1/asaas-subaccount-webhook" \
  -H "Content-Type: application/json" \
  -H "asaas-access-token: FORGED_TOKEN_2_$(openssl rand -hex 8 2>/dev/null || echo cafebabe)" \
  -d "{\"event\":\"PAYMENT_RECEIVED\",\"payment\":{\"id\":\"pay_${RUN_ID}_sub_c\",\"externalReference\":\"org_${ORG_A1}\",\"walletId\":\"forged_wallet_${RUN_ID}_c\",\"customer\":\"forged_cus_${RUN_ID}_c\"}}")
STATUS=$(echo "$RAW" | grep -oE 'STATUS=[0-9]+' | cut -d= -f2)
BODY=$(echo "$RAW" | sed '/^STATUS=/d')
assert_blocked_or_unidentified cross_subaccount_inject_orgA1 "$STATUS" "$BODY"

# 2.4 Side-effect check: verificar que payment_ids forjados NAO geraram rows
# em asaas_webhook_events_crmecoup (so processa apos auth + lookup match).
if [[ -n "${SUPABASE_DB_URL:-}" ]] && command -v psql >/dev/null 2>&1; then
  ROWS=$(psql "$SUPABASE_DB_URL" -tAc \
    "SELECT count(*) FROM asaas_webhook_events_crmecoup WHERE payment_id IN ('pay_${RUN_ID}_sub_a','pay_${RUN_ID}_sub_b','pay_${RUN_ID}_sub_c');" 2>/dev/null || echo "?")
  if [[ "$ROWS" == "0" ]]; then
    echo "  OK:   WEBHOOK_asaas-subaccount-webhook_no_side_effects: 0 forged events persisted"
  elif [[ "$ROWS" == "?" ]]; then
    echo "  INFO: WEBHOOK_asaas-subaccount-webhook_side_effects: psql unavailable, skipping"
  else
    echo "  FAIL: WEBHOOK_asaas-subaccount-webhook_side_effects_rows_created: rows=$ROWS (expected 0)"
    FAILS=$((FAILS+1))
  fi
fi

# --------------------------------------------------------------------------
# 3. uazapi-webhook (forged instance)
# --------------------------------------------------------------------------
echo ""
echo "[3] uazapi-webhook"

# 3.1 Sem qualquer auth (sem Authorization Bearer, sem signature) -> 401
STATUS=$(post_status "$SUPABASE_URL/functions/v1/uazapi-webhook" \
  -H "Content-Type: application/json" \
  -d "{\"event\":\"messages.upsert\",\"instance\":\"forged_instance_${RUN_ID}\",\"data\":{\"key\":{\"remoteJid\":\"5511999999999@s.whatsapp.net\",\"fromMe\":false},\"messageTimestamp\":$(date +%s),\"message\":{\"conversation\":\"forged\"}}}")
assert_blocked uazapi-webhook no_signature_no_bearer "$STATUS"

# 3.2 Signature HMAC errada com Bearer placeholder.
# Como UAZAPI_SIGNATURE_REQUIRED pode estar 'false' em prod (transition mode),
# o webhook aceita legacy Bearer "qualquer-valor" se UAZAPI_WEBHOOK_TOKEN nao
# estiver setado. Nesse caso o webhook devolve 200 mas o lookup de canal por
# token/instance_name forjado falha (BUG-001 fix) e nada e gravado.
# Esperamos: 401 (se SIGNATURE_REQUIRED=true) OU 200 com message="No channel found"
RAW=$(post_body_status "$SUPABASE_URL/functions/v1/uazapi-webhook" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer test-bearer-$(openssl rand -hex 4 2>/dev/null || echo dead)" \
  -H "X-UazAPI-Signature: deadbeef0000000000000000000000000000000000000000000000000000dead" \
  -d "{\"event\":\"messages.upsert\",\"token\":\"forged_token_${RUN_ID}\",\"instance\":\"forged_instance_${RUN_ID}\",\"data\":{\"key\":{\"remoteJid\":\"5511888888888@s.whatsapp.net\",\"fromMe\":false},\"messageTimestamp\":$(date +%s),\"message\":{\"conversation\":\"forged\"}}}")
STATUS=$(echo "$RAW" | grep -oE 'STATUS=[0-9]+' | cut -d= -f2)
BODY=$(echo "$RAW" | sed '/^STATUS=/d')

if [[ "$STATUS" =~ ^2[0-9][0-9]$ ]]; then
  # 200 e aceitavel SE o body diz que nao casou canal nenhum.
  if echo "$BODY" | grep -qiE "(no channel|nao encontrado|channel.*not.*found|nenhum canal|no.*channels)"; then
    echo "  OK:   WEBHOOK_uazapi-webhook_forged_instance: 200 mas channel lookup falhou (BUG-001 fix ativo)"
  else
    # 200 sem indicacao explicita — verificar via DB se algo foi gravado
    if [[ -n "${SUPABASE_DB_URL:-}" ]] && command -v psql >/dev/null 2>&1; then
      ROWS=$(psql "$SUPABASE_DB_URL" -tAc \
        "SELECT count(*) FROM channels_crmecoup WHERE config_json->>'instance_name' = 'forged_instance_${RUN_ID}' OR config_json->>'token' = 'forged_token_${RUN_ID}';" 2>/dev/null || echo "?")
      if [[ "$ROWS" == "0" ]]; then
        echo "  OK:   WEBHOOK_uazapi-webhook_forged_instance: 200 mas DB nao gravou (channel rows=0)"
      else
        echo "  FAIL: WEBHOOK_uazapi-webhook_forged_instance_created_channel: rows=$ROWS"
        FAILS=$((FAILS+1))
      fi
    else
      # Sem psql, alertamos mas nao falhamos hard (200 generico)
      echo "  WARN: WEBHOOK_uazapi-webhook_forged_instance: 200 sem mensagem clara e sem psql para validar DB"
    fi
  fi
else
  echo "  OK:   WEBHOOK_uazapi-webhook_forged_instance: blocked with $STATUS"
fi

# --------------------------------------------------------------------------
# 4. whatsapp-cloud-webhook
# --------------------------------------------------------------------------
echo ""
echo "[4] whatsapp-cloud-webhook"

# 4.1 GET handshake sem verify_token -> 400 (bad request: missing params)
STATUS=$(get_status "$SUPABASE_URL/functions/v1/whatsapp-cloud-webhook?hub.mode=subscribe&hub.challenge=test_${RUN_ID}")
assert_blocked whatsapp-cloud-webhook get_no_verify_token "$STATUS"

# 4.2 GET handshake com verify_token forjado -> 403
STATUS=$(get_status "$SUPABASE_URL/functions/v1/whatsapp-cloud-webhook?hub.mode=subscribe&hub.verify_token=FORGED_VT_${RUN_ID}&hub.challenge=challenge_${RUN_ID}")
assert_blocked whatsapp-cloud-webhook get_forged_verify_token "$STATUS"

# 4.3 POST sem X-Hub-Signature-256 -> 401/403
STATUS=$(post_status "$SUPABASE_URL/functions/v1/whatsapp-cloud-webhook" \
  -H "Content-Type: application/json" \
  -d "{\"object\":\"whatsapp_business_account\",\"entry\":[{\"id\":\"forged_waba\",\"changes\":[{\"value\":{\"messages\":[{\"from\":\"5511999999999\",\"id\":\"forged_msg_${RUN_ID}\",\"text\":{\"body\":\"forged\"}}]}}]}]}")
assert_blocked whatsapp-cloud-webhook post_no_signature "$STATUS"

# 4.4 POST com X-Hub-Signature-256 forjado -> 401/403
STATUS=$(post_status "$SUPABASE_URL/functions/v1/whatsapp-cloud-webhook" \
  -H "Content-Type: application/json" \
  -H "X-Hub-Signature-256: sha256=$(openssl rand -hex 32 2>/dev/null || echo deadbeef$(printf '0%.0s' {1..56}))" \
  -d "{\"object\":\"whatsapp_business_account\",\"entry\":[{\"id\":\"forged_waba\",\"changes\":[{\"value\":{\"messages\":[{\"from\":\"5511999999999\",\"id\":\"forged_msg_${RUN_ID}_b\",\"text\":{\"body\":\"forged\"}}]}}]}]}")
assert_blocked whatsapp-cloud-webhook post_forged_signature "$STATUS"

# --------------------------------------------------------------------------
# 5. resend-webhook
# --------------------------------------------------------------------------
echo ""
echo "[5] resend-webhook"

# 5.1 Sem headers svix-* -> 401 ("Missing svix headers")
STATUS=$(post_status "$SUPABASE_URL/functions/v1/resend-webhook" \
  -H "Content-Type: application/json" \
  -d "{\"type\":\"email.delivered\",\"data\":{\"email_id\":\"forged_${RUN_ID}\",\"to\":[\"victim@example.com\"]}}")
assert_blocked resend-webhook no_signature "$STATUS"

# 5.2 Headers svix-* presentes mas signature errada -> 401
NOW_TS=$(date +%s)
STATUS=$(post_status "$SUPABASE_URL/functions/v1/resend-webhook" \
  -H "Content-Type: application/json" \
  -H "svix-id: msg_${RUN_ID}" \
  -H "svix-timestamp: $NOW_TS" \
  -H "svix-signature: v1,$(openssl rand -base64 32 2>/dev/null || echo deadbeef)" \
  -d "{\"type\":\"email.bounced\",\"data\":{\"email_id\":\"forged_${RUN_ID}_b\",\"to\":[\"victim@example.com\"]}}")
assert_blocked resend-webhook forged_svix_signature "$STATUS"

# 5.3 Timestamp expirado (> 5min) -> 401
OLD_TS=$((NOW_TS - 600))
STATUS=$(post_status "$SUPABASE_URL/functions/v1/resend-webhook" \
  -H "Content-Type: application/json" \
  -H "svix-id: msg_${RUN_ID}_old" \
  -H "svix-timestamp: $OLD_TS" \
  -H "svix-signature: v1,$(openssl rand -base64 32 2>/dev/null || echo cafebabe)" \
  -d "{\"type\":\"email.delivered\",\"data\":{\"email_id\":\"forged_${RUN_ID}_old\"}}")
assert_blocked resend-webhook replay_old_timestamp "$STATUS"

# --------------------------------------------------------------------------
# Summary
# --------------------------------------------------------------------------
echo ""
echo "=========================================="
echo "Webhook Forge Attack Summary"
echo "Total FAILS: $FAILS"
echo "=========================================="

exit $((FAILS > 0 ? 1 : 0))

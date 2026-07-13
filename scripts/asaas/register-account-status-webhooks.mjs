// scripts/asaas/register-account-status-webhooks.mjs
// ============================================================================
// Fase 23 / Plano 23-05: Update events_subscribed in existing subaccount webhooks
// ============================================================================
// Goal: atualizar events_subscribed de cada webhook per-subconta no Asaas pra
// incluir os 12 eventos ACCOUNT_STATUS_* (+ manter os 6 PAYMENT_* existentes = 18 total).
//
// Uso:
//   node --env-file=tests/.env.test scripts/asaas/register-account-status-webhooks.mjs
//
// Pre-condicoes:
//   - ASAAS_ENV=production ou sandbox (default sandbox)
//   - API_KEY_ENCRYPTION_SECRET (64 hex) setado no env pra decrypt apiKey da subconta
//   - SUPABASE_URL (ou VITE_SUPABASE_URL) + SUPABASE_SERVICE_ROLE_KEY
//
// Idempotente: re-rodar nao duplica nada, so atualiza events.
// ============================================================================

import { createClient } from '@supabase/supabase-js';

const BASE = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const SRK = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ASAAS_BASE = (process.env.ASAAS_ENV === 'production')
  ? 'https://api.asaas.com/v3'
  : 'https://api-sandbox.asaas.com/v3';

if (!BASE || !SRK) {
  console.error('Missing envs: SUPABASE_URL/VITE_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const admin = createClient(BASE, SRK, { auth: { persistSession: false } });

// Quick bail: se nao tem resellers com subconta, nada a fazer (nao precisa API_KEY_ENCRYPTION_SECRET)
{
  const { count } = await admin
    .from('organizations_crmecoup')
    .select('id', { count: 'exact', head: true })
    .eq('org_type', 'reseller')
    .not('asaas_subaccount_id', 'is', null);
  if (!count || count === 0) {
    console.log('No resellers with subaccounts found. Nothing to do.');
    console.log('Done. updated=0 skipped=0 failed=0');
    process.exit(0);
  }
  console.log(`Found ${count} resellers with subaccounts to process...`);
}

// Carregar API_KEY_ENCRYPTION_SECRET pra decrypt (mesma logica de crypto.ts em node)
const hex = process.env.API_KEY_ENCRYPTION_SECRET;
if (!hex || hex.length !== 64) {
  console.error('Missing API_KEY_ENCRYPTION_SECRET (must be 64 hex chars)');
  process.exit(1);
}
const keyBytes = Buffer.from(hex, 'hex');

async function decrypt(stored) {
  if (!stored?.startsWith('enc:v1:')) return stored;
  const b64 = stored.slice('enc:v1:'.length);
  const buf = Buffer.from(b64, 'base64');
  const iv = buf.slice(0, 12);
  const ct = buf.slice(12);
  const { webcrypto } = await import('node:crypto');
  const key = await webcrypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'AES-GCM' },
    false,
    ['decrypt'],
  );
  const dec = await webcrypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
  return new TextDecoder().decode(dec);
}

const ACCOUNT_STATUS_EVENTS = [
  'ACCOUNT_STATUS_DOCUMENT_AWAITING_APPROVAL',
  'ACCOUNT_STATUS_DOCUMENT_APPROVED',
  'ACCOUNT_STATUS_DOCUMENT_REJECTED',
  'ACCOUNT_STATUS_DOCUMENT_PENDING',
  'ACCOUNT_STATUS_COMMERCIAL_INFO_AWAITING_APPROVAL',
  'ACCOUNT_STATUS_COMMERCIAL_INFO_APPROVED',
  'ACCOUNT_STATUS_COMMERCIAL_INFO_REJECTED',
  'ACCOUNT_STATUS_COMMERCIAL_INFO_PENDING',
  'ACCOUNT_STATUS_BANK_ACCOUNT_INFO_AWAITING_APPROVAL',
  'ACCOUNT_STATUS_BANK_ACCOUNT_INFO_APPROVED',
  'ACCOUNT_STATUS_BANK_ACCOUNT_INFO_REJECTED',
  'ACCOUNT_STATUS_BANK_ACCOUNT_INFO_PENDING',
];

const PAYMENT_EVENTS = [
  'PAYMENT_CONFIRMED',
  'PAYMENT_RECEIVED',
  'PAYMENT_OVERDUE',
  'PAYMENT_REFUNDED',
  'PAYMENT_CHARGEBACK_REQUESTED',
  'PAYMENT_RESTORED',
];

const WEBHOOK_URL = `${BASE}/functions/v1/asaas-subaccount-webhook`;

// Iterar orgs reseller com subaccount_id
const { data: orgs, error: orgsErr } = await admin
  .from('organizations_crmecoup')
  .select('id, name, asaas_subaccount_id, asaas_subaccount_api_key_encrypted')
  .eq('org_type', 'reseller')
  .not('asaas_subaccount_id', 'is', null);

if (orgsErr) {
  console.error('Failed to query organizations:', orgsErr);
  process.exit(1);
}

console.log(`Found ${orgs?.length || 0} resellers with subaccounts (env=${ASAAS_BASE})`);

let updated = 0;
let skipped = 0;
let failed = 0;

for (const org of orgs || []) {
  if (!org.asaas_subaccount_api_key_encrypted) {
    console.warn(`[${org.name}] no apiKey encrypted -- skip`);
    skipped += 1;
    continue;
  }

  let apiKey;
  try {
    apiKey = await decrypt(org.asaas_subaccount_api_key_encrypted);
  } catch (e) {
    console.error(`[${org.name}] decrypt failed:`, e.message);
    failed += 1;
    continue;
  }

  // Listar webhooks existentes na subconta
  const listRes = await fetch(`${ASAAS_BASE}/webhooks`, {
    headers: { access_token: apiKey, Accept: 'application/json' },
  });
  if (!listRes.ok) {
    console.error(`[${org.name}] list webhooks failed ${listRes.status}`);
    failed += 1;
    continue;
  }
  const list = await listRes.json();
  const existing = (list.data || []).find((w) => w.url === WEBHOOK_URL);

  if (!existing) {
    console.warn(`[${org.name}] no webhook matching ${WEBHOOK_URL} -- skip`);
    skipped += 1;
    continue;
  }

  // Atualizar events_subscribed pra incluir ACCOUNT_STATUS_* + manter PAYMENT_*
  const events = [...PAYMENT_EVENTS, ...ACCOUNT_STATUS_EVENTS];
  const putRes = await fetch(`${ASAAS_BASE}/webhooks/${existing.id}`, {
    method: 'PUT',
    headers: {
      access_token: apiKey,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      url: existing.url,
      email: existing.email,
      authToken: existing.authToken,
      enabled: true,
      interrupted: false,
      events,
      sendType: 'SEQUENTIALLY',
    }),
  });
  const putJson = await putRes.json().catch(() => ({}));
  if (putRes.ok) {
    console.log(`[${org.name}] updated webhook ${existing.id} with ${events.length} events`);
    // Atualizar cache local (events_subscribed coluna)
    const { error: updErr } = await admin
      .from('asaas_subaccount_webhooks_crmecoup')
      .update({ events_subscribed: events })
      .eq('org_id', org.id);
    if (updErr) {
      console.warn(`[${org.name}] db cache update failed: ${updErr.message}`);
    }
    updated += 1;
  } else {
    console.error(`[${org.name}] PUT failed ${putRes.status}`, putJson);
    failed += 1;
  }
}

console.log(`\nDone. updated=${updated} skipped=${skipped} failed=${failed}`);

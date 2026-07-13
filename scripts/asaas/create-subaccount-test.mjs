// scripts/asaas/create-subaccount-test.mjs
//
// Validacao E2E da Edge Function `asaas-subaccount-create` contra o sandbox real do Asaas.
//
// Uso:
//   # 1) tests/.env.test precisa de SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, CRON_SECRET
//   node scripts/asaas/create-subaccount-test.mjs
//
// O script:
//   1. Cria org reseller de teste (prefixo pentest_sub_create_).
//   2. Chama POST /functions/v1/asaas-subaccount-create via CRON_SECRET.
//   3. Valida subaccount_id + wallet_id retornados.
//   4. Valida DB: org.asaas_subaccount_id, asaas_wallet_id, asaas_subaccount_api_key_encrypted (enc:v1:).
//   5. Valida row em asaas_subaccount_webhooks_crmecoup com authToken encriptado.
//   6. Valida idempotency: 2a chamada retorna already_provisioned=true.
//   7. Cleanup: DELETE webhook row + DELETE org de teste.
//
// CPF 24971563792 valido pra sandbox Asaas.

import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Gera CPF valido com digitos verificadores corretos (algoritmo mod 11).
// Necessario porque Asaas sandbox valida CPF + exige unicidade por subconta.
function generateValidCpf() {
  const randDigit = () => Math.floor(Math.random() * 10);
  const base = Array.from({ length: 9 }, randDigit);

  // Primeiro digito verificador
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += base[i] * (10 - i);
  let d1 = (sum * 10) % 11;
  if (d1 === 10) d1 = 0;

  // Segundo digito verificador
  sum = 0;
  for (let i = 0; i < 9; i++) sum += base[i] * (11 - i);
  sum += d1 * 2;
  let d2 = (sum * 10) % 11;
  if (d2 === 10) d2 = 0;

  return [...base, d1, d2].join('');
}

// --- Load tests/.env.test se SUPABASE_URL nao estiver em process.env ---
const __dirname = dirname(fileURLToPath(import.meta.url));
const envFile = resolve(__dirname, '..', '..', 'tests', '.env.test');
if (!process.env.SUPABASE_URL && existsSync(envFile)) {
  const content = readFileSync(envFile, 'utf8');
  for (const line of content.split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!m) continue;
    let [, k, v] = m;
    if (v.startsWith("'") && v.endsWith("'")) v = v.slice(1, -1);
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    if (!process.env[k]) process.env[k] = v;
  }
}

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const CRON_SECRET = process.env.CRON_SECRET;

if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY || !CRON_SECRET) {
  console.error(
    'Missing env. Need SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, CRON_SECRET.',
  );
  console.error('Status:', {
    SUPABASE_URL: !!SUPABASE_URL,
    SERVICE_KEY: !!SUPABASE_SERVICE_KEY,
    CRON_SECRET: !!CRON_SECRET,
  });
  process.exit(1);
}

const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

async function callCreate(body) {
  const res = await fetch(
    `${SUPABASE_URL}/functions/v1/asaas-subaccount-create`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-cron-secret': CRON_SECRET,
      },
      body: JSON.stringify(body),
    },
  );
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

async function main() {
  // --- 1. Criar org reseller de teste ---
  const { data: plan, error: planErr } = await admin
    .from('plans_ecoup')
    .select('id')
    .eq('slug', 'starter')
    .maybeSingle();
  if (planErr) throw planErr;
  if (!plan) throw new Error('Starter plan not seeded (run 22-02 first)');

  const orgId = randomUUID();
  const ts = Date.now();
  const orgName = `pentest_sub_create_${ts}`;

  const { error: insErr } = await admin
    .from('organizations_crmecoup')
    .insert({
      id: orgId,
      name: orgName,
      org_type: 'reseller',
      plan_id: plan.id,
      billing_status: 'trial',
    });
  if (insErr) throw insErr;
  console.log(`Created test org: ${orgId} (${orgName})`);

  try {
    // --- 2. 1a chamada: cria subconta ---
    const cpf = generateValidCpf();
    const { res, data } = await callCreate({
      org_id: orgId,
      name: `Aluno Teste ${ts}`,
      email: `pentest_sub_${ts}@e2e.test`,
      cpf_cnpj: cpf,
      birth_date: '1990-01-01',
      mobile_phone: '11987654321',
      income_value: 5000,
      address: 'Av Paulista',
      address_number: '1000',
      complement: 'Sala 42',
      province: 'Bela Vista',
      postal_code: '01310-000',
    });
    console.log('subaccount-create response:', data);
    if (!res.ok) {
      throw new Error(
        `Expected 200, got ${res.status}: ${JSON.stringify(data)}`,
      );
    }
    if (!data.subaccount_id) throw new Error('No subaccount_id returned');
    if (!data.wallet_id) throw new Error('No wallet_id returned');
    if (
      !['APPROVED', 'PENDING', 'AWAITING_APPROVAL', 'UNKNOWN'].includes(
        data.account_status,
      )
    ) {
      console.warn(
        `Unexpected account_status: ${data.account_status} (may be sandbox-specific; continuing)`,
      );
    }
    if (!data.webhook_configured) throw new Error('webhook_configured=false');
    if (!data.asaas_webhook_id) throw new Error('No asaas_webhook_id returned');

    console.log(
      `PASS: subaccount ${data.subaccount_id} status=${data.account_status} webhook=${data.asaas_webhook_id}`,
    );

    // --- 3. Valida DB state na org ---
    const { data: org, error: orgErr } = await admin
      .from('organizations_crmecoup')
      .select(
        'asaas_subaccount_id, asaas_wallet_id, asaas_subaccount_api_key_encrypted',
      )
      .eq('id', orgId)
      .single();
    if (orgErr) throw orgErr;
    if (!org.asaas_subaccount_id) {
      throw new Error('DB: asaas_subaccount_id not persisted');
    }
    if (org.asaas_subaccount_id !== data.subaccount_id) {
      throw new Error(
        `DB: subaccount_id mismatch (${org.asaas_subaccount_id} vs ${data.subaccount_id})`,
      );
    }
    if (!org.asaas_wallet_id) throw new Error('DB: asaas_wallet_id not persisted');
    if (!org.asaas_subaccount_api_key_encrypted) {
      throw new Error('DB: api key not persisted');
    }
    if (!org.asaas_subaccount_api_key_encrypted.startsWith('enc:v1:')) {
      throw new Error(
        `DB: api key not encrypted (prefix: ${org.asaas_subaccount_api_key_encrypted.slice(0, 10)})`,
      );
    }
    console.log(
      'PASS: DB state correct (subaccount_id, wallet_id, api_key_encrypted enc:v1:)',
    );

    // --- 4. Valida row em asaas_subaccount_webhooks_crmecoup ---
    const { data: hook, error: hookErr } = await admin
      .from('asaas_subaccount_webhooks_crmecoup')
      .select('*')
      .eq('org_id', orgId)
      .maybeSingle();
    if (hookErr) throw hookErr;
    if (!hook) throw new Error('DB: webhook row not created');
    if (hook.subaccount_id !== data.subaccount_id) {
      throw new Error('DB: webhook.subaccount_id mismatch');
    }
    if (hook.asaas_webhook_id !== data.asaas_webhook_id) {
      throw new Error('DB: webhook.asaas_webhook_id mismatch');
    }
    if (!hook.webhook_auth_token_encrypted?.startsWith('enc:v1:')) {
      throw new Error('DB: webhook_auth_token_encrypted not enc:v1:');
    }
    if (hook.status !== 'active') {
      throw new Error(`DB: webhook.status=${hook.status}, expected active`);
    }
    const expectedEvents = [
      'PAYMENT_CONFIRMED',
      'PAYMENT_RECEIVED',
      'PAYMENT_OVERDUE',
      'PAYMENT_REFUNDED',
      'PAYMENT_CHARGEBACK_REQUESTED',
      'PAYMENT_RESTORED',
    ];
    for (const ev of expectedEvents) {
      if (!hook.events_subscribed?.includes(ev)) {
        throw new Error(`DB: missing event ${ev} in events_subscribed`);
      }
    }
    console.log(
      `PASS: webhook row created (asaas_webhook_id=${hook.asaas_webhook_id}, 6 events)`,
    );

    // --- 5. Idempotency: 2a chamada retorna already_provisioned=true ---
    const { res: res2, data: data2 } = await callCreate({
      org_id: orgId,
      name: 'ignored',
      email: 'ignored@e2e.test',
      cpf_cnpj: cpf,
      mobile_phone: '11999999999',
      income_value: 1,
      address: 'ignored',
      address_number: '1',
      province: 'ignored',
      postal_code: '00000000',
    });
    if (!res2.ok) {
      throw new Error(
        `Idempotency: expected 200, got ${res2.status}: ${JSON.stringify(data2)}`,
      );
    }
    if (!data2.already_provisioned) {
      throw new Error(
        `Idempotency: expected already_provisioned=true, got: ${JSON.stringify(data2)}`,
      );
    }
    if (data2.subaccount_id !== data.subaccount_id) {
      throw new Error('Idempotency: subaccount_id mismatch');
    }
    console.log(
      `PASS: idempotency (2a call -> already_provisioned=true, subaccount_id=${data2.subaccount_id})`,
    );

    console.log('\n=== ALL SUBACCOUNT CREATE TESTS PASSED ===');
  } finally {
    // --- Cleanup ---
    await admin
      .from('asaas_subaccount_webhooks_crmecoup')
      .delete()
      .eq('org_id', orgId);
    await admin
      .from('organizations_crmecoup')
      .delete()
      .eq('id', orgId);
    console.log(`Cleanup: deleted org ${orgId} + webhook row`);
  }
}

main().catch((e) => {
  console.error('FAIL:', e);
  process.exit(1);
});

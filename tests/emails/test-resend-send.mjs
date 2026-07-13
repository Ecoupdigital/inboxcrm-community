// tests/emails/test-resend-send.mjs
// E2E: invoca Edge Function email-smoketest pra cada um dos 4 templates
// e valida que Resend retornou id (delivery real pra delivered@resend.dev,
// endpoint de teste oficial do Resend que sempre aceita).
//
// Run: node tests/emails/test-resend-send.mjs
//
// Le tests/.env.test manualmente (node --env-file trunca em # e password tem #).
// Faz login como super_admin (Jonathan) + chama Edge Function 4x + valida id do Resend.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// --- Carrega tests/.env.test manualmente (node --env-file trunca em #) ---
function loadEnvFile(path) {
  const content = readFileSync(path, 'utf-8');
  const env = {};
  for (const rawLine of content.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1);
    // Remove wrapping quotes se houver
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    // Expande ${VAR} simples
    value = value.replace(/\$\{(\w+)\}/g, (_, k) => env[k] || '');
    env[key] = value;
  }
  return env;
}

const envPath = resolve(process.cwd(), 'tests/.env.test');
const env = loadEnvFile(envPath);

const BASE = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
const ANON = env.SUPABASE_ANON_KEY;
const EMAIL = env.E2E_EMAIL || env.E2E_OWNER_EMAIL;
const PASSWORD = env.E2E_PASSWORD || env.E2E_OWNER_PASSWORD;

const assert = (cond, msg) => {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:  ', msg);
};

if (!BASE || !ANON || !EMAIL || !PASSWORD) {
  console.error('Missing env vars. Need SUPABASE_URL, SUPABASE_ANON_KEY, E2E_EMAIL, E2E_PASSWORD');
  console.error('Got:', { BASE: !!BASE, ANON: !!ANON, EMAIL: !!EMAIL, PASSWORD: PASSWORD?.length ?? 0 });
  process.exit(1);
}

console.log(`-> Auth as ${EMAIL}...`);
const loginRes = await fetch(`${BASE}/auth/v1/token?grant_type=password`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    apikey: ANON,
  },
  body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
});
const loginJson = await loginRes.json();
if (!loginRes.ok || !loginJson.access_token) {
  console.error('Login failed:', loginRes.status, loginJson);
  process.exit(1);
}
const jwt = loginJson.access_token;
console.log('OK:   login -> got JWT');

const templates = ['magic_link', 'kyc_approved', 'kyc_rejected', 'overage'];

for (const tmpl of templates) {
  const res = await fetch(`${BASE}/functions/v1/email-smoketest`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${jwt}`,
      apikey: ANON,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ template: tmpl, to: 'delivered@resend.dev' }),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  assert(
    res.status === 200,
    `${tmpl} returned 200 (got ${res.status}: ${JSON.stringify(json).slice(0, 250)})`
  );
  assert(typeof json.id === 'string' && json.id.length > 0, `${tmpl} got resend id -> ${json.id}`);
}

console.log('\nAll 4 templates sent OK');

// tests/security/test-uazapi-signature.mjs
// ============================================================================
// Fase 23 Plano 23-08: E2E da validacao de assinatura HMAC-SHA256 em
// uazapi-webhook (SEC-010).
// ============================================================================
// Testa contra producao real (sem mocks). Assertions:
//   1. Sem nenhum header de auth -> 401
//   2. X-UazAPI-Signature valido (HMAC hex) -> NAO 401
//   3. X-UazAPI-Signature invalido -> 401
//   4. Legacy path: Authorization Bearer <UAZAPI_WEBHOOK_TOKEN> -> NAO 401
//
// Run:
//   node --env-file=tests/.env.test tests/security/test-uazapi-signature.mjs
// ============================================================================
import crypto from 'node:crypto';

const BASE = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const SECRET = process.env.UAZAPI_WEBHOOK_SECRET;
const LEGACY_TOKEN = process.env.UAZAPI_WEBHOOK_TOKEN; // opcional; quando definido, testamos tambem legacy path

if (!BASE || !SECRET) {
  console.error(
    'Missing env: SUPABASE_URL/VITE_SUPABASE_URL and UAZAPI_WEBHOOK_SECRET required',
  );
  process.exit(1);
}

const URL = `${BASE.replace(/\/$/, '')}/functions/v1/uazapi-webhook`;
const body = JSON.stringify({ event: 'test-23-08-sig', dummy: true });
const validSig = crypto.createHmac('sha256', SECRET).update(body).digest('hex');

const ok = (cond, msg) => {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
};

// 1. No auth headers -> 401
{
  const res = await fetch(URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });
  ok(res.status === 401, `no auth headers => 401 (got ${res.status})`);
}

// 2. Valid signature -> NOT 401 (could be 200 or 500, just not 401)
{
  const res = await fetch(URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-UazAPI-Signature': validSig,
    },
    body,
  });
  ok(res.status !== 401, `valid signature NOT 401 (got ${res.status})`);
}

// 3. Invalid signature -> 401
{
  const res = await fetch(URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-UazAPI-Signature': 'deadbeef',
    },
    body,
  });
  ok(res.status === 401, `invalid signature => 401 (got ${res.status})`);
}

// 4. Legacy Bearer with UAZAPI_WEBHOOK_TOKEN -> NOT 401 (if token available)
if (LEGACY_TOKEN) {
  const res = await fetch(URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${LEGACY_TOKEN}`,
    },
    body,
  });
  ok(res.status !== 401, `legacy Bearer NOT 401 (got ${res.status})`);
} else {
  console.log(
    'SKIP: legacy Bearer test (UAZAPI_WEBHOOK_TOKEN not in env; set it to test legacy path)',
  );
}

console.log('\nAll assertions PASSED');

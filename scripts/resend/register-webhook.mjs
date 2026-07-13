// scripts/resend/register-webhook.mjs
// ============================================================================
// Fase 23 Plano 23-08: Registrar webhook do Resend apontando para o
// endpoint resend-webhook no Supabase Edge Functions.
// ============================================================================
// Usage:
//   node --env-file=tests/.env.test \
//        --env-file=.env scripts/resend/register-webhook.mjs
//
// Env necessario:
//   RESEND_API_KEY            - pegar em https://resend.com/api-keys
//   RESEND_WEBHOOK_SECRET     - whsec_<base64> (valor deve bater com secret
//                               configurado via supabase secrets set)
//   SUPABASE_URL ou VITE_SUPABASE_URL - base da edge function
//
// Nota: A Resend API v1 retorna o signing_secret no response do POST quando
// cria o webhook. Se o operador ja configurou manualmente no dashboard com
// um signing secret diferente, este script detecta webhook existente e
// imprime instrucoes para realinhar.
// ============================================================================

const API_KEY = process.env.RESEND_API_KEY;
const SECRET = process.env.RESEND_WEBHOOK_SECRET;
const BASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;

if (!API_KEY) {
  console.error('Missing RESEND_API_KEY env var');
  process.exit(1);
}
if (!SECRET) {
  console.error('Missing RESEND_WEBHOOK_SECRET env var (whsec_<base64>)');
  process.exit(1);
}
if (!BASE_URL) {
  console.error('Missing SUPABASE_URL or VITE_SUPABASE_URL env var');
  process.exit(1);
}

const WEBHOOK_URL = `${BASE_URL.replace(/\/$/, '')}/functions/v1/resend-webhook`;
const EVENTS = ['email.bounced', 'email.complained'];

async function main() {
  console.log(`> listing existing webhooks on Resend...`);
  const listRes = await fetch('https://api.resend.com/webhooks', {
    headers: { Authorization: `Bearer ${API_KEY}` },
  });
  if (!listRes.ok) {
    const err = await listRes.text();
    console.error(`List failed: HTTP ${listRes.status} ${err}`);
    process.exit(1);
  }
  const list = await listRes.json();
  const existing = (list.data || []).find((w) => w.endpoint_url === WEBHOOK_URL);

  if (existing) {
    console.log(`> webhook already exists: ${existing.id} -> ${WEBHOOK_URL}`);
    console.log(`  events: ${(existing.events || []).join(', ')}`);
    console.log('');
    console.log('  Confirme manualmente no dashboard que o signing_secret configurado');
    console.log(`  corresponde a RESEND_WEBHOOK_SECRET=${SECRET.slice(0, 12)}...`);
    console.log('  (signing_secret nao e retornado novamente apos criacao).');
    return;
  }

  console.log(`> creating webhook -> ${WEBHOOK_URL}`);
  const createRes = await fetch('https://api.resend.com/webhooks', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      endpoint_url: WEBHOOK_URL,
      events: EVENTS,
    }),
  });
  const json = await createRes.json();
  if (!createRes.ok) {
    console.error(`Create failed: HTTP ${createRes.status}`);
    console.error(JSON.stringify(json, null, 2));
    process.exit(1);
  }

  console.log(`> created webhook ${json.id}`);
  if (json.signing_secret) {
    console.log('');
    console.log('  IMPORTANTE: atualize RESEND_WEBHOOK_SECRET (supabase secrets) com:');
    console.log(`  ${json.signing_secret}`);
    console.log('');
    console.log(
      '  Comando: SUPABASE_ACCESS_TOKEN=<token> npx supabase secrets set \\',
    );
    console.log(
      `           RESEND_WEBHOOK_SECRET=${json.signing_secret} --project-ref <ref>`,
    );
  } else {
    console.log(
      '  Note: signing_secret nao retornado pela API. Consulte o dashboard Resend ' +
        'para obter e confirmar que bate com RESEND_WEBHOOK_SECRET configurado.',
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

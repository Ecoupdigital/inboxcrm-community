// scripts/asaas/setup-master-webhook.mjs
// ============================================================================
// Fase 22 (Plano 22-04): Setup idempotente do webhook master Asaas
// ============================================================================
// Registra (ou atualiza) webhook na conta master Asaas apontando pro Edge
// Function /functions/v1/asaas-webhook com authToken compartilhado.
//
// Uso:
//   cd /home/projects/inbox-deal-flow
//   node --env-file=tests/.env.test scripts/asaas/setup-master-webhook.mjs
//
// Pre-req em tests/.env.test:
//   - ASAAS_SANDBOX_KEY (ou ASAAS_PROD_KEY se ASAAS_ENV=production)
//   - ASAAS_WEBHOOK_TOKEN (gerado no setup da Edge Function)
//   - VITE_SUPABASE_URL (ou SUPABASE_URL)
//
// Idempotencia: se webhook com mesmo `url` ja existir, faz PUT em vez de POST.
// ============================================================================

const ASAAS_URL = process.env.ASAAS_ENV === 'production'
  ? 'https://api.asaas.com/v3'
  : 'https://api-sandbox.asaas.com/v3';
const ASAAS_KEY = process.env.ASAAS_ENV === 'production'
  ? process.env.ASAAS_PROD_KEY
  : process.env.ASAAS_SANDBOX_KEY;
const SUPABASE_URL = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const WEBHOOK_URL = SUPABASE_URL ? `${SUPABASE_URL}/functions/v1/asaas-webhook` : null;
const WEBHOOK_TOKEN = process.env.ASAAS_WEBHOOK_TOKEN;

if (!ASAAS_KEY) {
  console.error('Missing ASAAS_SANDBOX_KEY (or ASAAS_PROD_KEY if ASAAS_ENV=production)');
  process.exit(1);
}
if (!WEBHOOK_TOKEN) {
  console.error('Missing ASAAS_WEBHOOK_TOKEN');
  process.exit(1);
}
if (!WEBHOOK_URL) {
  console.error('Missing VITE_SUPABASE_URL or SUPABASE_URL');
  process.exit(1);
}

const EVENTS_TO_SUBSCRIBE = [
  'PAYMENT_CONFIRMED',
  'PAYMENT_RECEIVED',
  'PAYMENT_OVERDUE',
  'PAYMENT_REFUNDED',
  'PAYMENT_CHARGEBACK_REQUESTED',
  'PAYMENT_RESTORED',
];

async function asaasApi(method, path, body) {
  const res = await fetch(`${ASAAS_URL}${path}`, {
    method,
    headers: { 'access_token': ASAAS_KEY, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) throw new Error(`Asaas ${method} ${path} ${res.status}: ${JSON.stringify(data)}`);
  return data;
}

async function main() {
  console.log(`Asaas env: ${process.env.ASAAS_ENV || 'sandbox'}`);
  console.log(`Target webhook URL: ${WEBHOOK_URL}`);
  console.log('');

  // 1. Listar webhooks existentes
  const list = await asaasApi('GET', '/webhooks');
  const existing = (list.data || []).find(w => w.url === WEBHOOK_URL);

  const payload = {
    name: 'inbox-deal-flow master',
    url: WEBHOOK_URL,
    email: 'ops@inboxdealflow.com',
    enabled: true,
    interrupted: false,
    apiVersion: 3,
    authToken: WEBHOOK_TOKEN,
    sendType: 'SEQUENTIALLY',
    events: EVENTS_TO_SUBSCRIBE,
  };

  if (existing) {
    console.log(`Webhook ja existe (id=${existing.id}). Atualizando...`);
    await asaasApi('PUT', `/webhooks/${existing.id}`, payload);
    console.log('Updated OK');
  } else {
    const created = await asaasApi('POST', '/webhooks', payload);
    console.log(`Created webhook: id=${created.id}`);
  }

  console.log('\n=== Master webhook configured ===');
  console.log('URL:', WEBHOOK_URL);
  console.log('Events:', EVENTS_TO_SUBSCRIBE.join(', '));
}

main().catch((e) => { console.error(e); process.exit(1); });

#!/usr/bin/env node
/**
 * supressao-janela.e2e.mjs — Testes de prova 73-003 (Supressao + Janela de Envio)
 *
 * Testa contra PROD com dados [E2E] sinteticos:
 *   S1: Supressao bloqueia enfileiramento
 *       Contato A supresso → start_campaign → messages so para B
 *   S2: Auto opt-out por palavra-chave inbound
 *       Inbound "PARAR" do contato C → suppression_list entry criado
 *   S3: Janela fora bloqueia dispatch
 *       Campanha com send_window_json fora do horario atual → process_batch nao claima
 *   S4: NAO-REGRESSAO janela NULL
 *       Campanha sem send_window_json → dispara normalmente
 *
 * REGRA DE OURO: canal sintetico [E2E] (token fake) — zero disparo real.
 * Assert no REGISTRO (messages_crmecoup, suppression_list_crmecoup).
 * Org motor: EcoUp de03a6c8.
 *
 * Uso:
 *   set -a; source tests/.env.test; set +a
 *   node tests/e2e/73-onda4/supressao-janela.e2e.mjs
 */

import { createRequire } from 'module';
import { existsSync, readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { createHmac } from 'crypto';

const require = createRequire(import.meta.url);
const { createClient } = require('@supabase/supabase-js');

// ─── Env load ─────────────────────────────────────────────────────────────────
const __filename = fileURLToPath(import.meta.url);
const __dir = dirname(__filename);
const rootDir = join(__dir, '..', '..', '..');
const envPath = join(rootDir, 'tests', '.env.test');

if (existsSync(envPath)) {
  const content = readFileSync(envPath, 'utf8');
  for (const line of content.split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const idx = t.indexOf('=');
    if (idx < 0) continue;
    const key = t.slice(0, idx).trim();
    if (process.env[key]) continue;
    let val = t.slice(idx + 1).trim();
    if ((val.startsWith("'") && val.endsWith("'")) || (val.startsWith('"') && val.endsWith('"'))) {
      val = val.slice(1, -1);
    }
    process.env[key] = val;
  }
}

// ─── Env guards ───────────────────────────────────────────────────────────────
const REQUIRED = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'];
for (const key of REQUIRED) {
  if (!process.env[key]) throw new Error(`[73-003] ${key} ausente. Execute: set -a; source tests/.env.test; set +a`);
}

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });

// ─── Constantes ───────────────────────────────────────────────────────────────
const ORG_ID = 'de03a6c8-be84-49da-808e-e7e03e70e6f9';
const CREATED_BY = '2b1223da-9735-4533-b2ff-2dac81c0aba9';
const PREFIX = '[E2E] f73-003';

// ─── Helpers ──────────────────────────────────────────────────────────────────
function rand6() { return Math.random().toString(36).slice(2, 8); }
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

const results = [];
const created = {
  channelIds: [],
  contactIds: [],
  campaignIds: [],
  suppressionIds: [],
  conversationIds: [],
};

function logResult(r) {
  const mark = r.pass ? '[ OK ]' : '[FAIL]';
  console.log(`  ${mark} ${r.teste}: ${r.esperado}`);
  if (!r.pass) console.log(`       obtido: ${r.obtido}`);
  results.push(r);
}

async function invokeCP(action, campaign_id, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(`${SUPABASE_URL}/functions/v1/campaigns-process`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SERVICE_ROLE_KEY}` },
      body: JSON.stringify({ action, campaign_id }),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    let data = null;
    try { data = await resp.json(); } catch (_) {}
    return { status: resp.status, data };
  } catch (err) {
    clearTimeout(timer);
    if (err.name === 'AbortError') return { status: 0, data: null, aborted: true };
    throw err;
  }
}

async function createSyntheticChannel() {
  const token = `e2e-73003-${rand6()}`;
  const { data, error } = await admin
    .from('channels_crmecoup')
    .insert({ org_id: ORG_ID, type: 'whatsapp', provider: 'UazAPI', is_active: true,
      config_json: { token, instance_name: `${PREFIX} channel` } })
    .select('id').single();
  if (error) throw new Error(`Criar canal: ${error.message}`);
  created.channelIds.push(data.id);
  return data.id;
}

async function createContact(suffix) {
  const base = Date.now() % 10000000;
  const phone = `5599${String(base).padStart(7, '0')}${suffix.toString().padStart(2, '0')}`;
  const { data, error } = await admin.from('contacts_crmecoup')
    .insert({ org_id: ORG_ID, name: `${PREFIX} C${suffix}`, phone, email: `e2e-73003-${base}-${suffix}@fake.invalid` })
    .select('id, phone').single();
  if (error) throw new Error(`Criar contato: ${error.message}`);
  created.contactIds.push(data.id);
  return data;
}

async function getCampaignMessages(campaignId) {
  const { data } = await admin.from('messages_crmecoup').select('id, status, contact_id').eq('campaign_id', campaignId);
  return data || [];
}

// ─── S1: Supressao bloqueia enfileiramento ────────────────────────────────────
async function testS1Suppression() {
  console.log('\n=== S1: Supressao bloqueia enfileiramento ===');

  const channelId = await createSyntheticChannel();
  const contactA = await createContact(1);
  const contactB = await createContact(2);

  // Adicionar A a supressao
  const { data: supRow, error: supErr } = await admin.from('suppression_list_crmecoup')
    .insert({ org_id: ORG_ID, phone: contactA.phone, reason: 'test', source: PREFIX })
    .select('id').single();
  if (supErr) {
    logResult({ teste: 'S1', esperado: 'supressao inserida', obtido: supErr.message, pass: false });
    return false;
  }
  created.suppressionIds.push(supRow.id);

  // Criar campanha com ambos os contatos (custom_phones)
  const { data: camp, error: campErr } = await admin.from('campaigns_crmecoup')
    .insert({ org_id: ORG_ID, name: `${PREFIX} S1 ${rand6()}`, status: 'draft', channel_id: channelId,
      message_template: 'Ola {{name}} [E2E]', delay_min_seconds: 1, delay_max_seconds: 1, created_by: CREATED_BY })
    .select('id').single();
  if (campErr) { logResult({ teste: 'S1', esperado: 'campanha criada', obtido: campErr.message, pass: false }); return false; }
  created.campaignIds.push(camp.id);

  await admin.from('campaign_filters_crmecoup').insert({
    campaign_id: camp.id, filter_type: 'custom',
    filter_config: { custom_phones: [contactA.phone, contactB.phone] },
  });

  // start_campaign
  const { status: startStatus, data: startData } = await invokeCP('start_campaign', camp.id, 20000);
  console.log(`  start: ${startStatus} suppressed_count=${startData?.suppressed_count}`);

  if (startStatus !== 200) {
    logResult({ teste: 'S1', esperado: 'start 200', obtido: `start ${startStatus} ${JSON.stringify(startData)}`, pass: false });
    return false;
  }

  // Verificar: apenas B tem mensagem na fila (A foi pulado por supressao)
  await sleep(2000);
  const msgs = await getCampaignMessages(camp.id);
  console.log(`  messages criadas: ${msgs.length} (esperado: 1 — somente B)`);

  const msgContactIds = msgs.map(m => m.contact_id);
  const aGotMsg = msgContactIds.includes(contactA.id);
  const bGotMsg = msgContactIds.includes(contactB.id);

  const pass = !aGotMsg && bGotMsg && msgs.length === 1 && (startData?.suppressed_count === 1);
  logResult({
    teste: 'S1',
    esperado: 'supressao: A nao enfileirado, B enfileirado, suppressed_count=1',
    obtido: `msgs=${msgs.length} aGotMsg=${aGotMsg} bGotMsg=${bGotMsg} suppressed_count=${startData?.suppressed_count}`,
    pass,
  });
  return pass;
}

// ─── S2: Auto opt-out por palavra-chave inbound ───────────────────────────────
async function testS2AutoOptOut() {
  console.log('\n=== S2: Auto opt-out por palavra-chave inbound ===');

  const WEBHOOK_SECRET = process.env.UAZAPI_WEBHOOK_SECRET;
  if (!WEBHOOK_SECRET) {
    logResult({ teste: 'S2', esperado: 'UAZAPI_WEBHOOK_SECRET disponivel', obtido: 'ausente', pass: false });
    return false;
  }

  const channelId = await createSyntheticChannel();
  const contactC = await createContact(3);

  // Criar conversa para o contato C
  const { data: conv, error: convErr } = await admin.from('conversations_crmecoup')
    .insert({ org_id: ORG_ID, contact_id: contactC.id, channel_id: channelId, status: 'open' })
    .select('id').single();
  if (convErr) { logResult({ teste: 'S2', esperado: 'conversa criada', obtido: convErr.message, pass: false }); return false; }
  created.conversationIds.push(conv.id);

  // Remover supressao previa de C se existir (limpeza)
  try {
    await admin.from('suppression_list_crmecoup')
      .delete().eq('org_id', ORG_ID).eq('phone', contactC.phone);
  } catch (_) {}
  // Verificar que C ainda NAO esta supresso
  const { data: existingSup } = await admin.from('suppression_list_crmecoup')
    .select('id').eq('org_id', ORG_ID).eq('phone', contactC.phone).maybeSingle();
  if (existingSup) {
    logResult({ teste: 'S2', esperado: 'C nao supresso antes do teste', obtido: 'C ja estava supresso', pass: false });
    return false;
  }

  // Atualizar o canal com o token para o webhook poder encontrar o canal via token
  const channelToken = `e2e-73003-tok-${rand6()}`;
  const { data: fakeChannel } = await admin.from('channels_crmecoup')
    .select('config_json').eq('id', channelId).maybeSingle();
  await admin.from('channels_crmecoup')
    .update({ config_json: { ...fakeChannel?.config_json, token: channelToken } })
    .eq('id', channelId);

  // Payload UazAPI para mensagem inbound "PARAR"
  // Format: token no payload para lookup do canal + phone do contactC no `from`
  const webhookPayload = {
    event: 'messages.upsert',
    EventType: 'messages.upsert',
    token: channelToken,
    instance_name: `${PREFIX} channel`,
    from: contactC.phone,
    fromMe: false,
    to: 'me',
    text: 'PARAR',
    chatId: contactC.phone,
    messageId: `e2e-73003-${rand6()}`,
    timestamp: Math.floor(Date.now() / 1000),
    pushName: contactC.phone,
    message: {
      text: 'PARAR',
      sender: contactC.phone,
      chatid: contactC.phone,
      fromMe: false,
    },
    messageType: 'extendedTextMessage',
  };

  // HMAC-SHA256 assinatura (X-UazAPI-Signature)
  const payloadStr = JSON.stringify(webhookPayload);
  const sig = createHmac('sha256', WEBHOOK_SECRET).update(payloadStr).digest('hex');

  const webhookResp = await fetch(`${SUPABASE_URL}/functions/v1/uazapi-webhook`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-uazapi-signature': sig,
    },
    body: payloadStr,
  });
  const webhookRespData = await webhookResp.json().catch(() => ({}));
  console.log(`  webhook: status=${webhookResp.status} data=${JSON.stringify(webhookRespData).slice(0, 100)}`);

  // Aguardar propagacao (webhook e async no Deno)
  await sleep(5000);

  // Verificar que C aparece na suppression_list (busca por contact_id como fallback seguro)
  let supRow = null;
  const { data: sup1 } = await admin.from('suppression_list_crmecoup')
    .select('id, phone, reason, source')
    .eq('org_id', ORG_ID)
    .eq('contact_id', contactC.id)
    .maybeSingle();
  supRow = sup1;

  if (!supRow) {
    // Fallback: busca por phone normalizado
    const normPhone = contactC.phone.replace(/\D/g, '');
    const { data: sup2 } = await admin.from('suppression_list_crmecoup')
      .select('id, phone, reason, source')
      .eq('org_id', ORG_ID)
      .ilike('phone', `%${normPhone.slice(-10)}%`)
      .maybeSingle();
    supRow = sup2;
  }

  if (supRow?.id) created.suppressionIds.push(supRow.id);
  const supFound = !!supRow;
  console.log(`  supressao encontrada: ${supFound} reason=${supRow?.reason} source=${supRow?.source}`);

  const pass = supFound && supRow?.reason === 'opt_out_keyword';
  logResult({
    teste: 'S2',
    esperado: 'inbound PARAR (HMAC-signed) → entry em suppression_list com reason=opt_out_keyword',
    obtido: `supFound=${supFound} reason=${supRow?.reason} source=${supRow?.source} webhook=${webhookResp.status}`,
    pass,
  });
  return pass;
}

// ─── S3: Janela fora bloqueia dispatch ───────────────────────────────────────
async function testS3WindowOut() {
  console.log('\n=== S3: Janela fora bloqueia dispatch ===');

  const channelId = await createSyntheticChannel();
  const contact = await createContact(4);

  // Janela completamente no passado: 02:00-03:00 em UTC (muito improvavel ser a hora atual)
  // Se estiver dentro dessa faixa agora, usar 04:00-05:00
  const now = new Date();
  const utcHour = now.getUTCHours();
  const windowStart = (utcHour >= 2 && utcHour < 3) ? '04:00' : '02:00';
  const windowEnd = (utcHour >= 2 && utcHour < 3) ? '05:00' : '03:00';

  // Campanha em running com janela restrita (hora atual fora da janela, timezone UTC)
  const { data: camp } = await admin.from('campaigns_crmecoup')
    .insert({ org_id: ORG_ID, name: `${PREFIX} S3 ${rand6()}`, status: 'running', channel_id: channelId,
      message_template: 'Ola {{name}} [E2E]', delay_min_seconds: 1, delay_max_seconds: 1,
      created_by: CREATED_BY, total_contacts: 1, started_at: new Date().toISOString(),
      send_window_json: { hour_start: windowStart, hour_end: windowEnd, timezone: 'UTC' },
    })
    .select('id').single();
  created.campaignIds.push(camp.id);

  // Criar conversa + msg queued diretamente
  const { data: conv } = await admin.from('conversations_crmecoup')
    .insert({ org_id: ORG_ID, contact_id: contact.id, channel_id: channelId, status: 'open' })
    .select('id').single();
  created.conversationIds.push(conv.id);

  await admin.from('messages_crmecoup').insert({
    conversation_id: conv.id, org_id: ORG_ID, contact_id: contact.id,
    body: 'test janela [E2E]', direction: 'out', status: 'queued', campaign_id: camp.id,
  });

  // process_batch — deve pular (fora da janela)
  const { status: pbStatus, data: pbData } = await invokeCP('process_batch', camp.id, 15000);
  console.log(`  process_batch: ${pbStatus} windowStart=${windowStart} windowEnd=${windowEnd} utcHour=${utcHour}`);
  await sleep(2000);

  // Assert: msg ainda queued (nao foi claimada)
  const msgs = await getCampaignMessages(camp.id);
  const stillQueued = msgs.some(m => m.status === 'queued');
  const noSent = !msgs.some(m => m.status === 'sent');

  const pass = stillQueued && noSent;
  logResult({
    teste: 'S3',
    esperado: 'janela fora → msg queued intacta (nao dispatched)',
    obtido: `stillQueued=${stillQueued} msgs=${msgs.map(m => m.status).join(',')}`,
    pass,
  });
  return pass;
}

// ─── S4: NAO-REGRESSAO janela NULL ────────────────────────────────────────────
async function testS4WindowNull() {
  console.log('\n=== S4: NAO-REGRESSAO janela NULL ===');

  const channelId = await createSyntheticChannel();
  const contact = await createContact(5);

  // Campanha sem janela (send_window_json = null)
  const { data: camp } = await admin.from('campaigns_crmecoup')
    .insert({ org_id: ORG_ID, name: `${PREFIX} S4 ${rand6()}`, status: 'draft', channel_id: channelId,
      message_template: 'Ola {{name}} [E2E]', delay_min_seconds: 1, delay_max_seconds: 1,
      created_by: CREATED_BY })
    .select('id').single();
  created.campaignIds.push(camp.id);

  await admin.from('campaign_filters_crmecoup').insert({
    campaign_id: camp.id, filter_type: 'custom', filter_config: { custom_phones: [contact.phone] },
  });

  // start_campaign
  const { status: startStatus } = await invokeCP('start_campaign', camp.id, 20000);
  if (startStatus !== 200) {
    logResult({ teste: 'S4', esperado: 'start 200', obtido: `start ${startStatus}`, pass: false });
    return false;
  }

  // Aguardar processamento (msg deve ir para failed — canal fake)
  let finalMsgs = [];
  let attempts = 0;
  while (attempts++ < 15) {
    await sleep(3000);
    finalMsgs = await getCampaignMessages(camp.id);
    if (finalMsgs.length > 0 && finalMsgs.every(m => m.status !== 'queued' && m.status !== 'sending')) break;
  }
  console.log(`  msgs finais: ${finalMsgs.map(m => m.status).join(',')}`);

  // Assert: mensagem foi processada (failed ou sent — canal fake vai falhar)
  const processed = finalMsgs.length > 0 && finalMsgs.every(m => ['failed', 'sent'].includes(m.status));
  const pass = processed;
  logResult({
    teste: 'S4',
    esperado: 'NAO-REGRESSAO: janela NULL → campanha dispara normalmente (processed)',
    obtido: `msgs=${finalMsgs.length} statuses=${finalMsgs.map(m => m.status).join(',')}`,
    pass,
  });
  return pass;
}

// ─── Cleanup ──────────────────────────────────────────────────────────────────
async function cleanup() {
  console.log('\n=== CLEANUP ===\n');
  try {
    // Messages -> conversations -> campaigns (FK chain)
    if (created.campaignIds.length > 0) {
      await admin.from('messages_crmecoup').delete().in('campaign_id', created.campaignIds);
      await admin.from('campaign_filters_crmecoup').delete().in('campaign_id', created.campaignIds);
      await admin.from('campaigns_crmecoup').delete().in('id', created.campaignIds);
    }
    if (created.conversationIds.length > 0) {
      await admin.from('conversations_crmecoup').delete().in('id', created.conversationIds);
    }
    if (created.suppressionIds.length > 0) {
      await admin.from('suppression_list_crmecoup').delete().in('id', created.suppressionIds);
    }
    if (created.contactIds.length > 0) {
      await admin.from('contacts_crmecoup').delete().in('id', created.contactIds);
    }
    if (created.channelIds.length > 0) {
      await admin.from('channels_crmecoup').delete().in('id', created.channelIds);
    }

    // Verificar residuo
    const { data: residuo } = await admin.from('channels_crmecoup')
      .select('id').eq('org_id', ORG_ID).ilike('config_json->>instance_name', `${PREFIX}%`);
    const { data: residuoCamps } = await admin.from('campaigns_crmecoup')
      .select('id').eq('org_id', ORG_ID).ilike('name', `${PREFIX}%`);
    const { data: residuoSup } = await admin.from('suppression_list_crmecoup')
      .select('id').eq('org_id', ORG_ID).ilike('source', `${PREFIX}%`);

    const totalResiduo = (residuo?.length ?? 0) + (residuoCamps?.length ?? 0) + (residuoSup?.length ?? 0);
    if (totalResiduo > 0) {
      console.log(`[CLEANUP] AVISO: ${totalResiduo} items residuais`);
    } else {
      console.log('[CLEANUP] OK — zero residuo [E2E]');
    }
  } catch (err) {
    console.error('[CLEANUP] erro:', err.message);
  }
}

// ─── Runner ───────────────────────────────────────────────────────────────────
async function main() {
  console.log('\n=== 73-003 supressao-janela.e2e.mjs ===\n');
  console.log('ORG_ID:', ORG_ID);
  console.log('SUPABASE_URL:', SUPABASE_URL);
  console.log('NOTA: canal sintetico [E2E] (token fake) — zero disparo real\n');

  const s1 = await testS1Suppression().catch(err => { console.error('[S1] erro:', err.message); return false; });
  const s2 = await testS2AutoOptOut().catch(err => { console.error('[S2] erro:', err.message); return false; });
  const s3 = await testS3WindowOut().catch(err => { console.error('[S3] erro:', err.message); return false; });
  const s4 = await testS4WindowNull().catch(err => { console.error('[S4] erro:', err.message); return false; });

  await cleanup();

  const allResults = [s1, s2, s3, s4];
  const passed = allResults.filter(Boolean).length;

  console.log('\n=== RESULTADOS FINAIS ===\n');
  for (const r of results) {
    const mark = r.pass ? '[OK  ]' : '[FAIL]';
    console.log(`${mark} ${r.teste}: ${r.esperado}`);
    if (!r.pass) console.log(`      obtido: ${r.obtido}`);
  }

  console.log(`\n${passed}/${allResults.length} testes passaram`);

  const jsonResults = JSON.stringify(results, null, 2);
  console.log('\nJSON_RESULTS:', jsonResults);

  if (passed < allResults.length) {
    process.exit(1);
  } else {
    console.log('\n✓ Todos os testes passaram — supressao e janela OK');
  }
}

main().catch(err => { console.error('FATAL:', err); process.exit(1); });

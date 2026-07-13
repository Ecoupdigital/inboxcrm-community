#!/usr/bin/env node
/**
 * campaigns-engine.e2e.mjs — Testes de prova 1, 2, 3, 4 e 6 do PHASE.md
 *
 * Testa contra PROD com dados [E2E] sintéticos:
 *   Teste 1: 35+ contatos em lotes — todas as mensagens saem de 'queued'
 *   Teste 2: pausa/retomada — congela e retoma corretamente
 *   Teste 3: cancelar — para e marca cancelled + cancelled_at + queued->cancelled
 *   Teste 4: campanha agendada +2min — dispara sozinha via cron
 *   Teste 6: boost — 6 leads processados, tag aplicada, boost completed
 *
 * REGRA DE OURO: canal sintetico com token fake. Zero mensagem real.
 *
 * Uso:
 *   set -a; source tests/.env.test; set +a
 *   node tests/e2e/63-onda2/campaigns-engine.e2e.mjs
 *
 * Exit 1 se qualquer teste falhar.
 */

import { createRequire } from 'module';
import { existsSync, readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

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
    if (process.env[key]) continue; // nao sobrescrever vars ja definidas
    let val = t.slice(idx + 1).trim();
    if ((val.startsWith("'") && val.endsWith("'")) || (val.startsWith('"') && val.endsWith('"'))) {
      val = val.slice(1, -1);
    }
    // Expandir ${VAR}
    val = val.replace(/\$\{([^}]+)\}/g, (_, k) => process.env[k] || '');
    process.env[key] = val;
  }
}

// ─── Env guards (throw imediato) ─────────────────────────────────────────────
const REQUIRED = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_DB_URL'];
for (const key of REQUIRED) {
  if (!process.env[key]) {
    throw new Error(`[63-05] ${key} ausente. Execute: set -a; source tests/.env.test; set +a`);
  }
}

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });

// ─── Constantes ───────────────────────────────────────────────────────────────
const ORG_ID = 'de03a6c8-be84-49da-808e-e7e03e70e6f9';
const CREATED_BY = '2b1223da-9735-4533-b2ff-2dac81c0aba9';
const PREFIX = '[E2E] f63e2e';

// ─── Helpers utilitários ──────────────────────────────────────────────────────
function rand6() { return Math.random().toString(36).slice(2, 8); }
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function poll(fn, { timeoutMs = 60000, stepMs = 5000, label = 'poll' } = {}) {
  const deadline = Date.now() + timeoutMs;
  let elapsed = 0;
  while (Date.now() < deadline) {
    const result = await fn();
    if (result !== null && result !== undefined && result !== false) return result;
    await sleep(stepMs);
    elapsed += stepMs;
    process.stdout.write(`  [${label}] aguardando... ${Math.round(elapsed / 1000)}s\n`);
  }
  return null;
}

async function invoke(action, campaign_id, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(`${SUPABASE_URL}/functions/v1/campaigns-process`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      },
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

async function getCampaignState(campaignId) {
  const { data: camp } = await admin
    .from('campaigns_crmecoup')
    .select('status, completed_at, cancelled_at, started_at, sent_count, failed_count, total_contacts')
    .eq('id', campaignId)
    .single();

  const { data: msgs } = await admin
    .from('messages_crmecoup')
    .select('status')
    .eq('campaign_id', campaignId);

  const counts = { queued: 0, sending: 0, sent: 0, failed: 0, cancelled: 0 };
  for (const m of (msgs || [])) {
    counts[m.status] = (counts[m.status] || 0) + 1;
  }

  return { camp, counts, total: (msgs || []).length };
}

// ─── Setup: canal sintético + contatos ───────────────────────────────────────
// Cleanup registry (por IDs criados nesta execução)
const created = {
  channelIds: [],
  contactIds: [],
  campaignIds: [],
  boostIds: [],
  automationIds: [],
  automationNodeIds: [],
  automationEdgeIds: [],
  tagNames: [], // para buscar e deletar por nome+org
};

async function createSyntheticChannel() {
  const token = `e2e63-05-${rand6()}`;
  const { data, error } = await admin
    .from('channels_crmecoup')
    .insert({
      org_id: ORG_ID,
      type: 'whatsapp',
      provider: 'UazAPI',
      is_active: true,
      config_json: { token, instance_name: `${PREFIX} channel` },
    })
    .select('id')
    .single();
  if (error) throw new Error(`Criar canal sintético: ${error.message}`);
  created.channelIds.push(data.id);
  return data.id;
}

async function createContacts(count) {
  // Gerar telefones únicos: 55 + 9 dígitos variáveis
  // Formato: 5599XXXXXXXX onde XXXXXXXX = timestamp parcial + índice
  // Aguardar 2ms entre batches para garantir base diferente
  await sleep(2);
  const base = Date.now() % 10000000; // 7 dígitos do timestamp
  const contacts = Array.from({ length: count }, (_, i) => {
    // 5 5 9 9 X X X X X X X X X (13 dígitos)
    // 55 + 99 + base(7) + i(2) = 13
    const phone = `5599${String(base).padStart(7, '0')}${String(i).padStart(2, '0')}`;
    return {
      org_id: ORG_ID,
      name: `${PREFIX} Contato ${base}-${String(i).padStart(2, '0')}`,
      phone,
      email: `e2e-f63e2e-${base}-${i}@example-fake.invalid`,
    };
  });
  const { data, error } = await admin
    .from('contacts_crmecoup')
    .insert(contacts)
    .select('id, phone');
  if (error) throw new Error(`Criar ${count} contatos: ${error.message}`);
  created.contactIds.push(...data.map(c => c.id));
  return data;
}

async function mkCampaign(channelId, contacts, nameSuffix, opts = {}) {
  const {
    delayMin = 1,
    delayMax = 1,
    scheduledAt = null,
    status = 'draft',
  } = opts;
  const phones = contacts.map(c => c.phone);

  const { data: camp, error: campErr } = await admin
    .from('campaigns_crmecoup')
    .insert({
      org_id: ORG_ID,
      name: `${PREFIX} ${nameSuffix} ${rand6()}`,
      status,
      channel_id: channelId,
      message_template: 'Ola {{name}}, teste E2E F63-05.',
      delay_min_seconds: delayMin,
      delay_max_seconds: delayMax,
      scheduled_at: scheduledAt,
      created_by: CREATED_BY,
    })
    .select('id')
    .single();
  if (campErr) throw new Error(`Criar campanha ${nameSuffix}: ${campErr.message}`);
  created.campaignIds.push(camp.id);

  const { error: filterErr } = await admin
    .from('campaign_filters_crmecoup')
    .insert({
      campaign_id: camp.id,
      filter_type: 'custom',
      filter_config: { custom_phones: phones },
    });
  if (filterErr) throw new Error(`Criar filtro ${nameSuffix}: ${filterErr.message}`);

  return camp.id;
}

// ─── SETUP de automação [E2E] para boost ─────────────────────────────────────
async function setupBoostAutomation() {
  const { data: auto, error: autoErr } = await admin
    .from('automations_crmecoup')
    .insert({
      org_id: ORG_ID,
      name: `${PREFIX} boost-auto`,
      trigger_type: 'manual',
      is_active: true,
      trigger_config: {},
      description: 'Automação de teste F63-05 — apenas add_tag, não envia mensagem',
    })
    .select()
    .single();
  if (autoErr || !auto) throw new Error(`Criar automação: ${autoErr?.message}`);
  created.automationIds.push(auto.id);

  const tagName = `${PREFIX}-boosted-${rand6()}`;
  created.tagNames.push(tagName);

  const { data: trigNode, error: trigErr } = await admin
    .from('automation_nodes_crmecoup')
    .insert({
      automation_id: auto.id,
      node_type: 'trigger',
      node_subtype: 'manual',
      config: {},
      label: 'Manual trigger',
      position_x: 100,
      position_y: 100,
    })
    .select()
    .single();
  if (trigErr || !trigNode) throw new Error(`Criar trigger node: ${trigErr?.message}`);
  created.automationNodeIds.push(trigNode.id);

  const { data: actNode, error: actErr } = await admin
    .from('automation_nodes_crmecoup')
    .insert({
      automation_id: auto.id,
      node_type: 'action',
      node_subtype: 'add_tag',
      config: { tag_name: tagName, target_type: 'contact' },
      label: 'Adicionar tag E2E',
      position_x: 100,
      position_y: 250,
    })
    .select()
    .single();
  if (actErr || !actNode) throw new Error(`Criar action node: ${actErr?.message}`);
  created.automationNodeIds.push(actNode.id);

  const { data: edge, error: edgeErr } = await admin
    .from('automation_edges_crmecoup')
    .insert({
      automation_id: auto.id,
      source_node_id: trigNode.id,
      target_node_id: actNode.id,
      source_handle: 'output',
      target_handle: 'input',
    })
    .select()
    .single();
  if (edgeErr || !edge) throw new Error(`Criar edge: ${edgeErr?.message}`);
  created.automationEdgeIds.push(edge.id);

  return { automationId: auto.id, tagName };
}

async function createBoost(automationId, contactIds, config) {
  const { data: boost, error: boostErr } = await admin
    .from('boosts_crmecoup')
    .insert({
      org_id: ORG_ID,
      name: `${PREFIX} boost-t6 ${rand6()}`,
      boost_type: 'automation',
      automation_id: automationId,
      total_leads: contactIds.length,
      config,
      status: 'draft',
    })
    .select()
    .single();
  if (boostErr || !boost) throw new Error(`Criar boost: ${boostErr?.message}`);
  created.boostIds.push(boost.id);

  const leads = contactIds.map(cid => ({
    boost_id: boost.id,
    contact_id: cid,
    status: 'pending',
  }));
  const { error: leadsErr } = await admin.from('boost_leads_crmecoup').insert(leads);
  if (leadsErr) throw new Error(`Inserir leads: ${leadsErr?.message}`);

  return boost.id;
}

// preCreateConversations REMOVIDO (era workaround para race CAMP-01).
// Fix real: startCampaign agora usa status 'starting' como estado intermediario,
// criando conversas + inserindo mensagens ANTES de flipar para 'running'.
// Defesa dupla: try_complete_campaign tambem exige EXISTS >=1 mensagem.
// Migracao: 20260612130000_f63_camp01_race_fix.sql

// ─── TESTES ───────────────────────────────────────────────────────────────────
const results = [];

function logResult(r) {
  const mark = r.pass ? ' OK ' : 'FAIL';
  console.log(`  [${mark}] ${r.teste}: ${r.esperado}`);
  if (!r.pass) {
    console.log(`       obtido: ${r.obtido}`);
  }
  results.push(r);
}

// TESTE 1 — lotes 35+ (CAMP-01/02)
// Roda SEM preCreateConversations (workaround removido — fix real via 'starting' status).
// T1 e rodado 2x no main() para validar variancia da race.
async function test1(channelId) {
  console.log('\n=== TESTE 1: 35+ contatos em lotes ===');
  const contacts = await createContacts(36);
  const campId = await mkCampaign(channelId, contacts, 'T1-lotes', { delayMin: 1, delayMax: 1 });

  // (a) start < 10s
  const t0 = Date.now();
  const { status, data: startData } = await invoke('start_campaign', campId, 15000);
  const responseMs = Date.now() - t0;
  console.log(`  start respondeu em ${responseMs}ms, status=${status}`);

  if (status !== 200) {
    logResult({ teste: 'T1', esperado: 'start 200 < 10s + todas processadas', obtido: `start retornou ${status}: ${JSON.stringify(startData)}`, pass: false });
    return false;
  }
  const startFast = responseMs < 10000;

  // (b) imediatamente: 36 mensagens queued com contact_id NOT NULL
  const immediateState = await getCampaignState(campId);
  const allHaveContact = await (async () => {
    const { data: msgs } = await admin.from('messages_crmecoup').select('contact_id').eq('campaign_id', campId).is('contact_id', null);
    return (msgs || []).length === 0;
  })();
  console.log(`  imediato: total=${immediateState.total} queued=${immediateState.counts.queued} allHaveContact=${allHaveContact}`);
  const hasMessages = immediateState.total === 36;

  // (c/d) poll 6min: aguarda status=completed (nao so pending=0).
  // Razao: process_batch pode encerrar por budget com sending=1 ainda em curso;
  // try_complete_campaign e chamado pelo batch SEGUINTE (tick 1x/min). Aguardar
  // completed evita falso-negativo de timing. Detectar completed mentiroso em paralelo.
  let completedMentirosoDurantePoll = false;
  const finalState = await poll(async () => {
    const s = await getCampaignState(campId);
    const pending = s.counts.queued + s.counts.sending;
    console.log(`    T1 poll: status=${s.camp?.status} queued=${s.counts.queued} sending=${s.counts.sending} sent=${s.counts.sent} failed=${s.counts.failed}`);
    // Detectar completed mentiroso (completed com queued>0)
    if (s.camp?.status === 'completed' && s.counts.queued > 0) {
      completedMentirosoDurantePoll = true;
    }
    // Sucesso: campanha completed com todas as mensagens processadas
    if (s.camp?.status === 'completed' && pending === 0 && s.total > 0) return s;
    return null;
  }, { timeoutMs: 360000, stepMs: 5000, label: 'T1-lotes' });

  if (!finalState) {
    const diagState = await getCampaignState(campId);
    logResult({ teste: 'T1', esperado: 'todas processadas em 6min', obtido: `timeout status=${diagState.camp?.status} queued=${diagState.counts.queued}`, pass: false });
    return false;
  }

  // (e) completed + completed_at
  const isCompleted = finalState.camp?.status === 'completed';
  const hasCompletedAt = !!finalState.camp?.completed_at;
  const allProcessed = (finalState.counts.sent + finalState.counts.failed) === 36;
  const noCompletedMentiroso = !completedMentirosoDurantePoll;

  const pass = startFast && hasMessages && isCompleted && hasCompletedAt && allProcessed && noCompletedMentiroso;
  logResult({
    teste: 'T1',
    esperado: `start<10s + 36 msgs + completed + completed_at + queued=0 + sem-completed-mentiroso`,
    obtido: `startMs=${responseMs} msgs=${immediateState.total} status=${finalState.camp?.status} completed_at=${finalState.camp?.completed_at} sent=${finalState.counts.sent} failed=${finalState.counts.failed} completedMentiroso=${completedMentirosoDurantePoll}`,
    pass,
  });
  return pass;
}

// TESTE 2 — pausa/retomada (CAMP-03)
async function test2(channelId) {
  console.log('\n=== TESTE 2: pausa/retomada ===');
  const contacts = await createContacts(12);
  const campId = await mkCampaign(channelId, contacts, 'T2-pausa', { delayMin: 3, delayMax: 3 });

  await invoke('start_campaign', campId, 15000);

  // Aguardar >= 3 processadas
  console.log('  aguardando >= 3 processadas...');
  const stateBeforePause = await poll(async () => {
    const s = await getCampaignState(campId);
    const done = s.counts.sent + s.counts.failed;
    console.log(`    T2 pre-pause: queued=${s.counts.queued} done=${done}`);
    if (done >= 3) return s;
    return null;
  }, { timeoutMs: 120000, stepMs: 3000, label: 'T2-pre-pause' });

  if (!stateBeforePause) {
    logResult({ teste: 'T2', esperado: '>= 3 processadas antes de pausar', obtido: 'timeout', pass: false });
    return false;
  }

  const processedBeforePause = stateBeforePause.counts.sent + stateBeforePause.counts.failed;
  console.log(`  ${processedBeforePause} processadas, pausando...`);

  const { status: pauseStatus } = await invoke('pause_campaign', campId);
  if (pauseStatus !== 200) {
    logResult({ teste: 'T2', esperado: 'pause 200', obtido: `pause retornou ${pauseStatus}`, pass: false });
    return false;
  }

  const { data: pausedCamp } = await admin.from('campaigns_crmecoup').select('status').eq('id', campId).single();
  const isPaused = pausedCamp?.status === 'paused';
  console.log(`  status apos pause: ${pausedCamp?.status} (isPaused=${isPaused})`);

  // Aguardar 80s (cobre 1 tick inteiro)
  console.log('  aguardando 80s para verificar congelamento...');
  for (let i = 0; i < 8; i++) {
    await sleep(10000);
    const s = await getCampaignState(campId);
    console.log(`    T2 paused check ${(i+1)*10}s: queued=${s.counts.queued} done=${s.counts.sent + s.counts.failed}`);
  }

  const stateAfterWait = await getCampaignState(campId);
  const processedAfterWait = stateAfterWait.counts.sent + stateAfterWait.counts.failed;
  const froze = processedAfterWait <= processedBeforePause + 1;
  console.log(`  processadas apos 80s: ${processedAfterWait} (max esperado: ${processedBeforePause + 1}, freeze=${froze})`);

  // Resume
  console.log('  resume...');
  const { status: resumeStatus } = await invoke('resume_campaign', campId);
  if (resumeStatus !== 200) {
    logResult({ teste: 'T2', esperado: 'resume 200', obtido: `resume retornou ${resumeStatus}`, pass: false });
    return false;
  }

  // Poll 5min: completed com todas processadas
  const finalState = await poll(async () => {
    const s = await getCampaignState(campId);
    console.log(`    T2 post-resume: status=${s.camp?.status} queued=${s.counts.queued} done=${s.counts.sent + s.counts.failed}`);
    if (s.counts.queued === 0 && s.counts.sending === 0 && s.camp?.status === 'completed') return s;
    return null;
  }, { timeoutMs: 300000, stepMs: 5000, label: 'T2-post-resume' });

  if (!finalState) {
    const diagState = await getCampaignState(campId);
    logResult({ teste: 'T2', esperado: 'completed + todas processadas em 5min', obtido: `timeout status=${diagState.camp?.status} queued=${diagState.counts.queued} done=${diagState.counts.sent + diagState.counts.failed}`, pass: false });
    return false;
  }

  const allDone = (finalState.counts.sent + finalState.counts.failed) === 12;
  const isCompleted = finalState.camp?.status === 'completed';
  // Nenhuma queued perdida — resume que finalizava sem enviar morreu
  const noQueudLost = finalState.counts.queued === 0 && finalState.counts.cancelled === 0;

  const pass = isPaused && froze && allDone && isCompleted && noQueudLost;
  logResult({
    teste: 'T2',
    esperado: `paused + freeze<=+1 + resume + completed + sent+failed=12 + sem-queued-perdido`,
    obtido: `paused=${isPaused} freeze=${froze}(${processedAfterWait}<=${processedBeforePause+1}) completed=${isCompleted} sent=${finalState.counts.sent} failed=${finalState.counts.failed} queued=${finalState.counts.queued}`,
    pass,
  });
  return pass;
}

// TESTE 3 — cancelar (CAMP-04)
async function test3(channelId) {
  console.log('\n=== TESTE 3: cancelar ===');
  const contacts = await createContacts(12);
  const campId = await mkCampaign(channelId, contacts, 'T3-cancel', { delayMin: 2, delayMax: 2 });

  await invoke('start_campaign', campId, 15000);

  // Aguardar >= 2 processadas
  console.log('  aguardando >= 2 processadas...');
  const stateBeforeCancel = await poll(async () => {
    const s = await getCampaignState(campId);
    const done = s.counts.sent + s.counts.failed;
    console.log(`    T3 pre-cancel: queued=${s.counts.queued} done=${done}`);
    if (done >= 2) return s;
    return null;
  }, { timeoutMs: 120000, stepMs: 3000, label: 'T3-pre-cancel' });

  if (!stateBeforeCancel) {
    logResult({ teste: 'T3', esperado: '>= 2 processadas antes de cancelar', obtido: 'timeout', pass: false });
    return false;
  }

  console.log('  cancelando...');
  const { status: cancelStatus, data: cancelData } = await invoke('cancel_campaign', campId);
  if (cancelStatus !== 200) {
    logResult({ teste: 'T3', esperado: 'cancel 200', obtido: `${cancelStatus} ${JSON.stringify(cancelData)}`, pass: false });
    return false;
  }

  // Aguardar propagação
  await sleep(5000);
  const finalState = await getCampaignState(campId);
  console.log(`  estado pós-cancel: status=${finalState.camp?.status} cancelled_at=${finalState.camp?.cancelled_at} queued=${finalState.counts.queued} cancelled_msgs=${finalState.counts.cancelled}`);

  const isCancelled = finalState.camp?.status === 'cancelled';
  const hasCancelledAt = !!finalState.camp?.cancelled_at;
  const noQueued = finalState.counts.queued === 0;

  // Aguardar 80s e verificar que contagens NAO mudaram (motor nao toca campanha cancelada)
  console.log('  aguardando 80s para verificar que motor nao toca campanha cancelada...');
  for (let i = 0; i < 4; i++) {
    await sleep(20000);
    const s = await getCampaignState(campId);
    console.log(`    T3 frozen check ${(i+1)*20}s: queued=${s.counts.queued} cancelled=${s.counts.cancelled}`);
  }
  const stateAfterWait = await getCampaignState(campId);
  const queuedAfterWait = stateAfterWait.counts.queued;
  const motorNaoTouca = queuedAfterWait === 0; // permanece 0

  const pass = isCancelled && hasCancelledAt && noQueued && motorNaoTouca;
  logResult({
    teste: 'T3',
    esperado: `status=cancelled + cancelled_at!=null + queued=0 + motor-nao-toca`,
    obtido: `status=${finalState.camp?.status} cancelled_at=${finalState.camp?.cancelled_at} queued=${finalState.counts.queued} queuedApos80s=${queuedAfterWait} cancelled_msgs=${finalState.counts.cancelled}`,
    pass,
  });
  return pass;
}

// TESTE 4 — agendada +2min (CAMP-05)
// Roda SEM preCreateConversations (workaround removido — fix real via 'starting' status).
async function test4(channelId) {
  console.log('\n=== TESTE 4: campanha agendada +2min ===');
  const contacts = await createContacts(5);

  const scheduledAt = new Date(Date.now() + 120_000).toISOString();
  console.log(`  scheduled_at=${scheduledAt}`);

  const campId = await mkCampaign(channelId, contacts, 'T4-agendada', {
    scheduledAt,
    status: 'scheduled',
    delayMin: 1,
    delayMax: 1,
  });

  // ZERO invokes — aguardar scheduler-tick disparar
  // Poll exige status=completed (nao so queued=0+sending=0): o try_complete_campaign
  // e chamado pelo processBatch do tick seguinte; aguardar completed evita falso-negativo
  // de timing quando o ultimo batch encerra por budget antes de chamar try_complete.
  console.log('  aguardando scheduler-tick (poll 6min)...');
  const finalState = await poll(async () => {
    const s = await getCampaignState(campId);
    console.log(`    T4 poll: status=${s.camp?.status} started_at=${s.camp?.started_at} queued=${s.counts.queued} done=${s.counts.sent + s.counts.failed}`);
    if (s.camp?.status === 'completed' && s.counts.queued === 0 && s.total > 0) return s;
    return null;
  }, { timeoutMs: 360000, stepMs: 5000, label: 'T4-agendada' });

  if (!finalState) {
    const diagState = await getCampaignState(campId);
    logResult({ teste: 'T4', esperado: 'disparou sozinha + completed em 6min', obtido: `timeout status=${diagState.camp?.status} started_at=${diagState.camp?.started_at}`, pass: false });
    return false;
  }

  const isCompleted = finalState.camp?.status === 'completed';
  const hasStartedAt = !!finalState.camp?.started_at;
  const startedAfterScheduled = !finalState.camp?.started_at || !scheduledAt ||
    new Date(finalState.camp.started_at) >= new Date(scheduledAt);
  const allProcessed = (finalState.counts.sent + finalState.counts.failed) === 5;

  const pass = isCompleted && hasStartedAt && startedAfterScheduled && allProcessed;
  logResult({
    teste: 'T4',
    esperado: `disparou sozinha + completed + started_at>=scheduled_at + sent+failed=5`,
    obtido: `status=${finalState.camp?.status} started_at=${finalState.camp?.started_at} scheduled_at=${scheduledAt} startedAfterScheduled=${startedAfterScheduled} sent=${finalState.counts.sent} failed=${finalState.counts.failed}`,
    pass,
  });
  return pass;
}

// TESTE 6 — boost (CAMP-07)
async function test6() {
  console.log('\n=== TESTE 6: boost — 6 leads processados ===');
  const { automationId, tagName } = await setupBoostAutomation();
  const contacts = await createContacts(6);

  const boostId = await createBoost(automationId, contacts.map(c => c.id), {
    delay_between_ms: 1000,
    batch_size: 10,
  });

  // Flip para running via update service role (como 63-04-proof)
  await admin.from('boosts_crmecoup')
    .update({ status: 'running', started_at: new Date().toISOString() })
    .eq('id', boostId);

  console.log(`  boost ${boostId} setado como running, invocando boosts-process...`);

  // Invocar boosts-process
  const { error: invokeErr } = await admin.functions.invoke('boosts-process', {
    body: { boost_id: boostId },
  });
  if (invokeErr) {
    console.warn(`  boosts-process invoke info: ${invokeErr.message}`);
  }

  // Poll 4min: 6 leads success
  console.log('  polling até 6 leads=success (4min)...');
  const finalLeads = await poll(async () => {
    const { data } = await admin.from('boost_leads_crmecoup').select('status, contact_id').eq('boost_id', boostId);
    const successCount = (data || []).filter(l => l.status === 'success').length;
    const pendingCount = (data || []).filter(l => l.status === 'pending').length;
    const processingCount = (data || []).filter(l => l.status === 'processing').length;
    const failedCount = (data || []).filter(l => l.status === 'failed').length;
    console.log(`    T6 leads: success=${successCount} pending=${pendingCount} processing=${processingCount} failed=${failedCount}`);
    if (successCount === 6) return data;
    if (pendingCount === 0 && processingCount === 0) return data; // terminou (com falhas)
    return null;
  }, { timeoutMs: 240000, stepMs: 5000, label: 'T6-leads' });

  if (!finalLeads) {
    const { data: diagLeads } = await admin.from('boost_leads_crmecoup').select('status').eq('boost_id', boostId);
    logResult({ teste: 'T6', esperado: '6 leads success em 4min', obtido: `timeout leads=${JSON.stringify(diagLeads?.map(l => l.status))}`, pass: false });
    return false;
  }

  const successCount = finalLeads.filter(l => l.status === 'success').length;
  const failedCount = finalLeads.filter(l => l.status === 'failed').length;

  // Verificar tag aplicada nos contatos
  const { data: tagRows } = await admin.from('tags_crmecoup').select('id').eq('org_id', ORG_ID).eq('name', tagName);
  const tagId = tagRows?.[0]?.id;
  let tagsApplied = false;
  if (tagId) {
    const { data: ctRows } = await admin.from('contact_tags_crmecoup').select('contact_id').eq('tag_id', tagId);
    const taggedIds = new Set((ctRows || []).map(r => r.contact_id));
    tagsApplied = contacts.every(c => taggedIds.has(c.id));
    console.log(`  tag "${tagName}" aplicada: ${taggedIds.size}/6 contatos`);
  } else {
    console.log(`  tag "${tagName}" nao encontrada (pode ser que automacao falhou silenciosamente)`);
  }

  // Verificar boost completed
  const { data: boostRow } = await admin.from('boosts_crmecoup')
    .select('status, processed_leads, successful_leads, completed_at')
    .eq('id', boostId).single();
  console.log(`  boost: status=${boostRow?.status} processed=${boostRow?.processed_leads} successful=${boostRow?.successful_leads}`);

  const isCompleted = boostRow?.status === 'completed';
  const allLeadsSuccess = successCount === 6;
  const boostProcessed = boostRow?.processed_leads === 6;
  const boostSuccessful = boostRow?.successful_leads === 6;
  const hasCompletedAt = !!boostRow?.completed_at;

  const pass = allLeadsSuccess && tagsApplied && isCompleted && boostProcessed && boostSuccessful && hasCompletedAt;
  logResult({
    teste: 'T6',
    esperado: `6/6 success + tag aplicada + boost completed + processed=6 + successful=6`,
    obtido: `success=${successCount}/6 failed=${failedCount} tagsApplied=${tagsApplied} boostStatus=${boostRow?.status} processed=${boostRow?.processed_leads} successful=${boostRow?.successful_leads}`,
    pass,
  });
  return pass;
}

// ─── CLEANUP ─────────────────────────────────────────────────────────────────
async function cleanup() {
  console.log('\n=== CLEANUP ===');

  // boost_leads -> boosts
  for (const boostId of created.boostIds) {
    await admin.from('boost_leads_crmecoup').delete().eq('boost_id', boostId);
    await admin.from('boosts_crmecoup').delete().eq('id', boostId);
  }

  // contact_tags -> tags (por nome)
  for (const tagName of created.tagNames) {
    const { data: tags } = await admin.from('tags_crmecoup').select('id').eq('org_id', ORG_ID).eq('name', tagName);
    for (const tag of tags || []) {
      await admin.from('contact_tags_crmecoup').delete().eq('tag_id', tag.id);
      await admin.from('tags_crmecoup').delete().eq('id', tag.id);
    }
  }

  // messages -> campaign_filters -> campaigns
  if (created.campaignIds.length > 0) {
    await admin.from('messages_crmecoup').delete().in('campaign_id', created.campaignIds);
    await admin.from('campaign_filters_crmecoup').delete().in('campaign_id', created.campaignIds);
    await admin.from('campaigns_crmecoup').delete().in('id', created.campaignIds);
  }

  // conversations do canal sintético
  if (created.channelIds.length > 0) {
    const { data: convs } = await admin.from('conversations_crmecoup').select('id').in('channel_id', created.channelIds);
    if (convs && convs.length > 0) {
      const convIds = convs.map(c => c.id);
      await admin.from('messages_crmecoup').delete().in('conversation_id', convIds);
      await admin.from('conversations_crmecoup').delete().in('id', convIds);
    }
  }

  // contacts
  if (created.contactIds.length > 0) {
    await admin.from('contacts_crmecoup').delete().in('id', created.contactIds);
  }

  // automation: edges -> nodes -> automation
  if (created.automationEdgeIds.length > 0) {
    await admin.from('automation_edges_crmecoup').delete().in('id', created.automationEdgeIds);
  }
  if (created.automationNodeIds.length > 0) {
    await admin.from('automation_nodes_crmecoup').delete().in('id', created.automationNodeIds);
  }
  if (created.automationIds.length > 0) {
    await admin.from('automations_crmecoup').delete().in('id', created.automationIds);
  }

  // canal sintético
  if (created.channelIds.length > 0) {
    await admin.from('channels_crmecoup').delete().in('id', created.channelIds);
  }

  // ─── Assert resíduo zero ───────────────────────────────────────────────────
  console.log('\n[CLEANUP] verificando resíduo...');
  let residuo = false;

  const checks = [
    { table: 'campaigns_crmecoup', field: 'id', ids: created.campaignIds, label: 'campaigns' },
    { table: 'contacts_crmecoup', field: 'id', ids: created.contactIds, label: 'contacts' },
    { table: 'boosts_crmecoup', field: 'id', ids: created.boostIds, label: 'boosts' },
    { table: 'channels_crmecoup', field: 'id', ids: created.channelIds, label: 'channels' },
    { table: 'automations_crmecoup', field: 'id', ids: created.automationIds, label: 'automations' },
  ];

  for (const { table, field, ids, label } of checks) {
    if (ids.length === 0) continue;
    const { data } = await admin.from(table).select(field).in(field, ids);
    if (data && data.length > 0) {
      console.error(`[CLEANUP] RESIDUO ${label}: ${data.length} registros`);
      residuo = true;
    }
  }

  // Verificação por prefixo nome
  const namePrefixChecks = [
    { table: 'campaigns_crmecoup', col: 'name' },
    { table: 'contacts_crmecoup', col: 'name' },
    { table: 'boosts_crmecoup', col: 'name' },
    { table: 'automations_crmecoup', col: 'name' },
  ];
  for (const { table, col } of namePrefixChecks) {
    const { data } = await admin.from(table).select('id').like(col, `${PREFIX}%`);
    if (data && data.length > 0) {
      console.error(`[CLEANUP] RESIDUO por prefix em ${table}: ${data.length}`);
      residuo = true;
    }
  }

  if (!residuo) {
    console.log('[CLEANUP] OK — zero resíduo [E2E]');
  } else {
    console.warn('[CLEANUP] AVISO — resíduo detectado');
  }

  return residuo;
}

// ─── MAIN ─────────────────────────────────────────────────────────────────────
async function main() {
  console.log('\n=== 63-05 campaigns-engine.e2e.mjs ===\n');
  console.log(`ORG_ID: ${ORG_ID}`);
  console.log(`SUPABASE_URL: ${SUPABASE_URL}`);

  let channelId;
  let residuo = false;

  try {
    channelId = await createSyntheticChannel();
    console.log(`Canal sintético: ${channelId}\n`);

    // T1 roda 2x para validar variancia da race CAMP-01 (sem preCreateConversations).
    // A segunda execucao usa novos 36 contatos para evitar colisao de uniqueness.
    console.log('\n--- T1 primeira execucao ---');
    await test1(channelId);
    console.log('\n--- T1 segunda execucao (variancia da race) ---');
    await test1(channelId);
    await test2(channelId);
    await test3(channelId);
    await test4(channelId); // usa mesmo canal sintético para o filtro custom_phones
    await test6(); // boost (sem canal de campanhas)

  } finally {
    residuo = await cleanup();
  }

  // ─── Relatório ──────────────────────────────────────────────────────────────
  console.log('\n=== RESULTADOS FINAIS ===\n');
  const allPass = results.every(r => r.pass);
  const passCount = results.filter(r => r.pass).length;

  for (const r of results) {
    const mark = r.pass ? 'OK  ' : 'FAIL';
    console.log(`[${mark}] ${r.teste}: ${r.esperado}`);
    if (!r.pass) console.log(`      obtido: ${r.obtido}`);
  }

  console.log(`\n${passCount}/${results.length} testes passaram`);
  console.log(`Resíduo [E2E]: ${residuo ? 'DETECTADO' : 'zero'}`);

  const jsonOut = JSON.stringify(results, null, 2);
  console.log('\nJSON_RESULTS:', jsonOut);

  if (!allPass || residuo) {
    process.exit(1);
  }
  console.log('\n✓ Todos os testes passaram — motor OK');
}

main().catch(err => {
  console.error('\nERRO FATAL:', err);
  process.exit(1);
});

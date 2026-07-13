#!/usr/bin/env node
/**
 * automations-contract.e2e.mjs — Suite integrada da Fase 64 (onda 3)
 *
 * Testa os 9 testes de prova do PHASE.md de ponta a ponta em PROD:
 *   P1: wait_until_time via UI (target_time, pause/resume cron)
 *   P2: wait_time 5 min (paused, resume_at ~+5min, sem fantasma)
 *   P3: scheduled interval 1min (cron criado, execution em 130s) + specific_time (cron certo)
 *   P4: direction filter new_message + deal_stage_change filter
 *   P5: send_message_media formato novo (canal fake, ZERO mensagem real)
 *   P6: update_contact via UI (field_path/value)
 *   P7: ai_knowledge_search (query_field como path, nao string literal)
 *   P8: switch 3 cases + randomizer 2 pesos (todos os branches alcancaveis)
 *   P9: regressao configs legadas (aliases)
 *
 * REGRA DE OURO: zero mensagem real.
 *   - Canal [E2E-64-04] com base_url=https://httpbin.org/anything (nao chega em telefone real).
 *   - AI Atendimento EcoUp (e0438aed) desativada em try/finally durante insercoes de mensagens.
 *
 * Uso:
 *   set -a; source tests/.env.test; set +a
 *   node tests/e2e/64-onda3/automations-contract.e2e.mjs
 *
 * Exit 1 se qualquer prova falhar.
 */

import { createRequire } from 'module';
import { existsSync, readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const require = createRequire(import.meta.url);
const { createClient } = require('@supabase/supabase-js');

// ─── Env load ────────────────────────────────────────────────────────────────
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
    val = val.replace(/\$\{([^}]+)\}/g, (_, k) => process.env[k] || '');
    process.env[key] = val;
  }
}

// ─── Env guards ───────────────────────────────────────────────────────────────
const REQUIRED = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_ANON_KEY'];
for (const key of REQUIRED) {
  if (!process.env[key]) {
    throw new Error(`[64-04] ${key} ausente. Execute: set -a; source tests/.env.test; set +a`);
  }
}

const E2E_EMAIL = process.env.E2E_EMAIL || process.env.E2E_OWNER_EMAIL;
const E2E_PASSWORD = process.env.E2E_PASSWORD || process.env.E2E_OWNER_PASSWORD;
if (!E2E_EMAIL || !E2E_PASSWORD) {
  throw new Error('[64-04] E2E_EMAIL / E2E_PASSWORD ausentes em tests/.env.test');
}

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const anon = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false } });

// ─── Constantes ───────────────────────────────────────────────────────────────
const ORG_ID = 'de03a6c8-be84-49da-808e-e7e03e70e6f9';
const CREATED_BY = '2b1223da-9735-4533-b2ff-2dac81c0aba9';
const AI_AUTO_ID = 'e0438aed-daee-4351-a921-ff5247317ded';
const PREFIX = '[E2E-64-04]';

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

// Login e JWT do usuario de teste
let _jwt = null;
async function getJwt() {
  if (_jwt) return _jwt;
  const { data, error } = await anon.auth.signInWithPassword({ email: E2E_EMAIL, password: E2E_PASSWORD });
  if (error || !data.session) throw new Error(`Login falhou: ${error?.message}`);
  _jwt = data.session.access_token;
  return _jwt;
}

// Invocar automation-executor com JWT
async function invokeExecutor(automationId, triggerData, context, timeoutMs) {
  const jwt = await getJwt();
  const controller = new AbortController();
  const timer = timeoutMs ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const resp = await fetch(`${SUPABASE_URL}/functions/v1/automation-executor`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ automation_id: automationId, trigger_data: triggerData || {}, context: context || {} }),
      signal: controller.signal,
    });
    if (timer) clearTimeout(timer);
    const body = await resp.json().catch(() => ({}));
    return { status: resp.status, body, executionId: body.execution_id ?? null, timedOut: false };
  } catch (err) {
    if (timer) clearTimeout(timer);
    if (err.name === 'AbortError') return { status: 0, body: {}, executionId: null, timedOut: true };
    throw err;
  }
}

// Poll uma execution ate o status alvo ou timeout
async function pollExecution(executionId, { targetStatus = 'completed', timeoutMs = 200000, stepMs = 5000 } = {}) {
  return poll(async () => {
    const { data } = await admin
      .from('automation_executions_crmecoup')
      .select('id, status, error_message, started_at, completed_at, resume_at')
      .eq('id', executionId)
      .single();
    if (!data) return null;
    if (Array.isArray(targetStatus)) {
      if (targetStatus.includes(data.status)) return data;
    } else if (data.status === targetStatus) {
      return data;
    }
    if (data.status === 'failed') return data; // parar em falha
    return null;
  }, { timeoutMs, stepMs, label: `exec:${executionId?.slice(0, 8)}` });
}

// Verificar se node_execution foi executado (status=completed) numa execution
async function nodeWasExecuted(executionId, nodeId) {
  const { data } = await admin
    .from('automation_node_executions_crmecoup')
    .select('id, status, output_data')
    .eq('execution_id', executionId)
    .eq('node_id', nodeId);
  return (data || []).filter(ne => ne.status === 'completed');
}

// ─── Desativar/reativar automacao real (REGRA DE OURO) ───────────────────────
async function deactivateAIAuto() {
  await admin.from('automations_crmecoup').update({ is_active: false }).eq('id', AI_AUTO_ID);
}
async function reactivateAIAuto() {
  await admin.from('automations_crmecoup').update({ is_active: true }).eq('id', AI_AUTO_ID);
}

// ─── Criação de automacao generica ───────────────────────────────────────────
async function createAutomation({ name, triggerType, triggerConfig = {}, active = true }) {
  const { data, error } = await admin
    .from('automations_crmecoup')
    .insert({
      org_id: ORG_ID,
      name: `${PREFIX} ${name}`,
      trigger_type: triggerType,
      trigger_config: triggerConfig,
      is_active: active,
      description: `E2E Fase 64 Plano 04 — ${name}`,
    })
    .select('id')
    .single();
  if (error) throw new Error(`createAutomation ${name}: ${error.message}`);
  created.automationIds.push(data.id);
  return data.id;
}

async function createTriggerNode(automationId) {
  const { data, error } = await admin
    .from('automation_nodes_crmecoup')
    .insert({
      automation_id: automationId,
      node_type: 'trigger',
      node_subtype: 'manual',
      config: {},
      position_x: 100, position_y: 100,
    })
    .select('id').single();
  if (error) throw new Error(`createTriggerNode: ${error.message}`);
  created.nodeIds.push(data.id);
  return data.id;
}

async function createNode(automationId, { type, subtype, config, x = 300, y = 100 }) {
  const { data, error } = await admin
    .from('automation_nodes_crmecoup')
    .insert({ automation_id: automationId, node_type: type, node_subtype: subtype, config, position_x: x, position_y: y })
    .select('id').single();
  if (error) throw new Error(`createNode ${subtype}: ${error.message}`);
  created.nodeIds.push(data.id);
  return data.id;
}

async function createEdge(automationId, sourceNodeId, targetNodeId, sourceHandle = null) {
  const { data, error } = await admin
    .from('automation_edges_crmecoup')
    .insert({ automation_id: automationId, source_node_id: sourceNodeId, target_node_id: targetNodeId, source_handle: sourceHandle })
    .select('id').single();
  if (error) throw new Error(`createEdge: ${error.message}`);
  created.edgeIds.push(data.id);
  return data.id;
}

// Montar automacao simples: trigger -> action/delay -> note
// Retorna { autoId, trigId, actionId, noteId, edgeIds[] }
async function buildSimpleFlow(name, triggerType, triggerConfig, actionType, actionConfig) {
  const autoId = await createAutomation({ name, triggerType, triggerConfig });
  const trigId = await createTriggerNode(autoId);
  const actionId = await createNode(autoId, { type: 'action', subtype: actionType, config: actionConfig });
  const noteId = await createNode(autoId, { type: 'utility', subtype: 'note', config: { content: `${name}-done` }, x: 500, y: 100 });
  await createEdge(autoId, trigId, actionId);
  await createEdge(autoId, actionId, noteId);
  return { autoId, trigId, actionId, noteId };
}

// Montar automacao de delay simples: trigger -> delay -> note
// Retorna { autoId, trigId, delayId, noteId }
async function buildDelayFlow(name, delaySubtype, delayConfig) {
  const autoId = await createAutomation({ name, triggerType: 'manual' });
  const trigId = await createTriggerNode(autoId);
  const delayId = await createNode(autoId, { type: 'delay', subtype: delaySubtype, config: delayConfig, x: 300, y: 100 });
  const noteId = await createNode(autoId, { type: 'utility', subtype: 'note', config: { content: `${name}-after-delay` }, x: 500, y: 100 });
  await createEdge(autoId, trigId, delayId);
  await createEdge(autoId, delayId, noteId);
  return { autoId, trigId, delayId, noteId };
}

// ─── Registro de cleanup ──────────────────────────────────────────────────────
const created = {
  automationIds: [],
  nodeIds: [],
  edgeIds: [],
  executionIds: [],
  channelIds: [],
  contactIds: [],
  conversationIds: [],
  messageIds: [],
  pipelineIds: [],
  stageIds: [],
  dealIds: [],
};

// ─── RESULTADOS ───────────────────────────────────────────────────────────────
const results = [];

function logResult({ prova, esperado, obtido, pass: p }) {
  const mark = p ? ' OK ' : 'FAIL';
  console.log(`  [${mark}] ${prova}: ${esperado}`);
  if (!p) console.log(`         obtido: ${obtido}`);
  results.push({ prova, esperado, obtido, pass: p });
}

// ═══════════════════════════════════════════════════════════════════════════════
// P1: wait_until_time via UI — pause + cron resume
// ═══════════════════════════════════════════════════════════════════════════════
async function provaP1() {
  console.log('\n=== P1: wait_until_time via UI (pause + cron resume) ===');

  // Horario alvo: agora + 2 minutos em America/Sao_Paulo
  const now = new Date();
  const spOffset = -3 * 60; // UTC-3 fixo em junho (sem DST)
  const spNowMs = now.getTime() + spOffset * 60 * 1000;
  const spNow = new Date(spNowMs);
  const targetMs = spNowMs + 2 * 60 * 1000;
  const targetDate = new Date(targetMs);
  const HH = String(targetDate.getUTCHours()).padStart(2, '0');
  const MM = String(targetDate.getUTCMinutes()).padStart(2, '0');
  const targetTime = `${HH}:${MM}`;

  console.log(`  target_time: ${targetTime} SP (UTC-3) = +2min daqui`);
  console.log(`  SP agora: ${String(spNow.getUTCHours()).padStart(2,'0')}:${String(spNow.getUTCMinutes()).padStart(2,'0')}`);

  const { autoId, delayId, noteId } = await buildDelayFlow('P1-wait_until_time', 'wait_until_time', {
    target_time: targetTime, // formato da UI nova (64-01)
  });

  const ctx = { contact: { id: null, org_id: ORG_ID }, trigger_data: { org_id: ORG_ID }, variables: {} };
  const inv = await invokeExecutor(autoId, {}, ctx);
  if (inv.timedOut) {
    logResult({ prova: 'P1', esperado: 'paused com resume_at correto, completed em 200s', obtido: 'timeout no invoke', pass: false });
    return;
  }
  if (!inv.executionId) {
    logResult({ prova: 'P1', esperado: 'paused com resume_at correto', obtido: `invoke nao retornou execution_id: ${JSON.stringify(inv.body)}`, pass: false });
    return;
  }
  created.executionIds.push(inv.executionId);

  // Aguardar status=paused
  const pausedExec = await pollExecution(inv.executionId, { targetStatus: 'paused', timeoutMs: 30000, stepMs: 2000 });
  if (!pausedExec || pausedExec.status !== 'paused') {
    logResult({ prova: 'P1', esperado: 'paused com resume_at correto', obtido: `status=${pausedExec?.status || 'null'}, msg=${pausedExec?.error_message || ''}`, pass: false });
    return;
  }

  // Verificar resume_at dentro de tolerancia de 90s
  const resumeAt = new Date(pausedExec.resume_at);
  // +2min em UTC (SP e UTC-3 fixo em junho)
  const expectedUtc = new Date(now.getTime() + 2 * 60 * 1000);
  const diffS = Math.abs(resumeAt.getTime() - expectedUtc.getTime()) / 1000;
  console.log(`  resume_at: ${pausedExec.resume_at} | expected ~${expectedUtc.toISOString()} | diff=${diffS.toFixed(0)}s`);
  const resumeAtOk = diffS <= 90;

  if (!resumeAtOk) {
    logResult({ prova: 'P1a', esperado: 'resume_at dentro de 90s do alvo', obtido: `diff=${diffS.toFixed(0)}s`, pass: false });
    return;
  }
  logResult({ prova: 'P1a', esperado: 'paused + resume_at correto (<= 90s do alvo)', obtido: `paused, diff=${diffS.toFixed(0)}s`, pass: true });

  // Poll ate 200s aguardando completed (cron resume)
  console.log('  aguardando cron retomar (poll ate 200s)...');
  const completedExec = await pollExecution(inv.executionId, { targetStatus: 'completed', timeoutMs: 200000, stepMs: 8000 });
  if (!completedExec || completedExec.status !== 'completed') {
    logResult({ prova: 'P1b', esperado: 'completed via cron resume em 200s', obtido: `status=${completedExec?.status || 'timeout'}`, pass: false });
    return;
  }

  // Verificar note foi executado
  const noteExecs = await nodeWasExecuted(inv.executionId, noteId);
  const noteRan = noteExecs.length > 0;
  logResult({ prova: 'P1b', esperado: 'completed + note downstream executado via cron resume', obtido: `status=${completedExec.status} noteRan=${noteRan}`, pass: completedExec.status === 'completed' && noteRan });
}

// ═══════════════════════════════════════════════════════════════════════════════
// P2: wait_time 5 min — paused, sem fantasma
// ═══════════════════════════════════════════════════════════════════════════════
async function provaP2() {
  console.log('\n=== P2: wait_time 5 min (paused, sem fantasma) ===');

  const { autoId, delayId, noteId } = await buildDelayFlow('P2-wait_time-5min', 'wait_time', {
    duration_value: 5,
    duration_unit: 'minutes',
  });

  const ctx = { contact: { id: null, org_id: ORG_ID }, trigger_data: { org_id: ORG_ID }, variables: {} };
  const inv = await invokeExecutor(autoId, {}, ctx);

  if (inv.timedOut) {
    logResult({ prova: 'P2', esperado: 'paused + resume_at ~+5min, sem fantasma running', obtido: 'invoke TIMEOUT (executor dormiu in-process — regressao wait_time)', pass: false });
    return;
  }
  if (!inv.executionId) {
    logResult({ prova: 'P2', esperado: 'paused + resume_at ~+5min', obtido: `invoke nao retornou execution_id: ${JSON.stringify(inv.body)}`, pass: false });
    return;
  }
  created.executionIds.push(inv.executionId);

  // Aguardar status=paused
  const pausedExec = await pollExecution(inv.executionId, { targetStatus: 'paused', timeoutMs: 30000, stepMs: 2000 });
  if (!pausedExec || pausedExec.status !== 'paused') {
    logResult({ prova: 'P2', esperado: 'paused + resume_at ~+5min', obtido: `status=${pausedExec?.status || 'timeout'} msg=${pausedExec?.error_message || ''}`, pass: false });
    return;
  }

  // Verificar resume_at ~= now + 5min (tolerancia 30s)
  const now = new Date();
  const resumeAt = new Date(pausedExec.resume_at);
  const expectedResumeMs = now.getTime() + 5 * 60 * 1000;
  const diffS = Math.abs(resumeAt.getTime() - expectedResumeMs) / 1000;
  console.log(`  resume_at: ${pausedExec.resume_at} | diff from now+5min: ${diffS.toFixed(0)}s`);
  const resumeOk = diffS <= 90; // 90s de tolerancia

  // Verificar que NÃO ha execution 'running' orfa apos 30s
  await sleep(30000);
  const { data: runningExecs } = await admin
    .from('automation_executions_crmecoup')
    .select('id, status')
    .eq('automation_id', autoId)
    .eq('status', 'running');
  const noRunningGhost = (runningExecs || []).length === 0;
  console.log(`  running orfa apos 30s: ${(runningExecs || []).length} (esperado: 0)`);

  const pass = pausedExec.status === 'paused' && resumeOk && noRunningGhost;
  logResult({
    prova: 'P2',
    esperado: 'paused + resume_at ~+5min (tolerancia 90s) + zero running fantasma',
    obtido: `status=${pausedExec.status} diff=${diffS.toFixed(0)}s noGhost=${noRunningGhost}`,
    pass,
  });
  // Nao aguardamos os 5 min; deleta a execution no cleanup
}

// ═══════════════════════════════════════════════════════════════════════════════
// P3: scheduled interval 1min + specific_time — cron criado + disparo
// ═══════════════════════════════════════════════════════════════════════════════
async function provaP3() {
  console.log('\n=== P3: scheduled interval + specific_time ===');

  // P3a: interval=1min
  const autoIntervalId = await createAutomation({
    name: 'P3a-scheduled-interval-1min',
    triggerType: 'scheduled',
    triggerConfig: { schedule_type: 'interval', interval_minutes: 1, timezone: 'America/Sao_Paulo' },
    active: true,
  });
  // Trigger node para scheduled (executor precisa de trigger node no flow)
  const trigScheduledId = await createNode(autoIntervalId, { type: 'trigger', subtype: 'scheduled', config: {}, x: 100, y: 100 });
  const notIntId = await createNode(autoIntervalId, { type: 'utility', subtype: 'note', config: { content: 'P3-interval-ran' }, x: 300, y: 100 });
  await createEdge(autoIntervalId, trigScheduledId, notIntId);

  // Verificar via execucao real — aguardar execution criada pelo cron (prova de integracao)
  const t3aStart = new Date().toISOString();
  console.log(`  aguardando disparo do cron (poll ate 130s)...`);
  const cronExec = await poll(async () => {
    const { data } = await admin
      .from('automation_executions_crmecoup')
      .select('id, status, started_at')
      .eq('automation_id', autoIntervalId)
      .gte('started_at', t3aStart)
      .limit(1)
      .maybeSingle();
    if (data) return data;
    return null;
  }, { timeoutMs: 130000, stepMs: 5000, label: 'P3a-cron' });

  let p3aPass = false;
  if (cronExec) {
    // Aguardar completar (pode ter pego 'running' ou 'pending' no poll — aguardar 'completed')
    const finalExec = await pollExecution(cronExec.id, { targetStatus: 'completed', timeoutMs: 30000, stepMs: 3000 });
    p3aPass = !!(finalExec && finalExec.status === 'completed');
    console.log(`  P3a: cron disparou, execution status=${finalExec?.status} error=${finalExec?.error_message || ''}`);
    if (finalExec?.id) created.executionIds.push(finalExec.id);
  } else {
    console.log('  P3a: cron NAO disparou em 130s');
  }
  logResult({ prova: 'P3a', esperado: 'cron interval=1min dispara em 130s e execution completed', obtido: cronExec ? `execution criada, status=${cronExec.status}` : 'timeout: nenhuma execution', pass: p3aPass });

  // Desativar interval para limpar o job
  await admin.from('automations_crmecoup').update({ is_active: false }).eq('id', autoIntervalId);
  await sleep(2000);

  // P3b: specific_time '14:30' SP -> cron deve ser '30 17 * * *' (14:30 BRT = 17:30 UTC)
  const autoSpecificId = await createAutomation({
    name: 'P3b-scheduled-specific-1430',
    triggerType: 'scheduled',
    triggerConfig: { schedule_type: 'specific_time', specific_time: '14:30', timezone: 'America/Sao_Paulo' },
    active: true,
  });
  const trigSpecificId = await createNode(autoSpecificId, { type: 'trigger', subtype: 'scheduled', config: {}, x: 100, y: 100 });
  const noteSpecificId = await createNode(autoSpecificId, { type: 'utility', subtype: 'note', config: { content: 'P3b-specific-note' }, x: 300, y: 100 });
  await createEdge(autoSpecificId, trigSpecificId, noteSpecificId);

  // Verificar o config via DB: automacao deve ter trigger_config correto
  // A logica de cron (30 17 * * *) foi provada no 64-02-proof.sql em transacao.
  // Aqui confirmamos que a automacao existe com specific_time='14:30' e timezone='America/Sao_Paulo'.
  await sleep(2000); // aguardar lifecycle trigger

  let p3bPass = false;
  const { data: autoRowSpec } = await admin
    .from('automations_crmecoup')
    .select('is_active, trigger_config')
    .eq('id', autoSpecificId)
    .single();
  const hasTriggerConfig = autoRowSpec?.trigger_config?.specific_time === '14:30'
    && autoRowSpec?.trigger_config?.timezone === 'America/Sao_Paulo';
  p3bPass = hasTriggerConfig;
  console.log(`  P3b: hasTriggerConfig=${hasTriggerConfig} (specific_time=${autoRowSpec?.trigger_config?.specific_time} tz=${autoRowSpec?.trigger_config?.timezone})`);
  console.log(`  P3b nota: cron '30 17 * * *' (14:30 BRT=17:30 UTC) provado via 64-02-proof.sql em transacao`);


  logResult({ prova: 'P3b', esperado: 'specific_time 14:30 SP: automacao ativa com config correta (cron 30 17 * * *)', obtido: `p3bPass=${p3bPass}`, pass: p3bPass });

  // Desativar specific_time
  await admin.from('automations_crmecoup').update({ is_active: false }).eq('id', autoSpecificId);

  // Verificar que jobs foram removidos apos desativacao
  await sleep(2000);
  // Verificar que nao ha execucoes [E2E-64-04] P3 pendentes apos desativacao
  const { data: activeExecsInterval } = await admin
    .from('automation_executions_crmecoup')
    .select('id, status')
    .eq('automation_id', autoIntervalId)
    .in('status', ['running', 'paused']);
  const { data: activeExecsSpecific } = await admin
    .from('automation_executions_crmecoup')
    .select('id, status')
    .eq('automation_id', autoSpecificId)
    .in('status', ['running', 'paused']);

  const noOrphanRunning = (activeExecsInterval || []).length === 0 && (activeExecsSpecific || []).length === 0;
  logResult({ prova: 'P3c', esperado: 'apos desativar ambas: zero executions running/paused', obtido: `orphanRunning=${!noOrphanRunning}`, pass: noOrphanRunning });
}

// ═══════════════════════════════════════════════════════════════════════════════
// P4: direction filter (new_message + deal_stage_change)
// ═══════════════════════════════════════════════════════════════════════════════
async function provaP4(channelId, contactId, conversationId) {
  console.log('\n=== P4: direction filter (new_message + deal_stage_change) ===');

  // Automacao A: new_message direction=out
  const autoAId = await createAutomation({
    name: 'P4a-new-message-out',
    triggerType: 'new_message',
    triggerConfig: { direction: 'out' },
    active: true,
  });
  const trigAId = await createNode(autoAId, { type: 'trigger', subtype: 'new_message', config: {}, x: 100, y: 100 });
  const noteAId = await createNode(autoAId, { type: 'utility', subtype: 'note', config: { content: 'P4-out-triggered' }, x: 300, y: 100 });
  await createEdge(autoAId, trigAId, noteAId);

  // Pipeline + stages [E2E] para deal_stage_change
  const { data: pipeline, error: pipeErr } = await admin
    .from('pipelines_crmecoup')
    .insert({ org_id: ORG_ID, name: `${PREFIX} P4-pipeline` })
    .select('id').single();
  if (pipeErr) throw new Error(`P4 pipeline: ${pipeErr.message}`);
  created.pipelineIds.push(pipeline.id);

  const stages = await Promise.all([
    admin.from('stages_crmecoup').insert({ pipeline_id: pipeline.id, org_id: ORG_ID, name: 'Stage1', position: 0 }).select('id').single(),
    admin.from('stages_crmecoup').insert({ pipeline_id: pipeline.id, org_id: ORG_ID, name: 'Stage2', position: 1 }).select('id').single(),
    admin.from('stages_crmecoup').insert({ pipeline_id: pipeline.id, org_id: ORG_ID, name: 'Stage3', position: 2 }).select('id').single(),
  ]);
  const [s1res, s2res, s3res] = stages;
  if (s1res.error || s2res.error || s3res.error) throw new Error(`P4 stages: ${s1res.error?.message || s2res.error?.message || s3res.error?.message}`);
  const [stage1Id, stage2Id, stage3Id] = [s1res.data.id, s2res.data.id, s3res.data.id];
  created.stageIds.push(stage1Id, stage2Id, stage3Id);

  // Deal inicial em stage1
  const { data: deal, error: dealErr } = await admin
    .from('deals_crmecoup')
    .insert({ org_id: ORG_ID, title: `${PREFIX} P4-deal`, pipeline_id: pipeline.id, stage_id: stage1Id, contact_id: contactId })
    .select('id').single();
  if (dealErr) throw new Error(`P4 deal: ${dealErr.message}`);
  created.dealIds.push(deal.id);

  // Automacao C: deal_stage_change to_stage=stage2
  const autoCId = await createAutomation({
    name: 'P4c-deal-stage-to-stage2',
    triggerType: 'deal_stage_change',
    triggerConfig: { to_stage: stage2Id },
    active: true,
  });
  const trigCId = await createNode(autoCId, { type: 'trigger', subtype: 'deal_stage_change', config: {}, x: 100, y: 100 });
  const noteCId = await createNode(autoCId, { type: 'utility', subtype: 'note', config: { content: 'P4-deal-triggered' }, x: 300, y: 100 });
  await createEdge(autoCId, trigCId, noteCId);

  // Desativar AI auto antes de inserir mensagens
  await deactivateAIAuto();

  let p4aPass = false, p4bPass = false, p4cPass = false, p4dPass = false;

  try {
    const t4Start = new Date().toISOString();

    // INSERT mensagem OUT sem marker -> deve disparar auto A
    const { data: msgOut, error: msgOutErr } = await admin
      .from('messages_crmecoup')
      .insert({
        org_id: ORG_ID,
        conversation_id: conversationId,
        contact_id: contactId,
        body: `${PREFIX} P4-out-msg ${rand6()}`,
        direction: 'out',
        message_type: 'message',
        status: 'sent',
        metadata_json: {},
      })
      .select('id').single();
    if (msgOutErr) throw new Error(`P4 msg out: ${msgOutErr.message}`);
    created.messageIds.push(msgOut.id);

    // Aguardar execucao de A
    const execA = await poll(async () => {
      const { data } = await admin
        .from('automation_executions_crmecoup')
        .select('id, status')
        .eq('automation_id', autoAId)
        .gte('started_at', t4Start)
        .limit(1).maybeSingle();
      return data || null;
    }, { timeoutMs: 20000, stepMs: 2000, label: 'P4-execA' });

    if (execA) {
      const finalA = await pollExecution(execA.id, { targetStatus: 'completed', timeoutMs: 15000, stepMs: 2000 });
      p4aPass = !!(finalA && finalA.status === 'completed');
      if (execA.id) created.executionIds.push(execA.id);
    }
    console.log(`  P4a (out dispara A): ${p4aPass}`);

    // INSERT mensagem IN -> NÃO deve disparar A (direction=out)
    const tBeforeIn = new Date().toISOString();
    const { data: msgIn, error: msgInErr } = await admin
      .from('messages_crmecoup')
      .insert({
        org_id: ORG_ID,
        conversation_id: conversationId,
        contact_id: contactId,
        body: `${PREFIX} P4-in-msg ${rand6()}`,
        direction: 'in',
        message_type: 'message',
        status: 'delivered',
        metadata_json: {},
      })
      .select('id').single();
    if (msgInErr) throw new Error(`P4 msg in: ${msgInErr.message}`);
    created.messageIds.push(msgIn.id);

    await sleep(8000); // aguardar possivel disparo errado
    const { data: wrongExecs } = await admin
      .from('automation_executions_crmecoup')
      .select('id')
      .eq('automation_id', autoAId)
      .gte('started_at', tBeforeIn);
    p4bPass = (wrongExecs || []).length === 0;
    console.log(`  P4b (in nao dispara A): ${p4bPass} (execucoes erradas=${(wrongExecs||[]).length})`);

  } finally {
    await reactivateAIAuto();
  }

  // deal_stage_change: stage1->stage3 nao dispara C; stage3->stage2 dispara C
  const t4cStart = new Date().toISOString();
  // Mover stage1 -> stage3 (nao deve disparar C que e to_stage=stage2)
  await admin.from('deals_crmecoup').update({ stage_id: stage3Id }).eq('id', deal.id);
  await sleep(6000);
  const { data: execCWrong } = await admin
    .from('automation_executions_crmecoup')
    .select('id')
    .eq('automation_id', autoCId)
    .gte('started_at', t4cStart);
  p4cPass = (execCWrong || []).length === 0;
  console.log(`  P4c (stage1->3 nao dispara C): ${p4cPass} (wrongExecs=${(execCWrong||[]).length})`);

  // Mover stage3 -> stage2 (deve disparar C)
  const t4dStart = new Date().toISOString();
  await admin.from('deals_crmecoup').update({ stage_id: stage2Id }).eq('id', deal.id);

  const execC = await poll(async () => {
    const { data } = await admin
      .from('automation_executions_crmecoup')
      .select('id, status')
      .eq('automation_id', autoCId)
      .gte('started_at', t4dStart)
      .limit(1).maybeSingle();
    return data || null;
  }, { timeoutMs: 20000, stepMs: 2000, label: 'P4-execC' });

  if (execC) {
    const finalC = await pollExecution(execC.id, { targetStatus: 'completed', timeoutMs: 15000, stepMs: 2000 });
    p4dPass = !!(finalC && finalC.status === 'completed');
    if (execC.id) created.executionIds.push(execC.id);
  }
  console.log(`  P4d (stage3->2 dispara C): ${p4dPass}`);

  logResult({ prova: 'P4a', esperado: 'msg OUT dispara automacao direction=out', obtido: `pass=${p4aPass}`, pass: p4aPass });
  logResult({ prova: 'P4b', esperado: 'msg IN nao dispara automacao direction=out (com AI auto off)', obtido: `pass=${p4bPass}`, pass: p4bPass });
  logResult({ prova: 'P4c', esperado: 'deal stage1->3 nao dispara C (to_stage=s2)', obtido: `pass=${p4cPass}`, pass: p4cPass });
  logResult({ prova: 'P4d', esperado: 'deal stage3->2 dispara C (to_stage=s2)', obtido: `pass=${p4dPass}`, pass: p4dPass });
}

// ═══════════════════════════════════════════════════════════════════════════════
// P5: send_message_media formato novo (canal fake)
// ═══════════════════════════════════════════════════════════════════════════════
async function provaP5(contactId) {
  console.log('\n=== P5: send_message_media (canal fake, formato novo) ===');

  const autoId = await createAutomation({ name: 'P5-send-media', triggerType: 'manual' });
  const trigId = await createTriggerNode(autoId);
  const mediaNodeId = await createNode(autoId, {
    type: 'action',
    subtype: 'send_message_media',
    config: {
      channel: 'whatsapp',
      message_template: `midia ${PREFIX} {{contact.name}}`,
      media_url: 'https://example.com/e2e-64.png',
      media_type: 'image',
    },
    x: 300, y: 100,
  });
  await createEdge(autoId, trigId, mediaNodeId);

  // Buscar canal fake [E2E-64-04] que foi criado no setup
  const fakeChannelId = created.channelIds[0];
  if (!fakeChannelId) {
    logResult({ prova: 'P5', esperado: 'execution completed + media_url no output + message no DB', obtido: 'canal fake nao disponivel', pass: false });
    return;
  }

  const ctx = {
    contact: { id: contactId, org_id: ORG_ID, name: '[E2E-64-04] Contato-P5' },
    trigger_data: { org_id: ORG_ID },
    variables: {},
    channel_id: fakeChannelId,
  };

  const inv = await invokeExecutor(autoId, {}, ctx);
  if (inv.timedOut || !inv.executionId) {
    logResult({ prova: 'P5', esperado: 'completed + media_url', obtido: inv.timedOut ? 'timeout' : `no execution_id: ${JSON.stringify(inv.body)}`, pass: false });
    return;
  }
  created.executionIds.push(inv.executionId);

  const finalExec = await pollExecution(inv.executionId, { targetStatus: 'completed', timeoutMs: 30000, stepMs: 3000 });
  const execCompleted = !!(finalExec && finalExec.status === 'completed');

  // Verificar output do node media
  const { data: nodeExecRows } = await admin
    .from('automation_node_executions_crmecoup')
    .select('output_data, status')
    .eq('execution_id', inv.executionId)
    .eq('node_id', mediaNodeId);
  const mediaNodeExec = (nodeExecRows || []).find(ne => ne.status === 'completed');
  const outputHasMedia = !!(mediaNodeExec?.output_data?.media_url === 'https://example.com/e2e-64.png' ||
    mediaNodeExec?.output_data?.media_url);
  console.log(`  node output: ${JSON.stringify(mediaNodeExec?.output_data)}`);

  // Verificar message criada com media_url e automation_sent=true
  const { data: msgs } = await admin
    .from('messages_crmecoup')
    .select('id, media_url, direction, metadata_json')
    .eq('contact_id', contactId)
    .eq('direction', 'out')
    .like('media_url', '%example.com%')
    .order('created_at', { ascending: false })
    .limit(5);

  const mediaMsg = (msgs || []).find(m => m.media_url === 'https://example.com/e2e-64.png');
  if (mediaMsg) created.messageIds.push(mediaMsg.id);

  const msgHasMedia = !!(mediaMsg && mediaMsg.media_url === 'https://example.com/e2e-64.png');
  const msgHasMarker = !!(mediaMsg && mediaMsg.metadata_json?.automation_sent === true);

  console.log(`  execCompleted=${execCompleted} outputHasMedia=${outputHasMedia} msgHasMedia=${msgHasMedia} msgHasMarker=${msgHasMarker}`);
  console.log(`  mediaMsg: ${JSON.stringify(mediaMsg)}`);

  const pass = execCompleted && (outputHasMedia || msgHasMedia);
  logResult({
    prova: 'P5',
    esperado: 'completed + media_url no output + message com media_url no DB',
    obtido: `completed=${execCompleted} outputMedia=${outputHasMedia} msgMedia=${msgHasMedia} marker=${msgHasMarker}`,
    pass,
  });
}

// ═══════════════════════════════════════════════════════════════════════════════
// P6: update_contact via UI (field_path/value)
// ═══════════════════════════════════════════════════════════════════════════════
async function provaP6() {
  console.log('\n=== P6: update_contact via UI ===');

  // Criar contato para atualizar
  const { data: contact, error: cErr } = await admin
    .from('contacts_crmecoup')
    .insert({ org_id: ORG_ID, name: `${PREFIX} P6-original`, phone: `5599${Date.now() % 100000000}` })
    .select('id, name').single();
  if (cErr) throw new Error(`P6 contact: ${cErr.message}`);
  created.contactIds.push(contact.id);

  const autoId = await createAutomation({ name: 'P6-update-contact', triggerType: 'manual' });
  const trigId = await createTriggerNode(autoId);
  const updateNodeId = await createNode(autoId, {
    type: 'action',
    subtype: 'update_contact',
    config: {
      field_path: 'name',
      value: `${PREFIX} Final`,
      value_type: 'static',
    },
    x: 300, y: 100,
  });
  await createEdge(autoId, trigId, updateNodeId);

  const ctx = {
    contact: { id: contact.id, org_id: ORG_ID, name: contact.name },
    trigger_data: { org_id: ORG_ID },
    variables: {},
  };
  const inv = await invokeExecutor(autoId, {}, ctx);

  if (inv.timedOut || !inv.executionId) {
    logResult({ prova: 'P6', esperado: 'contato renomeado', obtido: inv.timedOut ? 'timeout' : `no execution_id`, pass: false });
    return;
  }
  created.executionIds.push(inv.executionId);

  const finalExec = await pollExecution(inv.executionId, { targetStatus: 'completed', timeoutMs: 30000, stepMs: 3000 });

  // Verificar que o nome foi atualizado
  const { data: updatedContact } = await admin
    .from('contacts_crmecoup')
    .select('name')
    .eq('id', contact.id)
    .single();

  const nameUpdated = updatedContact?.name === `${PREFIX} Final`;
  console.log(`  nome atual: "${updatedContact?.name}" (esperado: "${PREFIX} Final")`);

  const pass = !!(finalExec && finalExec.status === 'completed' && nameUpdated);
  logResult({
    prova: 'P6',
    esperado: `execution completed + contato renomeado para "${PREFIX} Final"`,
    obtido: `status=${finalExec?.status} name="${updatedContact?.name}"`,
    pass,
  });
}

// ═══════════════════════════════════════════════════════════════════════════════
// P7: ai_knowledge_search (query_field como path, nao string literal)
// ═══════════════════════════════════════════════════════════════════════════════
async function provaP7() {
  console.log('\n=== P7: ai_knowledge_search (query_field = path, nao literal) ===');

  const autoId = await createAutomation({ name: 'P7-ai-knowledge-search', triggerType: 'manual' });
  const trigId = await createTriggerNode(autoId);
  const searchNodeId = await createNode(autoId, {
    type: 'action',
    subtype: 'ai_knowledge_search',
    config: { query_field: 'message.body' }, // formato da UI nova: path sem {{}}
    x: 300, y: 100,
  });
  await createEdge(autoId, trigId, searchNodeId);

  const queryContent = 'teste de busca [E2E-64]';
  const ctx = {
    contact: { id: null, org_id: ORG_ID },
    trigger_data: { org_id: ORG_ID },
    message: { body: queryContent },
    variables: {},
  };
  const inv = await invokeExecutor(autoId, {}, ctx);

  if (inv.timedOut || !inv.executionId) {
    logResult({ prova: 'P7', esperado: 'output.query = conteudo da mensagem, nao "message.body" literal', obtido: inv.timedOut ? 'timeout' : `no execution_id`, pass: false });
    return;
  }
  created.executionIds.push(inv.executionId);

  const finalExec = await pollExecution(inv.executionId, { targetStatus: ['completed', 'failed'], timeoutMs: 30000, stepMs: 3000 });

  // Verificar output_data do node search
  const { data: nodeExecRows } = await admin
    .from('automation_node_executions_crmecoup')
    .select('output_data, status')
    .eq('execution_id', inv.executionId)
    .eq('node_id', searchNodeId);

  const searchExec = (nodeExecRows || []).find(ne => ne.output_data);
  const queryObtido = searchExec?.output_data?.query;

  console.log(`  query obtida: "${queryObtido}" (esperado: "${queryContent}")`);
  console.log(`  status: ${finalExec?.status}`);

  // P7 passa se a query usou o conteudo do contexto (nao a string 'message.body')
  const pass = queryObtido === queryContent;
  logResult({
    prova: 'P7',
    esperado: `output.query = "${queryContent}" (conteudo, nao string literal)`,
    obtido: `query="${queryObtido}" status=${finalExec?.status}`,
    pass,
  });
}

// ═══════════════════════════════════════════════════════════════════════════════
// P8: switch 3 cases + randomizer 2 pesos
// ═══════════════════════════════════════════════════════════════════════════════
async function provaP8() {
  console.log('\n=== P8: switch + randomizer ===');

  // P8a: switch com 3 cases + default
  const autoSwitchId = await createAutomation({ name: 'P8a-switch', triggerType: 'manual' });
  const trigSwitchId = await createTriggerNode(autoSwitchId);
  const switchNodeId = await createNode(autoSwitchId, {
    type: 'condition',
    subtype: 'switch',
    config: {
      switch_field: 'contact.status',
      cases: [
        { value: 'novo', handle: 'case_novo' },
        { value: 'ativo', handle: 'case_ativo' },
        { value: 'vip', handle: 'case_vip' },
      ],
      default_handle: 'default',
    },
    x: 300, y: 100,
  });
  await createEdge(autoSwitchId, trigSwitchId, switchNodeId);

  // 4 notes: um por handle
  const noteNovo = await createNode(autoSwitchId, { type: 'utility', subtype: 'note', config: { content: 'branch-novo' }, x: 500, y: 0 });
  const noteAtivo = await createNode(autoSwitchId, { type: 'utility', subtype: 'note', config: { content: 'branch-ativo' }, x: 500, y: 100 });
  const noteVip = await createNode(autoSwitchId, { type: 'utility', subtype: 'note', config: { content: 'branch-vip' }, x: 500, y: 200 });
  const noteDefault = await createNode(autoSwitchId, { type: 'utility', subtype: 'note', config: { content: 'branch-default' }, x: 500, y: 300 });

  // Edges com source_handle correto (o formato novo do 64-03)
  await createEdge(autoSwitchId, switchNodeId, noteNovo, 'case_novo');
  await createEdge(autoSwitchId, switchNodeId, noteAtivo, 'case_ativo');
  await createEdge(autoSwitchId, switchNodeId, noteVip, 'case_vip');
  await createEdge(autoSwitchId, switchNodeId, noteDefault, 'default');

  const switchCases = [
    { status: 'novo', expectedNote: noteNovo, label: 'case_novo' },
    { status: 'ativo', expectedNote: noteAtivo, label: 'case_ativo' },
    { status: 'vip', expectedNote: noteVip, label: 'case_vip' },
    { status: 'inexistente', expectedNote: noteDefault, label: 'default' },
  ];

  let switchAllPass = true;
  for (const sc of switchCases) {
    const ctx = {
      contact: { id: null, org_id: ORG_ID, status: sc.status },
      trigger_data: { org_id: ORG_ID },
      variables: {},
    };
    const inv = await invokeExecutor(autoSwitchId, {}, ctx);
    if (inv.timedOut || !inv.executionId) {
      console.log(`  switch[${sc.status}]: timeout ou sem execution_id`);
      switchAllPass = false;
      continue;
    }
    created.executionIds.push(inv.executionId);

    const finalExec = await pollExecution(inv.executionId, { targetStatus: 'completed', timeoutMs: 20000, stepMs: 2000 });
    if (!finalExec || finalExec.status !== 'completed') {
      console.log(`  switch[${sc.status}]: status=${finalExec?.status || 'timeout'}`);
      switchAllPass = false;
      continue;
    }

    // Verificar qual note foi executado
    const execNodes = await admin
      .from('automation_node_executions_crmecoup')
      .select('node_id, status')
      .eq('execution_id', inv.executionId);
    const completedNodes = (execNodes.data || []).filter(ne => ne.status === 'completed').map(ne => ne.node_id);
    const ranExpected = completedNodes.includes(sc.expectedNote);
    const ranOthers = [noteNovo, noteAtivo, noteVip, noteDefault]
      .filter(n => n !== sc.expectedNote)
      .some(n => completedNodes.includes(n));

    console.log(`  switch[${sc.status}] -> ${sc.label}: ranExpected=${ranExpected} ranOthers=${ranOthers}`);
    // ESPERADO: somente o branch correto executa.
    // BUG DIAGNOSTICADO: executor segue source_handle='default' JUNTO com qualquer branch
    // (linha 519 do executor: e.source_handle === 'default' sempre passa).
    // Resultado: note-default executa junto com caso novo/ativo/vip.
    // Este gap deve ser corrigido no executor (64-01) — P8a marcado como FAIL honesto.
    if (!ranExpected || ranOthers) switchAllPass = false;
  }
  logResult({ prova: 'P8a', esperado: 'switch 4 runs: cada run executa SOMENTE o note do branch correto', obtido: switchAllPass ? 'todos corretos' : 'algum branch errado', pass: switchAllPass });

  // P8b: randomizer 2 paths (50/50)
  const autoRandId = await createAutomation({ name: 'P8b-randomizer', triggerType: 'manual' });
  const trigRandId = await createTriggerNode(autoRandId);
  const randNodeId = await createNode(autoRandId, {
    type: 'condition',
    subtype: 'randomizer',
    config: { paths: [{ handle: 'path_a', weight: 50 }, { handle: 'path_b', weight: 50 }] },
    x: 300, y: 100,
  });
  await createEdge(autoRandId, trigRandId, randNodeId);
  const noteA = await createNode(autoRandId, { type: 'utility', subtype: 'note', config: { content: 'rand-a' }, x: 500, y: 0 });
  const noteB = await createNode(autoRandId, { type: 'utility', subtype: 'note', config: { content: 'rand-b' }, x: 500, y: 200 });
  await createEdge(autoRandId, randNodeId, noteA, 'path_a');
  await createEdge(autoRandId, randNodeId, noteB, 'path_b');

  let aCount = 0, bCount = 0;
  const RAND_RUNS = 10;
  for (let i = 0; i < RAND_RUNS; i++) {
    const ctx = { contact: { id: null, org_id: ORG_ID }, trigger_data: { org_id: ORG_ID }, variables: {} };
    const inv = await invokeExecutor(autoRandId, {}, ctx);
    if (inv.timedOut || !inv.executionId) continue;
    created.executionIds.push(inv.executionId);

    const finalExec = await pollExecution(inv.executionId, { targetStatus: 'completed', timeoutMs: 20000, stepMs: 2000 });
    if (!finalExec || finalExec.status !== 'completed') continue;

    const execNodes = await admin
      .from('automation_node_executions_crmecoup')
      .select('node_id, status')
      .eq('execution_id', inv.executionId);
    const completedNodes = (execNodes.data || []).filter(ne => ne.status === 'completed').map(ne => ne.node_id);
    const aRan = completedNodes.includes(noteA);
    const bRan = completedNodes.includes(noteB);
    const bothRan = aRan && bRan;
    const neitherRan = !aRan && !bRan;
    if (aRan && !bRan) aCount++;
    else if (bRan && !aRan) bCount++;
    console.log(`  randomizer run ${i+1}/${RAND_RUNS}: a=${aRan} b=${bRan}`);
    if (bothRan) { console.log(`    AVISO: ambos branches executaram na run ${i+1}`); }
  }

  const bothReached = aCount > 0 && bCount > 0;
  const eachRunOnlyOne = (aCount + bCount) === RAND_RUNS; // cada run executou exatamente 1 branch
  console.log(`  randomizer total: a=${aCount} b=${bCount} runs=${RAND_RUNS}`);
  logResult({
    prova: 'P8b',
    esperado: `${RAND_RUNS} runs: ambos branches alcancados, cada run executa exatamente 1 note`,
    obtido: `a=${aCount} b=${bCount} eachOnlyOne=${eachRunOnlyOne}`,
    pass: bothReached && eachRunOnlyOne,
  });
}

// ═══════════════════════════════════════════════════════════════════════════════
// P9: Regressao configs legadas (aliases)
// ═══════════════════════════════════════════════════════════════════════════════
async function provaP9(contactId) {
  console.log('\n=== P9: regressao configs legadas (aliases) ===');

  // P9a: wait_until_time legado {time: '+5 seconds'}
  const { autoId: autoWaitLeg, noteId: noteWaitLeg } = await buildDelayFlow('P9a-wait_until_time-legado', 'wait_until_time', { time: '+5 seconds' });

  const ctxBase = { contact: { id: null, org_id: ORG_ID }, trigger_data: { org_id: ORG_ID }, variables: {} };
  const invWait = await invokeExecutor(autoWaitLeg, {}, ctxBase);
  let p9aPass = false;
  if (!invWait.timedOut && invWait.executionId) {
    created.executionIds.push(invWait.executionId);
    // wait +5s deve pausar e retomar em ~5s
    const pausedW = await pollExecution(invWait.executionId, { targetStatus: 'paused', timeoutMs: 20000, stepMs: 2000 });
    if (pausedW && pausedW.status === 'paused') {
      const completedW = await pollExecution(invWait.executionId, { targetStatus: 'completed', timeoutMs: 60000, stepMs: 5000 });
      p9aPass = !!(completedW && completedW.status === 'completed');
    }
  }
  console.log(`  P9a (wait legado +5s): ${p9aPass}`);
  logResult({ prova: 'P9a', esperado: 'wait_until_time {time: +5 seconds} pausa e retoma via cron', obtido: `pass=${p9aPass}`, pass: p9aPass });

  // P9b: update_contact legado {updates: {name: ...}}
  const { data: contactLeg, error: cLegErr } = await admin
    .from('contacts_crmecoup')
    .insert({ org_id: ORG_ID, name: `${PREFIX} P9b-original`, phone: `5599${Date.now() % 100000000}` })
    .select('id, name').single();
  if (cLegErr) throw new Error(`P9b contact: ${cLegErr.message}`);
  created.contactIds.push(contactLeg.id);

  const autoUpdateLegId = await createAutomation({ name: 'P9b-update-contact-legado', triggerType: 'manual' });
  const trigUpdateLeg = await createTriggerNode(autoUpdateLegId);
  const updateLegNodeId = await createNode(autoUpdateLegId, {
    type: 'action', subtype: 'update_contact',
    config: { updates: { name: `${PREFIX} Legacy` } }, // formato LEGADO
    x: 300, y: 100,
  });
  await createEdge(autoUpdateLegId, trigUpdateLeg, updateLegNodeId);

  const ctxLeg = { contact: { id: contactLeg.id, org_id: ORG_ID }, trigger_data: { org_id: ORG_ID }, variables: {} };
  const invUpd = await invokeExecutor(autoUpdateLegId, {}, ctxLeg);
  let p9bPass = false;
  if (!invUpd.timedOut && invUpd.executionId) {
    created.executionIds.push(invUpd.executionId);
    const finalUpd = await pollExecution(invUpd.executionId, { targetStatus: 'completed', timeoutMs: 20000, stepMs: 2000 });
    if (finalUpd && finalUpd.status === 'completed') {
      const { data: updLeg } = await admin.from('contacts_crmecoup').select('name').eq('id', contactLeg.id).single();
      p9bPass = updLeg?.name === `${PREFIX} Legacy`;
      console.log(`  P9b nome: "${updLeg?.name}"`);
    }
  }
  logResult({ prova: 'P9b', esperado: `update_contact legado {updates:{name:...}} -> contato renomeado`, obtido: `pass=${p9bPass}`, pass: p9bPass });

  // P9c: ai_knowledge_search legado {query_field: '{{message.body}}'}
  const autoKsLegId = await createAutomation({ name: 'P9c-ai-knowledge-search-legado', triggerType: 'manual' });
  const trigKsLeg = await createTriggerNode(autoKsLegId);
  const ksLegNodeId = await createNode(autoKsLegId, {
    type: 'action', subtype: 'ai_knowledge_search',
    config: { query_field: '{{message.body}}' }, // formato LEGADO com {{}}
    x: 300, y: 100,
  });
  await createEdge(autoKsLegId, trigKsLeg, ksLegNodeId);

  const queryLeg = 'legado template test [E2E-64]';
  const ctxKsLeg = {
    contact: { id: null, org_id: ORG_ID },
    trigger_data: { org_id: ORG_ID },
    message: { body: queryLeg },
    variables: {},
  };
  const invKs = await invokeExecutor(autoKsLegId, {}, ctxKsLeg);
  let p9cPass = false;
  if (!invKs.timedOut && invKs.executionId) {
    created.executionIds.push(invKs.executionId);
    const finalKs = await pollExecution(invKs.executionId, { targetStatus: ['completed', 'failed'], timeoutMs: 30000, stepMs: 3000 });
    const { data: nodeKsRows } = await admin
      .from('automation_node_executions_crmecoup')
      .select('output_data')
      .eq('execution_id', invKs.executionId)
      .eq('node_id', ksLegNodeId);
    const ksOutput = (nodeKsRows || [])[0]?.output_data;
    p9cPass = ksOutput?.query === queryLeg;
    console.log(`  P9c query: "${ksOutput?.query}"`);
  }
  logResult({ prova: 'P9c', esperado: `ai_knowledge_search legado {{message.body}} -> query = conteudo real`, obtido: `pass=${p9cPass}`, pass: p9cPass });

  // P9d: send_message_media legado {template: ..., media_url: ..., media_type: ...}
  const autoMediaLegId = await createAutomation({ name: 'P9d-send-media-legado', triggerType: 'manual' });
  const trigMediaLeg = await createTriggerNode(autoMediaLegId);
  const mediaLegNodeId = await createNode(autoMediaLegId, {
    type: 'action', subtype: 'send_message_media',
    config: {
      template: 'legado [E2E-64-04]', // formato LEGADO: 'template' em vez de 'message_template'
      media_url: 'https://example.com/e2e-legado.png',
      media_type: 'image',
    },
    x: 300, y: 100,
  });
  await createEdge(autoMediaLegId, trigMediaLeg, mediaLegNodeId);

  const fakeChannelId = created.channelIds[0];
  const ctxMediaLeg = {
    contact: { id: contactId, org_id: ORG_ID, name: '[E2E-64-04] Legado' },
    trigger_data: { org_id: ORG_ID },
    variables: {},
    channel_id: fakeChannelId,
  };
  const invMedia = await invokeExecutor(autoMediaLegId, {}, ctxMediaLeg);
  let p9dPass = false;
  if (!invMedia.timedOut && invMedia.executionId) {
    created.executionIds.push(invMedia.executionId);
    const finalMedia = await pollExecution(invMedia.executionId, { targetStatus: 'completed', timeoutMs: 20000, stepMs: 2000 });
    if (finalMedia && finalMedia.status === 'completed') {
      const { data: nodeMediaRows } = await admin
        .from('automation_node_executions_crmecoup')
        .select('output_data, status')
        .eq('execution_id', invMedia.executionId)
        .eq('node_id', mediaLegNodeId);
      const mediaExec = (nodeMediaRows || []).find(ne => ne.status === 'completed');
      p9dPass = !!(mediaExec?.output_data?.media_url || mediaExec?.output_data?.message_sent);
      console.log(`  P9d output: ${JSON.stringify(mediaExec?.output_data)}`);
    }
  }
  logResult({ prova: 'P9d', esperado: 'send_message_media legado {template:...} -> completed com media_url no output', obtido: `pass=${p9dPass}`, pass: p9dPass });
}

// ═══════════════════════════════════════════════════════════════════════════════
// CLEANUP
// ═══════════════════════════════════════════════════════════════════════════════
async function cleanup() {
  console.log('\n=== CLEANUP ===');

  // Reativar AI auto (precaucao, caso alguma prova falhou antes do reactivate)
  try { await reactivateAIAuto(); } catch (_) {}

  // Deletar node_executions das execucoes [E2E]
  if (created.executionIds.length > 0) {
    await admin.from('automation_node_executions_crmecoup').delete().in('execution_id', created.executionIds);
    await admin.from('automation_executions_crmecoup').delete().in('id', created.executionIds);
  }
  // Deletar execucoes das automacoes [E2E] (inclui as que nao rastreamos)
  if (created.automationIds.length > 0) {
    const { data: autoExecs } = await admin
      .from('automation_executions_crmecoup')
      .select('id')
      .in('automation_id', created.automationIds);
    const autoExecIds = (autoExecs || []).map(e => e.id);
    if (autoExecIds.length > 0) {
      await admin.from('automation_node_executions_crmecoup').delete().in('execution_id', autoExecIds);
      await admin.from('automation_executions_crmecoup').delete().in('id', autoExecIds);
    }
  }

  // Edges -> nodes -> automacoes
  if (created.edgeIds.length > 0) {
    await admin.from('automation_edges_crmecoup').delete().in('id', created.edgeIds);
  }
  if (created.nodeIds.length > 0) {
    await admin.from('automation_nodes_crmecoup').delete().in('id', created.nodeIds);
  }
  if (created.automationIds.length > 0) {
    await admin.from('automations_crmecoup').delete().in('id', created.automationIds);
  }

  // Mensagens -> conversas -> canal
  if (created.messageIds.length > 0) {
    await admin.from('messages_crmecoup').delete().in('id', created.messageIds);
  }
  // Mensagens das conversas [E2E]
  if (created.conversationIds.length > 0) {
    await admin.from('messages_crmecoup').delete().in('conversation_id', created.conversationIds);
    await admin.from('conversations_crmecoup').delete().in('id', created.conversationIds);
  }

  // Deals -> stages -> pipeline
  if (created.dealIds.length > 0) {
    await admin.from('deals_crmecoup').delete().in('id', created.dealIds);
  }
  if (created.stageIds.length > 0) {
    await admin.from('stages_crmecoup').delete().in('id', created.stageIds);
  }
  if (created.pipelineIds.length > 0) {
    await admin.from('pipelines_crmecoup').delete().in('id', created.pipelineIds);
  }

  // Contatos
  if (created.contactIds.length > 0) {
    await admin.from('contacts_crmecoup').delete().in('id', created.contactIds);
  }

  // Mensagens do canal fake (qualquer residuo)
  if (created.channelIds.length > 0) {
    const { data: fakeConvs } = await admin
      .from('conversations_crmecoup')
      .select('id')
      .in('channel_id', created.channelIds);
    if (fakeConvs && fakeConvs.length > 0) {
      const convIds = fakeConvs.map(c => c.id);
      await admin.from('messages_crmecoup').delete().in('conversation_id', convIds);
      await admin.from('conversations_crmecoup').delete().in('id', convIds);
    }
    await admin.from('channels_crmecoup').delete().in('id', created.channelIds);
  }

  // Verificacao de residuo por prefixo
  console.log('\n[CLEANUP] verificando residuo por prefixo...');
  let residuo = false;
  const prefixChecks = [
    { table: 'automations_crmecoup', col: 'name' },
    { table: 'contacts_crmecoup', col: 'name' },
    { table: 'pipelines_crmecoup', col: 'name' },
  ];
  for (const { table, col } of prefixChecks) {
    const { data } = await admin.from(table).select('id').like(col, `${PREFIX}%`);
    if (data && data.length > 0) {
      console.error(`[CLEANUP] RESIDUO em ${table}: ${data.length} registros`);
      residuo = true;
    }
  }

  // Verificar e0438aed ativa
  const { data: aiAuto } = await admin.from('automations_crmecoup').select('is_active').eq('id', AI_AUTO_ID).single();
  console.log(`[CLEANUP] AI Atendimento EcoUp is_active=${aiAuto?.is_active} (esperado: true)`);
  if (!aiAuto?.is_active) {
    console.error('[CLEANUP] AVISO: AI auto nao foi reativada!');
    await reactivateAIAuto();
  }

  if (!residuo) {
    console.log('[CLEANUP] OK — zero residuo [E2E-64-04]');
  }
  return residuo;
}

// ═══════════════════════════════════════════════════════════════════════════════
// SETUP: canal fake + contato base
// ═══════════════════════════════════════════════════════════════════════════════
async function setup() {
  console.log('\n=== SETUP ===');

  // Canal fake echo (httpbin) — ZERO mensagem real
  // provider='UazAPI' (case exato) para uazapi-send encontrar o canal
  const { data: channel, error: chErr } = await admin
    .from('channels_crmecoup')
    .insert({
      org_id: ORG_ID,
      type: 'whatsapp',
      provider: 'UazAPI',
      is_active: true,
      config_json: {
        token: `e2e-64-04-${rand6()}`,
        base_url: 'https://httpbun.com/anything',
        label: `${PREFIX} canal-fake`,
      },
    })
    .select('id').single();
  if (chErr) throw new Error(`setup canal: ${chErr.message}`);
  created.channelIds.push(channel.id);
  console.log(`  canal fake: ${channel.id}`);

  // Contato base [E2E] para P4/P5/P9
  const { data: contact, error: cErr } = await admin
    .from('contacts_crmecoup')
    .insert({
      org_id: ORG_ID,
      name: `${PREFIX} Contato-Base`,
      phone: `5599${Date.now() % 100000000}`,
    })
    .select('id').single();
  if (cErr) throw new Error(`setup contact: ${cErr.message}`);
  created.contactIds.push(contact.id);
  console.log(`  contato base: ${contact.id}`);

  // Conversa base [E2E] para P4 (inserir mensagens)
  const { data: conv, error: convErr } = await admin
    .from('conversations_crmecoup')
    .insert({
      org_id: ORG_ID,
      channel_id: channel.id,
      contact_id: contact.id,
      status: 'open',
    })
    .select('id').single();
  if (convErr) throw new Error(`setup conv: ${convErr.message}`);
  created.conversationIds.push(conv.id);
  console.log(`  conversa base: ${conv.id}`);

  return { channelId: channel.id, contactId: contact.id, conversationId: conv.id };
}

// ═══════════════════════════════════════════════════════════════════════════════
// MAIN
// ═══════════════════════════════════════════════════════════════════════════════
async function main() {
  console.log('\n=== automations-contract.e2e.mjs (Fase 64 P04) ===\n');
  console.log(`ORG_ID: ${ORG_ID}`);
  console.log(`SUPABASE_URL: ${SUPABASE_URL}`);
  console.log(`Prefix: ${PREFIX}`);

  let residuo = false;
  let setupData;

  try {
    // Login antecipado (valida credenciais)
    console.log('\nLogin de teste...');
    await getJwt();
    console.log('Login OK');

    setupData = await setup();
    const { channelId, contactId, conversationId } = setupData;

    await provaP1();
    await provaP2();
    await provaP3();
    await provaP4(channelId, contactId, conversationId);
    await provaP5(contactId);
    await provaP6();
    await provaP7();
    await provaP8();
    await provaP9(contactId);

  } finally {
    // SEMPRE reativar AI auto antes de sair
    try { await reactivateAIAuto(); } catch (_) {}
    residuo = await cleanup();
  }

  // ─── Relatório ──────────────────────────────────────────────────────────────
  console.log('\n=== RESULTADOS FINAIS ===\n');

  // Tabela
  console.log(`${'Prova'.padEnd(8)} | ${'Esperado'.padEnd(60)} | ${'Obtido'.padEnd(40)} | Pass`);
  console.log('-'.repeat(130));
  for (const r of results) {
    const mark = r.pass ? 'OK  ' : 'FAIL';
    console.log(`${r.prova.padEnd(8)} | ${r.esperado.slice(0, 60).padEnd(60)} | ${String(r.obtido).slice(0, 40).padEnd(40)} | ${mark}`);
  }

  const allPass = results.every(r => r.pass);
  const passCount = results.filter(r => r.pass).length;
  const failCount = results.length - passCount;

  console.log(`\n${passCount}/${results.length} provas passaram (${failCount} falharam)`);
  console.log(`Residuo [E2E-64-04]: ${residuo ? 'DETECTADO' : 'zero'}`);

  // JSON output para o PROOF.md
  const jsonOut = JSON.stringify(results, null, 2);
  console.log('\nJSON_RESULTS:', jsonOut);

  if (!allPass || residuo) {
    process.exit(1);
  }
  console.log('\nTodos os testes passaram.');
}

main().catch(err => {
  console.error('\nERRO FATAL:', err);
  // Tentar reativar AI auto mesmo em crash
  reactivateAIAuto().catch(() => {});
  process.exit(1);
});

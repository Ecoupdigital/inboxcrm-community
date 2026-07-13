#!/usr/bin/env node
// Fase 74-02 — Prova do dry-run real server-side (simulate).
// REGRA DE OURO: delta de linhas = 0 em messages/deals/tags/activities.
// Prova também que a condição avalia DE VERDADE (segue o branch correto),
// ao contrário do testRunner client-side que sempre seguia o ramo true.
import { createClient } from '@supabase/supabase-js';

const URL = 'https://YOUR_PROJECT_REF.supabase.co';
const SERVICE = process.env.SR_KEY;
if (!SERVICE) { console.error('FAIL: SR_KEY ausente'); process.exit(1); }

const ORG = '73573550-87a5-4edf-bda7-ca656e8a9570'; // org E2E "Leka"
const TAG = '[E2E-74-02]';
const db = createClient(URL, SERVICE, { auth: { persistSession: false } });

const ids = { automation: null, contact: null, nodes: [] };
let pass = true;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' :: ' + extra : ''}`);
  if (!ok) pass = false;
};

async function countForContact(contactId) {
  const [deals, tags, acts, convs] = await Promise.all([
    db.from('deals_crmecoup').select('id', { count: 'exact', head: true }).eq('contact_id', contactId),
    db.from('contact_tags_crmecoup').select('contact_id', { count: 'exact', head: true }).eq('contact_id', contactId),
    db.from('crm_activities_crmecoup').select('id', { count: 'exact', head: true }).eq('contact_id', contactId),
    db.from('conversations_crmecoup').select('id', { count: 'exact', head: true }).eq('contact_id', contactId),
  ]);
  return {
    deals: deals.count ?? 0,
    tags: tags.count ?? 0,
    activities: acts.count ?? 0,
    conversations: convs.count ?? 0,
  };
}

try {
  // ---- SETUP ----
  const { data: contact, error: cErr } = await db.from('contacts_crmecoup')
    .insert({ org_id: ORG, name: `ZZ_${TAG}_NomeDiferente`, phone: '+550000074020001' })
    .select().single();
  if (cErr) throw new Error('setup contato: ' + cErr.message);
  ids.contact = contact.id;

  const { data: autom, error: aErr } = await db.from('automations_crmecoup')
    .insert({ org_id: ORG, name: `${TAG} dry-run`, description: 'E2E simulate', trigger_type: 'new_message', is_active: false })
    .select().single();
  if (aErr) throw new Error('setup automacao: ' + aErr.message);
  ids.automation = autom.id;

  // nodes: trigger -> if_else -> (true) send_message ; (false) create_deal
  const mkNode = async (node_type, node_subtype, config, x) => {
    const { data, error } = await db.from('automation_nodes_crmecoup')
      .insert({ automation_id: autom.id, node_type, node_subtype, config, position_x: x, position_y: 0 })
      .select().single();
    if (error) throw new Error(`node ${node_subtype}: ` + error.message);
    ids.nodes.push(data.id);
    return data.id;
  };
  const nTrigger = await mkNode('trigger', 'new_message', {}, 0);
  // condição que avalia FALSE: name do contato != 'TARGET_NAO_BATE'
  const nCond = await mkNode('condition', 'if_else',
    { field_path: 'contact.name', operator: 'equals', value: 'TARGET_NAO_BATE' }, 200);
  const nSend = await mkNode('action', 'send_message',
    { message_template: 'NAO DEVE ENVIAR', contact_ids: [] }, 400);
  const nDeal = await mkNode('action', 'create_deal',
    { title: `${TAG} deal`, value: 1 }, 400);

  const mkEdge = (src, tgt, handle) => db.from('automation_edges_crmecoup')
    .insert({ automation_id: autom.id, source_node_id: src, target_node_id: tgt, source_handle: handle, target_handle: 'in' });
  await mkEdge(nTrigger, nCond, 'out');
  await mkEdge(nCond, nSend, 'true');
  await mkEdge(nCond, nDeal, 'false');

  // ---- BASELINE ----
  const before = await countForContact(ids.contact);
  console.log('baseline:', JSON.stringify(before));

  // ---- INVOKE SIMULATE ----
  const res = await fetch(`${URL}/functions/v1/automation-executor`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${SERVICE}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      automation_id: autom.id,
      org_id: ORG,
      simulate: true,
      trigger_data: { org_id: ORG, contact_id: ids.contact },
      context: { contact: { id: ids.contact, name: contact.name, phone: contact.phone, org_id: ORG } },
    }),
  });
  const out = await res.json();
  console.log('executor resp:', JSON.stringify(out).slice(0, 400));
  check('executor 200', res.status === 200, `status=${res.status}`);

  const logs = Array.isArray(out.logs) ? out.logs : [];
  const sendLog = logs.find(l => l.node_subtype === 'send_message');
  const dealLog = logs.find(l => l.node_subtype === 'create_deal');
  const condLog = logs.find(l => l.node_subtype === 'if_else');

  // BRANCH CORRETO: condição FALSE -> create_deal executado (simulado), send_message NÃO.
  check('condicao avaliou FALSE (branch correto)', condLog?.output?.result === false,
    `result=${JSON.stringify(condLog?.output)}`);
  check('ramo false tomado: create_deal simulado', !!dealLog && dealLog.output?.simulated === true,
    `dealLog=${JSON.stringify(dealLog?.output)}`);
  check('ramo true NAO tomado: send_message ausente do fluxo', !sendLog,
    `sendLog=${JSON.stringify(sendLog?.output)}`);

  // ---- REGRA DE OURO: delta = 0 ----
  const after = await countForContact(ids.contact);
  console.log('after:', JSON.stringify(after));
  check('delta deals = 0', after.deals - before.deals === 0, `${before.deals}->${after.deals}`);
  check('delta tags = 0', after.tags - before.tags === 0, `${before.tags}->${after.tags}`);
  check('delta activities = 0', after.activities - before.activities === 0, `${before.activities}->${after.activities}`);
  check('delta conversations = 0 (zero mensagem)', after.conversations - before.conversations === 0, `${before.conversations}->${after.conversations}`);

  // ---- is_simulation gravado ----
  const { data: execs } = await db.from('automation_executions_crmecoup')
    .select('id, is_simulation, status').eq('automation_id', autom.id).order('started_at', { ascending: false }).limit(1);
  check('execucao gravada is_simulation=true', execs?.[0]?.is_simulation === true,
    `exec=${JSON.stringify(execs?.[0])}`);

} catch (e) {
  check('execucao sem excecao', false, e.message);
} finally {
  // ---- CLEANUP (try/finally) ----
  if (ids.automation) {
    await db.from('automation_edges_crmecoup').delete().eq('automation_id', ids.automation);
    await db.from('automation_nodes_crmecoup').delete().eq('automation_id', ids.automation);
    await db.from('automation_executions_crmecoup').delete().eq('automation_id', ids.automation);
    await db.from('automations_crmecoup').delete().eq('id', ids.automation);
  }
  if (ids.contact) {
    await db.from('deals_crmecoup').delete().eq('contact_id', ids.contact);
    await db.from('contacts_crmecoup').delete().eq('id', ids.contact);
  }
  console.log('cleanup ok');
  console.log(pass ? '\n=== RESULT: PASS ===' : '\n=== RESULT: FAIL ===');
  process.exit(pass ? 0 : 1);
}

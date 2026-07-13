#!/usr/bin/env node
// Fase 74-06 — Prova: create_activity calcula due_at no TIMEZONE DA ORG (não UTC fixo).
// Backward-compat: delta relativo "+2 hours" inalterado.
import { createClient } from '@supabase/supabase-js';

const URL = 'https://YOUR_PROJECT_REF.supabase.co';
const SERVICE = process.env.SR_KEY;
if (!SERVICE) { console.error('FAIL: SR_KEY ausente'); process.exit(1); }
const ORG = '73573550-87a5-4edf-bda7-ca656e8a9570'; // Leka
const TAG = '[E2E-74-06]';
const db = createClient(URL, SERVICE, { auth: { persistSession: false } });

let pass = true;
const check = (n, ok, e = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${e ? ' :: ' + e : ''}`); if (!ok) pass = false; };
const invoke = (body) => fetch(`${URL}/functions/v1/automation-executor`, {
  method: 'POST', headers: { Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
}).then((r) => r.json());

const ids = { automation: null, contact: null };
let origTz;

async function buildAutomation(dueTemplate) {
  const { data: a } = await db.from('automations_crmecoup')
    .insert({ org_id: ORG, name: `${TAG} ${dueTemplate}`, trigger_type: 'manual', is_active: true }).select().single();
  const mk = async (nt, ns, cfg, x) => (await db.from('automation_nodes_crmecoup')
    .insert({ automation_id: a.id, node_type: nt, node_subtype: ns, config: cfg, position_x: x, position_y: 0 }).select().single()).data.id;
  const nT = await mk('trigger', 'manual', {}, 0);
  const nA = await mk('action', 'create_activity', { activity_type: 'task', title: `${TAG} atividade`, due_at_template: dueTemplate }, 200);
  await db.from('automation_edges_crmecoup').insert({ automation_id: a.id, source_node_id: nT, target_node_id: nA, source_handle: 'out', target_handle: 'in' });
  return a.id;
}

try {
  // guardar e setar timezone da org para America/New_York (EDT em junho = UTC-4)
  const { data: org } = await db.from('organizations_crmecoup').select('timezone').eq('id', ORG).single();
  origTz = org?.timezone ?? null;
  await db.from('organizations_crmecoup').update({ timezone: 'America/New_York' }).eq('id', ORG);

  const { data: contact } = await db.from('contacts_crmecoup')
    .insert({ org_id: ORG, name: `ZZ_${TAG}`, phone: '+550000074060001' }).select().single();
  ids.contact = contact.id;

  // 1) due_at "09:00" (HH:MM local) → deve resolver para 09:00 New_York em UTC = 13:00 UTC
  ids.automation = await buildAutomation('09:00');
  const ctx = { contact: { id: contact.id, name: contact.name, org_id: ORG } };
  const out1 = await invoke({ automation_id: ids.automation, org_id: ORG, trigger_data: { org_id: ORG, contact_id: contact.id }, context: ctx });
  const actLog = (out1.logs || []).find((l) => l.node_subtype === 'create_activity');
  const dueAt = actLog?.output?.due_at;
  check('create_activity executou e gravou due_at', !!dueAt, JSON.stringify(actLog?.output));
  if (dueAt) {
    const utcHour = new Date(dueAt).getUTCHours();
    // 09:00 EDT = 13:00 UTC (junho/DST). Aceita 13 ou 14 (caso EST/DST edge).
    check('due_at 09:00 no fuso da org → UTC 13/14 (NÃO 09)', utcHour === 13 || utcHour === 14, `dueAt=${dueAt} utcHour=${utcHour}`);
    check('due_at NÃO foi tratado como 09:00 UTC (bug antigo)', utcHour !== 9, `utcHour=${utcHour}`);
  }

  // 2) Backward-compat: "+2 hours" (delta) → ~now+2h independente de tz
  const autom2 = await buildAutomation('+2 hours');
  const out2 = await invoke({ automation_id: autom2, org_id: ORG, trigger_data: { org_id: ORG, contact_id: contact.id }, context: ctx });
  const actLog2 = (out2.logs || []).find((l) => l.node_subtype === 'create_activity');
  const due2 = actLog2?.output?.due_at;
  if (due2) {
    const deltaH = (new Date(due2).getTime() - Date.now()) / 3600000;
    check('delta "+2 hours" ≈ now+2h (1.8-2.2h)', deltaH > 1.8 && deltaH < 2.2, `deltaH=${deltaH.toFixed(2)}`);
  } else {
    check('delta gerou due_at', false, JSON.stringify(actLog2?.output));
  }
  // limpar automação 2
  await db.from('automation_edges_crmecoup').delete().eq('automation_id', autom2);
  await db.from('automation_nodes_crmecoup').delete().eq('automation_id', autom2);
  await db.from('automation_executions_crmecoup').delete().eq('automation_id', autom2);
  await db.from('automations_crmecoup').delete().eq('id', autom2);
} catch (e) {
  check('sem exceção', false, e.message);
} finally {
  // restaurar timezone original
  if (origTz !== undefined) await db.from('organizations_crmecoup').update({ timezone: origTz }).eq('id', ORG);
  // limpar atividades [E2E] criadas
  await db.from('crm_activities_crmecoup').delete().eq('org_id', ORG).like('title', `%${TAG}%`);
  if (ids.automation) {
    await db.from('automation_edges_crmecoup').delete().eq('automation_id', ids.automation);
    await db.from('automation_nodes_crmecoup').delete().eq('automation_id', ids.automation);
    await db.from('automation_executions_crmecoup').delete().eq('automation_id', ids.automation);
    await db.from('automations_crmecoup').delete().eq('id', ids.automation);
  }
  if (ids.contact) await db.from('contacts_crmecoup').delete().eq('id', ids.contact);
  console.log('cleanup ok (timezone restaurado)');
  console.log(pass ? '\n=== RESULT: PASS ===' : '\n=== RESULT: FAIL ===');
  process.exit(pass ? 0 : 1);
}

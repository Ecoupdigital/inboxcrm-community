#!/usr/bin/env node
// Fase 74-07 — Prova: frequency cap (once_per_contact / cooldown) atrás de flag.
// REGRA DE OURO: automação SEM send_message (só create_activity/stop), zero mensagem real.
import { createClient } from '@supabase/supabase-js';

const URL = 'https://YOUR_PROJECT_REF.supabase.co';
const SERVICE = process.env.SR_KEY;
if (!SERVICE) { console.error('FAIL: SR_KEY ausente'); process.exit(1); }
const ORG = '73573550-87a5-4edf-bda7-ca656e8a9570'; // Leka
const TAG = '[E2E-74-07]';
const db = createClient(URL, SERVICE, { auth: { persistSession: false } });

let pass = true;
const check = (n, ok, e = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${e ? ' :: ' + e : ''}`); if (!ok) pass = false; };
const invoke = (body) => fetch(`${URL}/functions/v1/automation-executor`, {
  method: 'POST', headers: { Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
}).then((r) => r.json());

const ids = { automation: null, contact: null };
let origFlags;

async function execCount(autId) {
  const { count } = await db.from('automation_executions_crmecoup').select('id', { count: 'exact', head: true }).eq('automation_id', autId);
  return count ?? 0;
}

try {
  // guardar e setar flag
  const { data: org } = await db.from('organizations_crmecoup').select('feature_flags').eq('id', ORG).single();
  origFlags = org?.feature_flags ?? {};
  await db.from('organizations_crmecoup').update({ feature_flags: { ...origFlags, automation_frequency_cap: true } }).eq('id', ORG);

  const { data: contact } = await db.from('contacts_crmecoup')
    .insert({ org_id: ORG, name: `ZZ_${TAG}`, phone: '+550000074070001' }).select().single();
  ids.contact = contact.id;

  // automação once_per_contact=true, ativa, trigger manual -> stop (sem side-effect)
  const { data: a } = await db.from('automations_crmecoup')
    .insert({ org_id: ORG, name: `${TAG} once`, trigger_type: 'manual', is_active: true, once_per_contact: true }).select().single();
  ids.automation = a.id;
  const mk = async (nt, ns, x) => (await db.from('automation_nodes_crmecoup')
    .insert({ automation_id: a.id, node_type: nt, node_subtype: ns, config: {}, position_x: x, position_y: 0 }).select().single()).data.id;
  const nT = await mk('trigger', 'manual', 0);
  const nS = await mk('utility', 'stop', 200);
  await db.from('automation_edges_crmecoup').insert({ automation_id: a.id, source_node_id: nT, target_node_id: nS, source_handle: 'out', target_handle: 'in' });

  const body = { automation_id: a.id, org_id: ORG, trigger_data: { org_id: ORG, contact_id: contact.id }, context: { contact: { id: contact.id, org_id: ORG } } };

  // 1ª invocação: roda
  const r1 = await invoke(body);
  check('1ª invocação roda (não skipped)', !r1.skipped, JSON.stringify(r1).slice(0, 120));
  // 2ª invocação: bloqueada por once_per_contact
  const r2 = await invoke(body);
  check('2ª invocação skipped por frequency_cap', r2.skipped === true && r2.reason === 'frequency_cap', JSON.stringify(r2));

  const cnt = await execCount(a.id);
  check('apenas 1 execution criada (flag ON + once)', cnt === 1, `execCount=${cnt}`);
  const { data: runs } = await db.from('automation_contact_runs_crmecoup').select('run_count').eq('automation_id', a.id).eq('contact_id', contact.id);
  check('run gravado (run_count>=1)', runs?.[0]?.run_count >= 1, JSON.stringify(runs));

  // 2) Backward-compat: flag OFF -> sem dedup
  await db.from('organizations_crmecoup').update({ feature_flags: { ...origFlags, automation_frequency_cap: false } }).eq('id', ORG);
  // limpar runs + execs anteriores p/ contar limpo
  await db.from('automation_executions_crmecoup').delete().eq('automation_id', a.id);
  const o1 = await invoke(body); const o2 = await invoke(body);
  check('flag OFF: nenhuma invocação é skipped', !o1.skipped && !o2.skipped, JSON.stringify({ o1: o1.skipped, o2: o2.skipped }));
  const cnt2 = await execCount(a.id);
  check('flag OFF: 2 executions criadas (sem dedup)', cnt2 === 2, `execCount=${cnt2}`);
} catch (e) {
  check('sem exceção', false, e.message);
} finally {
  if (origFlags !== undefined) await db.from('organizations_crmecoup').update({ feature_flags: origFlags }).eq('id', ORG);
  if (ids.automation) {
    await db.from('automation_contact_runs_crmecoup').delete().eq('automation_id', ids.automation);
    await db.from('automation_edges_crmecoup').delete().eq('automation_id', ids.automation);
    await db.from('automation_nodes_crmecoup').delete().eq('automation_id', ids.automation);
    await db.from('automation_executions_crmecoup').delete().eq('automation_id', ids.automation);
    await db.from('automations_crmecoup').delete().eq('id', ids.automation);
  }
  if (ids.contact) await db.from('contacts_crmecoup').delete().eq('id', ids.contact);
  console.log('cleanup ok (flag restaurada)');
  console.log(pass ? '\n=== RESULT: PASS ===' : '\n=== RESULT: FAIL ===');
  process.exit(pass ? 0 : 1);
}

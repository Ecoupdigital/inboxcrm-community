#!/usr/bin/env node
// Fase 74-03 — Prova funcional: re-run a partir de nó em simulate (delta=0)
// + RPC get_automation_daily_stats retorna série e exclui simulações.
import { createClient } from '@supabase/supabase-js';

const URL = 'https://YOUR_PROJECT_REF.supabase.co';
const SERVICE = process.env.SR_KEY;
if (!SERVICE) { console.error('FAIL: SR_KEY ausente'); process.exit(1); }
const ORG = '73573550-87a5-4edf-bda7-ca656e8a9570'; // Leka
const TAG = '[E2E-74-03]';
const db = createClient(URL, SERVICE, { auth: { persistSession: false } });

const ids = { automation: null, contact: null };
let pass = true;
const check = (n, ok, e = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${e ? ' :: ' + e : ''}`); if (!ok) pass = false; };

async function countForContact(c) {
  const [d, t, conv] = await Promise.all([
    db.from('deals_crmecoup').select('id', { count: 'exact', head: true }).eq('contact_id', c),
    db.from('contact_tags_crmecoup').select('contact_id', { count: 'exact', head: true }).eq('contact_id', c),
    db.from('conversations_crmecoup').select('id', { count: 'exact', head: true }).eq('contact_id', c),
  ]);
  return { deals: d.count ?? 0, tags: t.count ?? 0, conversations: conv.count ?? 0 };
}
const invoke = (body) => fetch(`${URL}/functions/v1/automation-executor`, {
  method: 'POST', headers: { Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
}).then((r) => r.json());

try {
  // SETUP
  const { data: contact } = await db.from('contacts_crmecoup')
    .insert({ org_id: ORG, name: `ZZ_${TAG}`, phone: '+550000074030001' }).select().single();
  ids.contact = contact.id;
  const { data: autom } = await db.from('automations_crmecoup')
    .insert({ org_id: ORG, name: `${TAG} hist`, trigger_type: 'new_message', is_active: false }).select().single();
  ids.automation = autom.id;
  const mkNode = async (nt, ns, cfg, x) => (await db.from('automation_nodes_crmecoup')
    .insert({ automation_id: autom.id, node_type: nt, node_subtype: ns, config: cfg, position_x: x, position_y: 0 }).select().single()).data.id;
  const nTrig = await mkNode('trigger', 'new_message', {}, 0);
  const nSend = await mkNode('action', 'send_message', { message_template: 'NAO ENVIAR', contact_ids: [] }, 200);
  await db.from('automation_edges_crmecoup').insert({ automation_id: autom.id, source_node_id: nTrig, target_node_id: nSend, source_handle: 'out', target_handle: 'in' });

  const before = await countForContact(ids.contact);

  // 1) RE-RUN a partir do nó send_message em SIMULATE (resume + simulate)
  const ctx = { contact: { id: ids.contact, name: contact.name, org_id: ORG } };
  const rerun = await invoke({
    automation_id: autom.id, org_id: ORG, simulate: true,
    trigger_data: { org_id: ORG, contact_id: ids.contact, resume_from_node_id: nSend },
    context: ctx,
  });
  check('re-run simulate 200 (sem erro)', !rerun.error, JSON.stringify(rerun).slice(0, 120));

  const after = await countForContact(ids.contact);
  check('REGRA DE OURO re-run: delta deals=0', after.deals === before.deals, `${before.deals}->${after.deals}`);
  check('REGRA DE OURO re-run: delta conversations=0 (zero envio)', after.conversations === before.conversations, `${before.conversations}->${after.conversations}`);

  // execução do re-run gravada como simulação
  const { data: ex } = await db.from('automation_executions_crmecoup')
    .select('id, is_simulation').eq('automation_id', autom.id).order('started_at', { ascending: false }).limit(1);
  check('re-run gravado is_simulation=true', ex?.[0]?.is_simulation === true, JSON.stringify(ex?.[0]));

  // 2) RPC get_automation_daily_stats: exclui simulações (só temos simuladas → série vazia)
  const { data: stats, error: rpcErr } = await db.rpc('get_automation_daily_stats', { p_automation_id: autom.id, p_days: 30 });
  check('RPC responde sem erro', !rpcErr, rpcErr?.message);
  check('RPC exclui simulações (série vazia, só há execs simuladas)', Array.isArray(stats) && stats.length === 0, `len=${stats?.length}`);
} catch (e) {
  check('sem exceção', false, e.message);
} finally {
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

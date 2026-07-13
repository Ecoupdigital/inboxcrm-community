#!/usr/bin/env node
// Fase 74-08 — Prova: draft/publish (versionamento). Isolamento + atomicidade + revert.
// Executor NÃO muda (lê tabelas ativas). RPCs testadas direto. Zero mensagem real.
import { createClient } from '@supabase/supabase-js';

const URL = 'https://YOUR_PROJECT_REF.supabase.co';
const SERVICE = process.env.SR_KEY;
if (!SERVICE) { console.error('FAIL: SR_KEY ausente'); process.exit(1); }
const ORG = '73573550-87a5-4edf-bda7-ca656e8a9570'; // Leka
const TAG = '[E2E-74-08]';
const db = createClient(URL, SERVICE, { auth: { persistSession: false } });

let pass = true;
const check = (n, ok, e = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${e ? ' :: ' + e : ''}`); if (!ok) pass = false; };
const activeNodeCount = async (autId) => (await db.from('automation_nodes_crmecoup').select('id', { count: 'exact', head: true }).eq('automation_id', autId)).count ?? 0;
const draftNodeCount = async (autId) => (await db.from('automation_draft_nodes_crmecoup').select('id', { count: 'exact', head: true }).eq('automation_id', autId)).count ?? 0;

const ids = { automation: null };
try {
  // automação ativa v1 com 2 nodes (trigger -> stop)
  const { data: a } = await db.from('automations_crmecoup')
    .insert({ org_id: ORG, name: `${TAG} v`, trigger_type: 'manual', is_active: true }).select().single();
  ids.automation = a.id;
  const mk = async (nt, ns, x) => (await db.from('automation_nodes_crmecoup')
    .insert({ automation_id: a.id, node_type: nt, node_subtype: ns, config: {}, position_x: x, position_y: 0 }).select().single()).data.id;
  const nT = await mk('trigger', 'manual', 0);
  const nS = await mk('utility', 'stop', 200);
  await db.from('automation_edges_crmecoup').insert({ automation_id: a.id, source_node_id: nT, target_node_id: nS, source_handle: 'out', target_handle: 'in' });

  check('versão ativa começa com 2 nodes', await activeNodeCount(a.id) === 2);

  // start draft
  await db.rpc('start_automation_draft', { p_automation_id: a.id });
  check('draft criado com 2 nodes (cópia do ativo)', await draftNodeCount(a.id) === 2);
  const { data: af1 } = await db.from('automations_crmecoup').select('has_draft, active_version').eq('id', a.id).single();
  check('has_draft=true, active_version=1', af1.has_draft === true && af1.active_version === 1, JSON.stringify(af1));

  // editar o DRAFT: adicionar 1 node (add_tag) → simula o que o hook faria
  await db.from('automation_draft_nodes_crmecoup').insert({ automation_id: a.id, node_type: 'action', node_subtype: 'add_tag', config: { tag_id: 'x' }, position_x: 400, position_y: 0 });

  // ISOLAMENTO: ativo continua 2, draft tem 3
  check('ISOLAMENTO: versão ativa NÃO mudou (ainda 2)', await activeNodeCount(a.id) === 2, `ativo=${await activeNodeCount(a.id)}`);
  check('draft tem 3 nodes (edição isolada)', await draftNodeCount(a.id) === 3, `draft=${await draftNodeCount(a.id)}`);

  // PUBLISH atômico
  const { data: newVer, error: pubErr } = await db.rpc('publish_automation_draft', { p_automation_id: a.id });
  check('publish retorna nova versão = 2', newVer === 2 && !pubErr, `newVer=${newVer} err=${pubErr?.message}`);
  check('ativo agora tem 3 nodes (swap aplicado)', await activeNodeCount(a.id) === 3, `ativo=${await activeNodeCount(a.id)}`);
  check('draft limpo após publish', await draftNodeCount(a.id) === 0, `draft=${await draftNodeCount(a.id)}`);
  const { data: af2 } = await db.from('automations_crmecoup').select('has_draft, active_version').eq('id', a.id).single();
  check('has_draft=false, active_version=2', af2.has_draft === false && af2.active_version === 2, JSON.stringify(af2));
  const { data: vers } = await db.from('automation_versions_crmecoup').select('version, graph').eq('automation_id', a.id);
  const snapV1 = vers?.find((v) => v.version === 1);
  check('snapshot da v1 salvo (2 nodes no graph)', snapV1 && Array.isArray(snapV1.graph?.nodes) && snapV1.graph.nodes.length === 2, `versions=${JSON.stringify(vers?.map(v=>v.version))}`);

  // REVERT para v1
  const { error: revErr } = await db.rpc('revert_automation_version', { p_automation_id: a.id, p_version: 1 });
  check('revert para v1 sem erro', !revErr, revErr?.message);
  check('após revert ativo volta a 2 nodes', await activeNodeCount(a.id) === 2, `ativo=${await activeNodeCount(a.id)}`);
} catch (e) {
  check('sem exceção', false, e.message);
} finally {
  if (ids.automation) {
    await db.from('automation_draft_edges_crmecoup').delete().eq('automation_id', ids.automation);
    await db.from('automation_draft_nodes_crmecoup').delete().eq('automation_id', ids.automation);
    await db.from('automation_versions_crmecoup').delete().eq('automation_id', ids.automation);
    await db.from('automation_edges_crmecoup').delete().eq('automation_id', ids.automation);
    await db.from('automation_nodes_crmecoup').delete().eq('automation_id', ids.automation);
    await db.from('automations_crmecoup').delete().eq('id', ids.automation);
  }
  console.log('cleanup ok');
  console.log(pass ? '\n=== RESULT: PASS ===' : '\n=== RESULT: FAIL ===');
  process.exit(pass ? 0 : 1);
}

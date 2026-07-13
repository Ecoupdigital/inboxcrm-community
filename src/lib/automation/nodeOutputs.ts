/* eslint-disable @typescript-eslint/no-explicit-any */
// Fase 100-02 (S2): subtype→variáveis de saída, 1:1 com o executor. Divergir recria o F4.
export type OutputSampleType = 'texto' | 'número' | 'lista' | 'objeto' | 'qualquer';
export interface NodeOutputVar { name: string; sampleType: OutputSampleType; note?: string; }
export interface UpstreamNodeShape { id: string; node_subtype: string; label?: string; config?: Record<string, any> | null; }
export interface UpstreamEdgeShape { source_node_id: string; target_node_id: string; }
export interface UpstreamOutput { nodeId: string; nodeLabel: string; subtype: string; name: string; sampleType: OutputSampleType; note?: string; }
const clean = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const T = (name: string, sampleType: OutputSampleType): NodeOutputVar => ({ name, sampleType });

export const NODE_OUTPUT_SPECS: Record<string, (c: Record<string, any>) => NodeOutputVar[]> = {
  ai_chat: (c) => { const n = clean(c.save_response_to) || 'ai_response'; return [T(n, 'texto'), T(`${n}_tool_calls`, 'lista')]; },
  ai_knowledge_search: (c) => { const r = clean(c.save_results_to) || 'knowledge_results', b = clean(c.save_best_match_to) || 'best_match_content'; return [T(r, 'lista'), T(b, 'texto'), T(`${b}_title`, 'texto'), T(`${b}_similarity`, 'número'), T(`${b}_metadata`, 'objeto')]; },
  ai_intent: (c) => [T(clean(c.save_intent_to) || 'detected_intent', 'texto'), T(clean(c.save_confidence_to) || 'intent_confidence', 'número')],
  ai_question: (c) => { const f = Array.isArray(c.extract_fields) ? c.extract_fields : []; return [T('raw_answer', 'texto'), ...f.filter((x: unknown) => clean(x)).map((x: string) => T(clean(x), 'texto'))]; },
  javascript: (c) => { const n = clean(c.save_result_to); return n ? [T(n, 'qualquer')] : []; },
  api_request: (c) => { const m = c.response_mapping && typeof c.response_mapping === 'object' ? c.response_mapping : {}; return Object.keys(m).map((k) => T(k, 'qualquer')); },
  webhook_http: () => [T('webhook_response', 'objeto')], // INT-02
  create_deal: () => [T('last_deal_id', 'texto')],
  create_contact: () => [T('last_contact_id', 'texto')],
  field_operations: (c) => { const ops = Array.isArray(c.operations) ? c.operations : [], s = new Set<string>(); for (const op of ops) { const t = String(op?.target || ''); if (t.startsWith('variables.')) { const seg = t.slice(10).split('.')[0]; if (seg) s.add(seg); } } return [...s].map((n) => T(n, 'qualquer')); },
  // Fase 104: conversation grava save_to de cada step user_input + o botão clicado (se houver).
  conversation: (c) => { const steps = Array.isArray(c.steps) ? c.steps : []; const out: NodeOutputVar[] = [];
    for (const s of steps) { if (s?.kind === 'user_input') out.push(T(clean(s.save_to) || 'conversation_reply', 'texto')); }
    out.push(T('conversation_clicked_button', 'texto'), T('conversation_clicked_button_id', 'texto')); return out; },
  // Fase 104-02b: send_message com buttons grava raw_answer (merge de variables no
  // resume do webhook) + clicked_button_id/clicked_button_text (case send_message do
  // executor, 104-02). Sem buttons = [] (não poluir o picker com variáveis vazias).
  send_message: (c) => (Array.isArray(c.buttons) && c.buttons.length > 0
    ? [T('raw_answer', 'texto'), T('clicked_button_id', 'texto'), T('clicked_button_text', 'texto')]
    : []),
  // Fase 107-02d: send_template com buttons espelha o send_message (mesmos nomes do executor).
  send_template: (c) => (Array.isArray(c.buttons) && c.buttons.length > 0
    ? [T('raw_answer', 'texto'), T('clicked_button_id', 'texto'), T('clicked_button_text', 'texto')]
    : []),
  // Fase 104-05b (P2-7): item/index do loop, nomes custom via config (defaults item/index).
  // Deal actions (set_deal_outcome/add_deal_product/remove_deal_product/set_deal_adjustments)
  // não gravam variáveis novas — o deal vem do contexto, nada a expor no picker.
  for_each: (c) => [T(clean(c.item_variable) || 'item', 'qualquer'), T(clean(c.index_variable) || 'index', 'número')],
};

export function computeUpstreamNodeIds(edges: UpstreamEdgeShape[], currentNodeId: string): Set<string> {
  const byTarget = new Map<string, string[]>();
  for (const e of edges || []) { if (!e?.target_node_id) continue; const a = byTarget.get(e.target_node_id) || []; a.push(e.source_node_id); byTarget.set(e.target_node_id, a); }
  const ancestors = new Set<string>(), visited = new Set<string>(), queue: string[] = [currentNodeId];
  while (queue.length) { const cur = queue.shift() as string; if (visited.has(cur)) continue; visited.add(cur); for (const src of byTarget.get(cur) || []) { ancestors.add(src); if (!visited.has(src)) queue.push(src); } }
  ancestors.delete(currentNodeId); return ancestors;
}
export function computeUpstreamOutputs(nodes: UpstreamNodeShape[], edges: UpstreamEdgeShape[], currentNodeId: string | null | undefined): UpstreamOutput[] {
  if (!currentNodeId) return [];
  const ids = computeUpstreamNodeIds(edges || [], currentNodeId), out: UpstreamOutput[] = [], seen = new Set<string>();
  for (const node of nodes || []) { if (!node || !ids.has(node.id)) continue; const spec = NODE_OUTPUT_SPECS[node.node_subtype]; if (!spec) continue;
    let vars: NodeOutputVar[] = []; try { vars = spec(node.config || {}) || []; } catch { vars = []; }
    for (const v of vars) { if (!v.name || seen.has(v.name)) continue; seen.add(v.name); out.push({ nodeId: node.id, nodeLabel: node.label || node.node_subtype, subtype: node.node_subtype, name: v.name, sampleType: v.sampleType, note: v.note }); } }
  return out;
}

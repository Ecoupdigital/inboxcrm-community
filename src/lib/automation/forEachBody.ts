// Fase 104-05b: espelho frontend de _logic.ts do executor (Fase 104-05, PURA, zero
// imports). Mudou lá? Mude aqui. Paridade provada em forEachBody.test.ts (roda as MESMAS
// fixtures contra os dois lados).

/** BFS a partir das edges source_handle==='loop'; segue TODAS as saídas dos nós do corpo. */
export function collectForEachBodyNodeIds(loopNodeId: string, edges: ReadonlyArray<{ source_node_id: string; target_node_id: string; source_handle?: string | null }>): Set<string> {
  const body = new Set<string>();
  const queue = edges.filter((e) => e.source_node_id === loopNodeId && e.source_handle === 'loop').map((e) => e.target_node_id);
  while (queue.length) {
    const id = queue.shift() as string;
    if (id === loopNodeId || body.has(id)) continue;
    body.add(id);
    for (const e of edges) if (e.source_node_id === id) queue.push(e.target_node_id);
  }
  return body;
}
/** Proibidos no corpo do loop (pausa é slot único, sem estado de iteração; nested explode node_executions).
 * SINCRONIA TRIPLA (104-02b + 107-02b): mesma semântica CONFIG-AWARE do predicado
 * nodeIsPausable(subtype, config) do validator.ts E do isForbiddenInLoopBody de _logic.ts
 * (executor): send_message/send_template só são pausáveis quando interativos E aguardando
 * resposta (buttons.length > 0 && wait_for_reply !== false). Sem botões, ou fire-and-forget
 * com wait_for_reply === false, é PERMITIDO no corpo. Mudou um lado? Sincronizar os 3. */
export function isForbiddenInLoopBody(subtype: string, config: Record<string, unknown> | null | undefined): boolean {
  if (['wait_time', 'wait_random', 'wait_until_time', 'ai_question', 'conversation', 'for_each'].includes(subtype)) return true;
  if (subtype === 'send_message' || subtype === 'send_template') {
    const b = config?.buttons;
    if (Array.isArray(b) && b.length > 0 && config?.wait_for_reply !== false) return true;
  }
  return false;
}

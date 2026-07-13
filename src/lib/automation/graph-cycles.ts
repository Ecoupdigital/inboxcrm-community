// Fase 100-04 (ENG-02): detecção de ciclo no grafo de automação, PURA (zero imports) —
// compartilhada entre o validator (F10, Onda 5, bloqueio pré-ativação) e o executor
// (guard runtime em executeNode, via espelho Deno). DFS clássico com 3 cores:
// WHITE (não visitado) → GRAY (no caminho atual, ancestral) → BLACK (finalizado).
// Back-edge (aresta para um nó GRAY) = ciclo real. Diamante/merge (dois caminhos
// convergindo num nó já BLACK) NÃO é falso-positivo.
export interface CycleNode { id: string }
export interface CycleEdge { source_node_id: string; target_node_id: string }
export interface CycleResult { hasCycle: boolean; cycleNodeId?: string }

export function detectCycle(nodes: CycleNode[], edges: CycleEdge[]): CycleResult {
  const adj = new Map<string, string[]>();
  for (const n of nodes) if (!adj.has(n.id)) adj.set(n.id, []);
  for (const e of edges) { if (!adj.has(e.source_node_id)) adj.set(e.source_node_id, []); adj.get(e.source_node_id)!.push(e.target_node_id); }
  const WHITE = 0, GRAY = 1, BLACK = 2;
  const color = new Map<string, number>(); for (const id of adj.keys()) color.set(id, WHITE);
  let found: CycleResult | null = null;
  const dfs = (u: string): boolean => {
    color.set(u, GRAY);
    for (const v of adj.get(u) || []) {
      const c = color.get(v) ?? WHITE;
      if (c === GRAY) { found = { hasCycle: true, cycleNodeId: v }; return true; }
      if (c === WHITE && dfs(v)) return true;
    }
    color.set(u, BLACK); return false;
  };
  for (const id of adj.keys()) if ((color.get(id) ?? WHITE) === WHITE && dfs(id)) break;
  return found ?? { hasCycle: false };
}

// Fase 104-03c: roteador puro de forms de configuração do NodeConfigPanel.
// Substitui os ifs de exclusão manual (NodeConfigPanel.tsx, estado pré-Onda 3) por
// um resolver único, testável contra o catálogo inteiro. A precedência abaixo
// REPLICA byte-a-byte a ordem dos ifs antigos: AI vence condition/action, advanced
// vence action, conversation (Onda 1) vence action — nenhum comportamento muda.

export type ConfigFormKind =
  | 'ai'
  | 'trigger'
  | 'condition'
  | 'advanced'
  | 'conversation'
  | 'action'
  | 'delay'
  | 'utility';

const AI_SUBTYPES = ['ai_chat', 'ai_intent', 'ai_knowledge_search', 'ai_question', 'ai_agent_handoff'];
// Subtypes que vão para AdvancedConfigForm em vez de Action/Condition padrão.
const ADVANCED_SUBTYPES = ['javascript'];

export function resolveConfigFormKind(nodeType: string, nodeSubtype: string): ConfigFormKind {
  if (AI_SUBTYPES.includes(nodeSubtype)) return 'ai';
  if (nodeType === 'trigger') return 'trigger';
  if (ADVANCED_SUBTYPES.includes(nodeSubtype)) return 'advanced';
  // Fase 104-01b: bloco composto conversation tem form próprio, roteado antes do
  // ActionConfigForm padrão (node_type === 'action', subtype 'conversation').
  if (nodeSubtype === 'conversation') return 'conversation';
  if (nodeType === 'condition') return 'condition';
  if (nodeType === 'action') return 'action';
  if (nodeType === 'delay') return 'delay';
  return 'utility';
}

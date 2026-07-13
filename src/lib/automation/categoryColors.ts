// Fase 104-04: mapeamento categoria -> token CSS --node-* (single source no index.css).
// Substitui os hex hardcoded de nodeTypes.ts e a concatenação frágil `${hex}20`.
export type CategoryId = 'triggers' | 'ai' | 'conditions' | 'actions' | 'delays' | 'advanced' | 'utilities';

const CATEGORY_TOKEN: Record<CategoryId, string> = {
  triggers: '--node-trigger',
  ai: '--node-ai',
  conditions: '--node-condition',
  actions: '--node-action',
  delays: '--node-delay',
  advanced: '--node-advanced',
  utilities: '--node-utility',
};

// Fallback quando o item não está no catálogo (nó órfão/legado): deriva do node_type.
const NODE_TYPE_FALLBACK: Record<string, CategoryId> = {
  trigger: 'triggers',
  condition: 'conditions',
  action: 'actions',
  delay: 'delays',
  utility: 'utilities',
};

export function categoryToken(category: string | undefined, nodeType?: string): string {
  if (category && category in CATEGORY_TOKEN) return CATEGORY_TOKEN[category as CategoryId];
  if (nodeType && nodeType in NODE_TYPE_FALLBACK) return CATEGORY_TOKEN[NODE_TYPE_FALLBACK[nodeType]];
  return '--node-action';
}

export function categoryColor(
  category: string | undefined,
  opts?: { alpha?: number; nodeType?: string }
): string {
  const token = categoryToken(category, opts?.nodeType);
  return opts?.alpha !== undefined ? `hsl(var(${token}) / ${opts.alpha})` : `hsl(var(${token}))`;
}

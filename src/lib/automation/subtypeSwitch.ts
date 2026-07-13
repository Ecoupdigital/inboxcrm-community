// Fase 104-03c: troca de sub-tipo de um nó sem deletar (padrão "sub-tipos" do
// DataCrazy, doc 1.5). Duas funções puras consumidas pelo NodeConfigPanel.

import { NODE_CATEGORIES } from '@/lib/automation/nodeTypes';
import type { NodeCatalogItem } from '@/types/automation';

// Opções de troca: itens da MESMA categoria do catálogo E mesmo node_type do nó atual.
// Triggers ficam de fora (trocar trigger exige sync de automations.trigger_type e mexe
// no pg_cron dinâmico do 'scheduled': fora do escopo; gatilho troca por delete+recria).
export function listSubtypeSwitchOptions(nodeType: string, nodeSubtype: string): NodeCatalogItem[] {
  if (nodeType === 'trigger') return [];
  const category = NODE_CATEGORIES.find((c) =>
    c.items.some((i) => i.type === nodeType && i.subtype === nodeSubtype)
  );
  if (!category) return [];
  return category.items.filter((i) => i.type === nodeType);
}

// Preserva valores atuais das chaves que EXISTEM no defaultConfig do alvo; descarta o resto;
// completa com defaults do alvo. Retorna as chaves descartadas (para o aviso).
export function mergeConfigOnSubtypeChange(
  currentConfig: Record<string, unknown>,
  targetDefaultConfig: Record<string, unknown>
): { config: Record<string, unknown>; droppedKeys: string[] } {
  const config: Record<string, unknown> = { ...(targetDefaultConfig || {}) };
  const droppedKeys: string[] = [];
  for (const [k, v] of Object.entries(currentConfig || {})) {
    if (k in (targetDefaultConfig || {})) config[k] = v;
    else droppedKeys.push(k);
  }
  return { config, droppedKeys };
}

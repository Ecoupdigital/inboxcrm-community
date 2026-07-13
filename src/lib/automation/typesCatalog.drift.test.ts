import { describe, it, expect } from 'vitest';
import { NODE_CATEGORIES } from './nodeTypes';
import {
  TRIGGER_SUBTYPES,
  CONDITION_SUBTYPES,
  ACTION_SUBTYPES,
  DELAY_SUBTYPES,
  UTILITY_SUBTYPES,
} from '@/types/automation';
import type { NodeType } from '@/types/automation';

// Fase 104-06b: trava src/types/automation.ts contra o catálogo real (nodeTypes.ts).
// Agrupa por item.type (o NodeType real do item), NÃO pela categoria da paleta — as
// categorias 'ai'/'advanced' misturam subtypes de type 'condition'/'action'. Subtype
// novo em nodeTypes.ts sem entrar no union correspondente quebra este teste (mesmo
// espírito do schemas-drift.test.ts existente).
const catalogSubtypesByType = (type: NodeType): Set<string> => {
  const out = new Set<string>();
  for (const category of NODE_CATEGORIES) {
    for (const item of category.items) {
      if (item.type === type) out.add(item.subtype);
    }
  }
  return out;
};

describe('typesCatalog drift — Fase 104-06b', () => {
  it('TriggerSubtype === catálogo real (type=trigger)', () => {
    expect(new Set(TRIGGER_SUBTYPES)).toEqual(catalogSubtypesByType('trigger'));
  });

  it('ConditionSubtype === catálogo real (type=condition, inclui randomizer/ai_intent/ai_agent_handoff)', () => {
    expect(new Set(CONDITION_SUBTYPES)).toEqual(catalogSubtypesByType('condition'));
  });

  it('ActionSubtype === catálogo real (type=action, inclui conversation/deal actions/api_request/field_operations/javascript/for_each/ai_chat/ai_knowledge_search/ai_question)', () => {
    expect(new Set(ACTION_SUBTYPES)).toEqual(catalogSubtypesByType('action'));
  });

  it('DelaySubtype === catálogo real (type=delay)', () => {
    expect(new Set(DELAY_SUBTYPES)).toEqual(catalogSubtypesByType('delay'));
  });

  it('UtilitySubtype === catálogo real (type=utility)', () => {
    expect(new Set(UTILITY_SUBTYPES)).toEqual(catalogSubtypesByType('utility'));
  });

  it('total de subtypes do catálogo bate com a soma dos 5 unions (nenhum item.type fora dos 5)', () => {
    const total =
      TRIGGER_SUBTYPES.length +
      CONDITION_SUBTYPES.length +
      ACTION_SUBTYPES.length +
      DELAY_SUBTYPES.length +
      UTILITY_SUBTYPES.length;
    const allCatalog = NODE_CATEGORIES.flatMap((c) => c.items.map((i) => i.subtype));
    expect(total).toBe(allCatalog.length);
  });
});

import { describe, it, expect } from 'vitest';
import { NODE_CATEGORIES, ICON_MAP } from './nodeTypes';
import { categoryToken } from './categoryColors';

// Guard permanente (Fase 104-04): mata a classe do bug ai_agent_handoff (icon fora do
// ICON_MAP renderiza HelpCircle silenciosamente) e da divergência hex/token de cor.
const allItems = NODE_CATEGORIES.flatMap((c) => c.items.map((i) => ({ ...i, categoryId: c.id })));

describe('catálogo de nós: ícones e cores', () => {
  it.each(allItems.map((i) => [i.id, i.icon]))('%s: icon %s existe no ICON_MAP', (id, icon) => {
    expect(ICON_MAP[icon as string], `ícone '${icon}' do item '${id}' ausente do ICON_MAP (renderizaria HelpCircle)`).toBeDefined();
  });

  it.each(NODE_CATEGORIES.map((c) => [c.id, c.icon]))('categoria %s: icon %s existe no ICON_MAP', (categoryId, icon) => {
    expect(ICON_MAP[icon as string], `ícone '${icon}' da categoria '${categoryId}' ausente do ICON_MAP`).toBeDefined();
  });

  it.each(allItems.map((i) => [i.id, i.color, i.categoryId]))('%s: color é o token da categoria %s', (id, color, categoryId) => {
    expect(color, `item '${id}' com color fora do esquema de token (${categoryId})`).toBe(`hsl(var(${categoryToken(categoryId as string)}))`);
  });

  it('ai_agent_handoff renderiza ArrowRightLeft (regressão do fallback HelpCircle)', () => {
    const item = allItems.find((i) => i.subtype === 'ai_agent_handoff');
    expect(item?.icon).toBe('ArrowRightLeft');
    expect(ICON_MAP.ArrowRightLeft).toBeDefined();
  });

  it('nenhum item do catálogo tem hex hardcoded no campo color', () => {
    const withHex = allItems.filter((i) => typeof i.color === 'string' && i.color.startsWith('#'));
    expect(withHex.map((i) => i.id)).toEqual([]);
  });
});

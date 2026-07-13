import { describe, it, expect } from 'vitest';
import { filterCatalog, countByCategory } from './catalogSearch';
import { NODE_CATEGORIES } from './nodeTypes';

describe('filterCatalog (função pura, extraída da AutomationSidebar)', () => {
  it('query vazia + categoria null retorna todas as categorias com todos os itens', () => {
    const groups = filterCatalog(NODE_CATEGORIES, '', null);
    const totalCatalog = NODE_CATEGORIES.reduce((sum, cat) => sum + cat.items.length, 0);
    const totalGroups = groups.reduce((sum, g) => sum + g.items.length, 0);
    expect(totalGroups).toBe(totalCatalog);
  });

  it("filterCatalog(NODE_CATEGORIES, 'tag', null) inclui has_tag/add_tag/remove_tag/tag_added_recently sem grupos vazios", () => {
    const groups = filterCatalog(NODE_CATEGORIES, 'tag', null);
    const subtypes = groups.flatMap((g) => g.items.map((i) => i.subtype));
    expect(subtypes).toContain('has_tag');
    expect(subtypes).toContain('add_tag');
    expect(subtypes).toContain('remove_tag');
    expect(subtypes).toContain('tag_added_recently');
    for (const g of groups) {
      expect(g.items.length).toBeGreaterThan(0);
    }
  });

  it('case-insensitive ("TAG" = "tag")', () => {
    const lower = filterCatalog(NODE_CATEGORIES, 'tag', null);
    const upper = filterCatalog(NODE_CATEGORIES, 'TAG', null);
    const lowerIds = lower.flatMap((g) => g.items.map((i) => i.id)).sort();
    const upperIds = upper.flatMap((g) => g.items.map((i) => i.id)).sort();
    expect(upperIds).toEqual(lowerIds);
  });

  it("categoria + query combinam (ex: 'mensagem' dentro de conditions não traz send_message)", () => {
    const groups = filterCatalog(NODE_CATEGORIES, 'mensagem', 'conditions');
    const subtypes = groups.flatMap((g) => g.items.map((i) => i.subtype));
    expect(subtypes).not.toContain('send_message');
    for (const g of groups) {
      expect(g.category.id).toBe('conditions');
    }
  });

  it('composição com flags: item removido antes por filterCatalogItemsByFlags não reaparece nem conta', () => {
    // Simula o pipeline real: flag-filter roda ANTES de filterCatalog.
    const withoutFirstItem = NODE_CATEGORIES.map((cat) => ({
      ...cat,
      items: cat.items.slice(1),
    }));
    const removedItem = NODE_CATEGORIES[0].items[0];
    const groups = filterCatalog(withoutFirstItem, '', null);
    const ids = groups.flatMap((g) => g.items.map((i) => i.id));
    expect(ids).not.toContain(removedItem.id);
    const counts = countByCategory(withoutFirstItem, '');
    expect(counts[NODE_CATEGORIES[0].id]).toBe(withoutFirstItem[0].items.length);
  });
});

describe('countByCategory (função pura)', () => {
  it("countByCategory(NODE_CATEGORIES, 'zzz-sem-match') mantém TODAS as chaves de categoria com valor 0", () => {
    const counts = countByCategory(NODE_CATEGORIES, 'zzz-sem-match');
    for (const cat of NODE_CATEGORIES) {
      expect(counts[cat.id]).toBe(0);
    }
    expect(Object.keys(counts).sort()).toEqual(NODE_CATEGORIES.map((c) => c.id).sort());
  });
});

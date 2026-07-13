import type { NodeCategory, NodeCatalogItem } from '@/types/automation';

export interface CatalogGroup {
  category: NodeCategory;
  items: NodeCatalogItem[];
}

// Fase 104-03: extraído do useMemo inline da AutomationSidebar (paridade exata).
// FLAG-AGNOSTIC: recebe categorias já filtradas por feature flag pelo chamador
// (filterCatalogItemsByFlags roda ANTES, nos componentes que consomem esta função).
export function filterCatalog(
  categories: NodeCategory[],
  query: string,
  selectedCategoryId: string | null
): CatalogGroup[] {
  const q = query.trim().toLowerCase();
  return categories
    .filter((cat) => !selectedCategoryId || cat.id === selectedCategoryId)
    .map((cat) => ({
      category: cat,
      items: cat.items.filter(
        (item) =>
          !q ||
          item.label.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q)
      ),
    }))
    .filter((group) => group.items.length > 0);
}

// Contagem por categoria respeitando a busca (badges da navegação lateral do dialog).
export function countByCategory(
  categories: NodeCategory[],
  query: string
): Record<string, number> {
  const groups = filterCatalog(categories, query, null);
  const counts: Record<string, number> = {};
  for (const cat of categories) counts[cat.id] = 0;
  for (const g of groups) counts[g.category.id] = g.items.length;
  return counts;
}

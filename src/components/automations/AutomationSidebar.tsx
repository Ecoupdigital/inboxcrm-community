import { useState, useMemo } from 'react';
import { ArrowLeft, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Button } from '@/components/ui/button';
import { NODE_CATEGORIES, getIcon, filterCatalogItemsByFlags } from '@/lib/automation/nodeTypes';
import { filterCatalog } from '@/lib/automation/catalogSearch';
import { categoryColor } from '@/lib/automation/categoryColors';
import type { NodeCatalogItem } from '@/types/automation';
import { cn } from '@/lib/utils';
import { useFeatureFlag } from '@/hooks/useFeatureFlag';

interface AutomationSidebarProps {
  onAddNode?: (catalogItem: NodeCatalogItem) => void;
  automationName?: string;
  automationDescription?: string;
  onBack?: () => void;
  className?: string;
}

export function AutomationSidebar({
  onAddNode,
  automationName,
  automationDescription,
  onBack,
  className,
}: AutomationSidebarProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  // Fase 104-01b: nó `conversation` só aparece na paleta com a flag ON.
  const conversationOn = useFeatureFlag('conversation_node');

  // Categorias visíveis: aplica o gate de feature flag (Onda 1) ANTES da busca/categoria.
  const visibleCategories = useMemo(
    () =>
      NODE_CATEGORIES.map((cat) => ({
        ...cat,
        items: filterCatalogItemsByFlags(cat.items, (k) => k === 'conversation_node' && conversationOn),
      })),
    [conversationOn]
  );

  // Agrupar os nós por categoria, aplicando busca + filtro de categoria.
  // Mantém os grupos (com cabeçalho) em vez de achatar tudo numa lista só,
  // pra deixar claro o que é gatilho, condição, ação, atraso, etc.
  const filteredGroups = useMemo(
    () => filterCatalog(visibleCategories, searchQuery, selectedCategory),
    [visibleCategories, searchQuery, selectedCategory]
  );

  const totalCount = filteredGroups.reduce((sum, group) => sum + group.items.length, 0);

  const handleDragStart = (event: React.DragEvent, catalogItem: NodeCatalogItem) => {
    event.dataTransfer.setData('application/reactflow', JSON.stringify(catalogItem));
    event.dataTransfer.effectAllowed = 'move';
  };

  return (
    <div className={cn('w-64 border-r border-border/60 bg-card/40 backdrop-blur-md flex flex-col h-full', className)}>
      {/* Header */}
      <div className="p-4 border-b border-border/60">
        {onBack && (
          <Button
            variant="ghost"
            size="sm"
            className="mb-3 -ml-2"
            onClick={onBack}
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            voltar
          </Button>
        )}
        {automationName && (
          <div className="mb-3">
            <h3 className="font-semibold text-sm tracking-tight">{automationName}</h3>
            {automationDescription && (
              <p className="text-xs text-muted-foreground mt-1">{automationDescription}</p>
            )}
          </div>
        )}
        <h3 className="text-[10px] font-semibold mb-3 uppercase tracking-[0.12em] text-muted-foreground">
          blocos básicos
        </h3>
        <div className="relative mb-3">
          <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="> buscar..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-8 h-9 text-sm"
          />
        </div>

        {/* Categorias */}
        <div className="flex flex-wrap gap-2">
          <Button
            variant={selectedCategory === null ? 'default' : 'outline'}
            size="sm"
            className="h-7 text-xs"
            onClick={() => setSelectedCategory(null)}
          >
            todos
          </Button>
          {NODE_CATEGORIES.map((category) => {
            const CategoryIcon = getIcon(category.icon);
            return (
              <Button
                key={category.id}
                variant={selectedCategory === category.id ? 'default' : 'outline'}
                size="sm"
                className="h-7 text-xs gap-1"
                onClick={() => setSelectedCategory(category.id)}
              >
                {CategoryIcon && <CategoryIcon className="h-3 w-3" />}
                {category.label}
              </Button>
            );
          })}
        </div>
      </div>

      {/* Lista de nós agrupada por categoria */}
      <ScrollArea className="flex-1">
        <div className="p-4 space-y-5">
          {totalCount === 0 ? (
            <p className="text-xs font-mono text-muted-foreground text-center py-8">
              // nenhum bloco encontrado
            </p>
          ) : (
            filteredGroups.map(({ category, items }) => {
              const CategoryIcon = getIcon(category.icon);
              const groupColor = categoryColor(category.id);

              return (
                <div key={category.id} className="space-y-2">
                  {/* Cabeçalho da categoria */}
                  <div className="flex items-center gap-2 px-0.5">
                    {CategoryIcon && (
                      <CategoryIcon
                        className="h-3.5 w-3.5 flex-shrink-0"
                        style={{ color: groupColor }}
                      />
                    )}
                    <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground whitespace-nowrap">
                      {category.label}
                    </span>
                    <span className="text-[10px] font-mono text-muted-foreground/50">
                      {items.length}
                    </span>
                    <div className="flex-1 h-px bg-border/40" />
                  </div>

                  {/* Nós da categoria */}
                  <div className="space-y-2">
                    {items.map((item) => {
                      const ItemIcon = getIcon(item.icon);
                      const accent = categoryColor(item.category, { nodeType: item.type });

                      return (
                        <div
                          key={item.id}
                          draggable
                          onDragStart={(e) => handleDragStart(e, item)}
                          onClick={() => onAddNode?.(item)}
                          className="flex items-center gap-3 p-3 rounded border border-border/60 bg-muted/20 cursor-move hover:bg-accent hover:border-primary/60 transition-all"
                        >
                          <div
                            className="p-2 rounded flex-shrink-0 border transition-colors"
                            style={{
                              backgroundColor: categoryColor(item.category, { alpha: 0.1, nodeType: item.type }),
                              borderColor: categoryColor(item.category, { alpha: 0.2, nodeType: item.type }),
                            }}
                          >
                            <ItemIcon className="h-4 w-4" style={{ color: accent }} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium tracking-tight">{item.label}</p>
                            <p className="text-xs text-muted-foreground line-clamp-1 mt-0.5">
                              {item.description}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </ScrollArea>
    </div>
  );
}

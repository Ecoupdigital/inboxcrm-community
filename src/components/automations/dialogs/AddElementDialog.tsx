/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useMemo, useEffect } from 'react';
import { Search } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { getIcon, NODE_CATEGORIES, filterCatalogItemsByFlags } from '@/lib/automation/nodeTypes';
import { filterCatalog, countByCategory } from '@/lib/automation/catalogSearch';
import { categoryColor } from '@/lib/automation/categoryColors';
import type { NodeType, NodeCatalogItem } from '@/types/automation';
import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { cn } from '@/lib/utils';

interface AddElementDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  nodeType: NodeType;
  onAdd: (elementType: string, elementSubtype: string, defaultConfig?: Record<string, any>) => void;
}

export function AddElementDialog({
  open,
  onOpenChange,
  nodeType: _nodeType,
  onAdd,
}: AddElementDialogProps) {
  const [selectedElement, setSelectedElement] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  // Fase 104-01b: nó `conversation` só aparece no dialog com a flag ON.
  const conversationOn = useFeatureFlag('conversation_node');

  // Categorias visíveis: aplica o gate de feature flag (Onda 1) ANTES da busca/categoria/contadores.
  const visibleCategories = useMemo(
    () =>
      NODE_CATEGORIES.map((cat) => ({
        ...cat,
        items: filterCatalogItemsByFlags(cat.items, (k) => k === 'conversation_node' && conversationOn),
      })),
    [conversationOn]
  );

  const groups = useMemo(
    () => filterCatalog(visibleCategories, searchQuery, selectedCategory),
    [visibleCategories, searchQuery, selectedCategory]
  );

  const counts = useMemo(() => countByCategory(visibleCategories, searchQuery), [visibleCategories, searchQuery]);
  const totalCount = useMemo(() => Object.values(counts).reduce((sum, n) => sum + n, 0), [counts]);

  const allVisibleItems = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  // Reset ao fechar: hoje "Cancelar" deixava estado sujo pra próxima abertura.
  useEffect(() => {
    if (!open) {
      setSelectedElement(null);
      setSelectedCategory(null);
      setSearchQuery('');
    }
  }, [open]);

  const confirmAdd = (item: NodeCatalogItem) => {
    onAdd(item.type, item.subtype, item.defaultConfig);
    onOpenChange(false);
  };

  const handleAdd = () => {
    const item = allVisibleItems.find((i) => i.id === selectedElement);
    if (item) confirmAdd(item);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[760px] p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-4 pt-4 pb-3 border-b border-border/60">
          <DialogTitle>Adicionar elemento</DialogTitle>
          <DialogDescription>Escolha um bloco para adicionar ao fluxo</DialogDescription>
        </DialogHeader>

        <div className="flex h-[440px] max-h-[60vh]">
          {/* Navegação lateral de categorias */}
          <nav
            aria-label="Categorias"
            className="w-52 shrink-0 border-r border-border/60 bg-muted/20 p-2 space-y-1 overflow-y-auto"
          >
            <button
              type="button"
              aria-pressed={selectedCategory === null}
              onClick={() => setSelectedCategory(null)}
              className={cn(
                'w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded text-sm text-left transition-colors',
                selectedCategory === null ? 'bg-primary text-primary-foreground' : 'hover:bg-accent'
              )}
            >
              <span>Todos</span>
              <span
                className={cn(
                  'text-xs font-mono',
                  selectedCategory === null ? 'text-primary-foreground/70' : 'text-muted-foreground'
                )}
              >
                {totalCount}
              </span>
            </button>
            {visibleCategories.map((category) => {
              const CategoryIcon = getIcon(category.icon);
              const ativa = selectedCategory === category.id;
              const count = counts[category.id] ?? 0;
              const semMatch = count === 0;
              return (
                <button
                  key={category.id}
                  type="button"
                  aria-pressed={ativa}
                  disabled={semMatch}
                  onClick={() => setSelectedCategory(category.id)}
                  className={cn(
                    'w-full flex items-center gap-2 px-2 py-1.5 rounded text-sm text-left transition-colors',
                    ativa ? 'bg-primary text-primary-foreground' : 'hover:bg-accent',
                    semMatch && 'opacity-50'
                  )}
                >
                  {CategoryIcon && <CategoryIcon className="h-3.5 w-3.5 flex-shrink-0" />}
                  <span className="flex-1 truncate">{category.label}</span>
                  <span className={cn('text-xs font-mono', ativa ? 'text-primary-foreground/70' : 'text-muted-foreground')}>
                    {count}
                  </span>
                </button>
              );
            })}
          </nav>

          {/* Busca + cards */}
          <div className="flex-1 flex flex-col min-w-0">
            <div className="p-3 border-b border-border/60">
              <div className="relative">
                <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  autoFocus
                  placeholder="> buscar bloco..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-8 h-9 text-sm"
                />
              </div>
            </div>

            <ScrollArea className="flex-1">
              {groups.length === 0 ? (
                <p className="text-xs font-mono text-muted-foreground text-center py-8">
                  // nenhum bloco encontrado
                </p>
              ) : selectedCategory === null ? (
                <div className="p-3 space-y-4">
                  {groups.map(({ category, items }) => {
                    const CategoryIcon = getIcon(category.icon);
                    const groupColor = categoryColor(category.id);
                    return (
                      <div key={category.id} className="space-y-2">
                        <div className="flex items-center gap-2 px-0.5">
                          {CategoryIcon && (
                            <CategoryIcon className="h-3.5 w-3.5 flex-shrink-0" style={{ color: groupColor }} />
                          )}
                          <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                            {category.label}
                          </span>
                          <span className="text-[10px] font-mono text-muted-foreground/50">{items.length}</span>
                          <div className="flex-1 h-px bg-border/40" />
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                          {items.map((item) => (
                            <ElementCard
                              key={item.id}
                              item={item}
                              selected={selectedElement === item.id}
                              onSelect={() => setSelectedElement(item.id)}
                              onConfirm={() => confirmAdd(item)}
                            />
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 p-3">
                  {groups[0].items.map((item) => (
                    <ElementCard
                      key={item.id}
                      item={item}
                      selected={selectedElement === item.id}
                      onSelect={() => setSelectedElement(item.id)}
                      onConfirm={() => confirmAdd(item)}
                    />
                  ))}
                </div>
              )}
            </ScrollArea>
          </div>
        </div>

        <DialogFooter className="px-4 py-3 border-t border-border/60">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button onClick={handleAdd} disabled={!selectedElement}>
            Adicionar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ElementCard({
  item,
  selected,
  onSelect,
  onConfirm,
}: {
  item: NodeCatalogItem;
  selected: boolean;
  onSelect: () => void;
  onConfirm: () => void;
}) {
  const Icon = getIcon(item.icon);
  const accent = categoryColor(item.category, { nodeType: item.type });
  return (
    <button
      type="button"
      onClick={onSelect}
      onDoubleClick={onConfirm}
      className={cn(
        'flex items-start gap-3 p-3 rounded-lg border text-left transition-all',
        selected ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'border-border hover:border-primary/50 hover:bg-accent'
      )}
    >
      <div className="p-2 rounded flex-shrink-0" style={{ backgroundColor: categoryColor(item.category, { alpha: 0.12, nodeType: item.type }) }}>
        <Icon className="h-4 w-4" style={{ color: accent }} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium">{item.label}</p>
        <p className="text-xs text-muted-foreground line-clamp-2 mt-1">{item.description}</p>
      </div>
    </button>
  );
}

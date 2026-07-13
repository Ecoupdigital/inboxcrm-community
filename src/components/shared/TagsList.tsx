/**
 * Fase 26-06: TagsList
 * Componente generico para exibir e gerenciar tags de um contact OU deal.
 *
 * Uso:
 *   <TagsList contactId={contact.id} />
 *   <TagsList dealId={deal.id} />
 *
 * Props mutuamente exclusivos: passar exatamente um entre contactId / dealId.
 */
import { useMemo, useState } from 'react';
import { Plus, X, Check, Loader2, TagIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { cn } from '@/lib/utils';
import {
  useTagsQuery,
  useContactTags,
  useDealTags,
  useAddTagToContact,
  useRemoveTagFromContact,
  useAddTagToDeal,
  useRemoveTagFromDeal,
  useCreateTag,
} from '@/hooks/useTags';

// Mapa de cor nome -> classes tailwind. Se a cor vier como hex (#rrggbb),
// o componente aplica via style inline.
const NAMED_COLOR_MAP: Record<string, { bg: string; text: string; ring: string }> = {
  blue: { bg: 'bg-blue-500/15', text: 'text-blue-600 dark:text-blue-400', ring: 'ring-blue-500/40' },
  green: { bg: 'bg-green-500/15', text: 'text-green-600 dark:text-green-400', ring: 'ring-green-500/40' },
  red: { bg: 'bg-red-500/15', text: 'text-red-600 dark:text-red-400', ring: 'ring-red-500/40' },
  yellow: { bg: 'bg-yellow-500/15', text: 'text-yellow-700 dark:text-yellow-400', ring: 'ring-yellow-500/40' },
  purple: { bg: 'bg-purple-500/15', text: 'text-purple-600 dark:text-purple-400', ring: 'ring-purple-500/40' },
  pink: { bg: 'bg-pink-500/15', text: 'text-pink-600 dark:text-pink-400', ring: 'ring-pink-500/40' },
  orange: { bg: 'bg-orange-500/15', text: 'text-orange-600 dark:text-orange-400', ring: 'ring-orange-500/40' },
};

export function isHexColor(c?: string | null): boolean {
  return !!c && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(c);
}

export function getTagClasses(color?: string | null) {
  if (!color || isHexColor(color)) {
    // fallback neutro; cor aplicada via style inline no render
    return {
      bg: 'bg-muted',
      text: 'text-foreground',
      ring: 'ring-border',
    };
  }
  return NAMED_COLOR_MAP[color] ?? NAMED_COLOR_MAP.blue;
}

export interface TagsListProps {
  contactId?: string | null;
  dealId?: string | null;
  /** Esconde o botao "+" se true (somente leitura) */
  readOnly?: boolean;
  /** Limite de tags a mostrar inline (resto vira "+N") */
  maxInline?: number;
  className?: string;
  /** Forca layout compacto (badges menores) */
  compact?: boolean;
}

export function TagsList({
  contactId,
  dealId,
  readOnly = false,
  maxInline,
  className,
  compact = false,
}: TagsListProps) {
  if (contactId && dealId) {
    console.warn('[TagsList] contactId e dealId sao mutuamente exclusivos');
  }

  const target: 'contact' | 'deal' | null = contactId ? 'contact' : dealId ? 'deal' : null;

  const contactTagsQuery = useContactTags(target === 'contact' ? contactId : null);
  const dealTagsQuery = useDealTags(target === 'deal' ? dealId : null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const assigned = target === 'contact' ? contactTagsQuery.data ?? [] : dealTagsQuery.data ?? [];
  const isLoading =
    target === 'contact' ? contactTagsQuery.isLoading : dealTagsQuery.isLoading;

  const tagsQuery = useTagsQuery();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const allTags = tagsQuery.data ?? [];

  const addToContact = useAddTagToContact();
  const removeFromContact = useRemoveTagFromContact();
  const addToDeal = useAddTagToDeal();
  const removeFromDeal = useRemoveTagFromDeal();
  const createTagMut = useCreateTag();

  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');

  const assignedIds = useMemo(() => new Set(assigned.map(t => t.id)), [assigned]);

  const available = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base = allTags.filter(t => !assignedIds.has(t.id));
    if (!q) return base;
    return base.filter(t => t.name.toLowerCase().includes(q));
  }, [allTags, assignedIds, search]);

  const exactMatch = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return null;
    return allTags.find(t => t.name.toLowerCase() === q) ?? null;
  }, [allTags, search]);

  const handleAdd = async (tagId: string) => {
    if (target === 'contact' && contactId) {
      await addToContact.mutateAsync({ contactId, tagId });
    } else if (target === 'deal' && dealId) {
      await addToDeal.mutateAsync({ dealId, tagId });
    }
    setSearch('');
    setOpen(false);
  };

  const handleRemove = async (tagId: string) => {
    if (target === 'contact' && contactId) {
      await removeFromContact.mutateAsync({ contactId, tagId });
    } else if (target === 'deal' && dealId) {
      await removeFromDeal.mutateAsync({ dealId, tagId });
    }
  };

  const handleCreateAndAdd = async () => {
    const name = search.trim();
    if (!name) return;
    const newTag = await createTagMut.mutateAsync({
      name,
      color: 'blue',
      description: null,
    });
    if (newTag?.id) {
      await handleAdd(newTag.id);
    }
  };

  const visible = typeof maxInline === 'number' ? assigned.slice(0, maxInline) : assigned;
  const overflow = typeof maxInline === 'number' ? Math.max(0, assigned.length - maxInline) : 0;

  const badgeSize = compact ? 'text-[10px] px-1.5 py-0.5' : 'text-xs px-2 py-0.5';

  return (
    <div className={cn('flex flex-wrap items-center gap-1', className)}>
      {isLoading && assigned.length === 0 && (
        <span className="text-[10px] text-muted-foreground font-mono">carregando tags...</span>
      )}

      {visible.map(tag => {
        const hex = isHexColor(tag.color) ? tag.color : null;
        const cls = getTagClasses(tag.color);
        return (
          <span
            key={tag.id}
            className={cn(
              'inline-flex items-center gap-1 rounded-full border border-border/60',
              badgeSize,
              cls.bg,
              cls.text,
            )}
            style={hex ? { backgroundColor: `${hex}22`, color: hex, borderColor: `${hex}55` } : undefined}
          >
            <span className="truncate max-w-[140px]">{tag.name}</span>
            {!readOnly && (
              <button
                type="button"
                aria-label={`remover tag ${tag.name}`}
                className="opacity-60 hover:opacity-100 focus:opacity-100 transition"
                onClick={(e) => {
                  e.stopPropagation();
                  handleRemove(tag.id);
                }}
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </span>
        );
      })}

      {overflow > 0 && (
        <span className={cn('rounded-full border border-border/60 bg-muted text-muted-foreground', badgeSize)}>
          +{overflow}
        </span>
      )}

      {!readOnly && target && (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className={cn(
                'rounded-full border border-dashed border-border/60 text-muted-foreground hover:text-foreground',
                compact ? 'h-5 px-1.5 text-[10px]' : 'h-6 px-2 text-xs',
              )}
              onClick={(e) => e.stopPropagation()}
              aria-label="adicionar tag"
            >
              <Plus className={cn('mr-1', compact ? 'h-3 w-3' : 'h-3.5 w-3.5')} />
              tag
            </Button>
          </PopoverTrigger>
          <PopoverContent
            className="p-0 w-64"
            align="start"
            onClick={(e) => e.stopPropagation()}
          >
            <Command shouldFilter={false}>
              <CommandInput
                placeholder="Buscar ou criar tag..."
                value={search}
                onValueChange={setSearch}
              />
              <CommandList>
                <CommandEmpty>
                  <div className="py-2 text-sm text-muted-foreground">
                    Nenhuma tag encontrada.
                  </div>
                </CommandEmpty>
                {available.length > 0 && (
                  <CommandGroup heading="Tags existentes">
                    {available.map(tag => {
                      const hex = isHexColor(tag.color) ? tag.color : null;
                      const cls = getTagClasses(tag.color);
                      return (
                        <CommandItem
                          key={tag.id}
                          value={tag.name}
                          onSelect={() => handleAdd(tag.id)}
                          className="flex items-center gap-2"
                        >
                          <span
                            className={cn('inline-block h-2.5 w-2.5 rounded-full', !hex && cls.bg.replace('/15', ''))}
                            style={hex ? { backgroundColor: hex } : undefined}
                          />
                          <span className="flex-1 truncate">{tag.name}</span>
                          <Check className="h-4 w-4 opacity-0" />
                        </CommandItem>
                      );
                    })}
                  </CommandGroup>
                )}
                {search.trim() && !exactMatch && (
                  <CommandGroup heading="Criar nova">
                    <CommandItem
                      value={`__create__${search}`}
                      onSelect={handleCreateAndAdd}
                      className="flex items-center gap-2"
                    >
                      {createTagMut.isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <TagIcon className="h-3.5 w-3.5" />
                      )}
                      <span className="flex-1 truncate">
                        Criar "<span className="font-medium">{search.trim()}</span>"
                      </span>
                    </CommandItem>
                  </CommandGroup>
                )}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}

export default TagsList;

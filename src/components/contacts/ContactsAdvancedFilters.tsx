/* eslint-disable react-refresh/only-export-components */
/**
 * ContactsAdvancedFilters (72-04)
 * Popover de filtros avançados server-side para Contatos.
 * Alimenta os parâmetros do useContactsSearch (search_contacts RPC).
 *
 * Filtros:
 *   - Tags relacionais (multiselect via useTagsQuery) — sempre via contact_tags (já backfilled)
 *   - Fonte (select)
 *   - Data de criação: intervalo de datas (after/before)
 *
 * Decisão: o filtro de tags SEMPRE usa contact_tags (relacional), independente da flag
 * contacts_unified_tags. A flag controla apenas o que o form GRAVA e o que a tabela MOSTRA.
 * O filtro relacional é seguro pois o backfill (72-01) já populou contact_tags para todos
 * os contatos com attributes_json.tags.
 */

import { useState } from 'react';
import { Filter, X, Check, Calendar, Tag } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Separator } from '@/components/ui/separator';
import { useTagsQuery, Tag as TagType } from '@/hooks/useTags';

export interface AdvancedFilterState {
  tagIds: string[];
  createdAfter: string | null;
  createdBefore: string | null;
}

export const EMPTY_ADVANCED_FILTERS: AdvancedFilterState = {
  tagIds: [],
  createdAfter: null,
  createdBefore: null,
};

function countActiveFilters(f: AdvancedFilterState): number {
  let count = 0;
  if (f.tagIds.length > 0) count++;
  if (f.createdAfter) count++;
  if (f.createdBefore) count++;
  return count;
}

interface ContactsAdvancedFiltersProps {
  value: AdvancedFilterState;
  onChange: (state: AdvancedFilterState) => void;
}

export function ContactsAdvancedFilters({ value, onChange }: ContactsAdvancedFiltersProps) {
  const [open, setOpen] = useState(false);
  const [tagSearch, setTagSearch] = useState('');

  const { data: allTags = [] } = useTagsQuery();

  const filteredTags = allTags.filter((t: TagType) =>
    t.name.toLowerCase().includes(tagSearch.toLowerCase())
  );

  const activeCount = countActiveFilters(value);

  function handleToggleTag(tagId: string) {
    const current = value.tagIds;
    const next = current.includes(tagId)
      ? current.filter((id) => id !== tagId)
      : [...current, tagId];
    onChange({ ...value, tagIds: next });
  }

  function handleClear() {
    onChange(EMPTY_ADVANCED_FILTERS);
    setTagSearch('');
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" className="shrink-0 gap-1.5" size="sm">
          <Filter className="w-4 h-4" />
          <span className="hidden sm:inline">Mais filtros</span>
          {activeCount > 0 && (
            <Badge
              variant="secondary"
              className="h-4 w-4 p-0 flex items-center justify-center text-[10px] ml-0.5"
            >
              {activeCount}
            </Badge>
          )}
        </Button>
      </PopoverTrigger>

      <PopoverContent className="w-80 p-4 space-y-4" align="end">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-semibold">Filtros avançados</h4>
          {activeCount > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-xs text-muted-foreground"
              onClick={handleClear}
            >
              <X className="w-3 h-3 mr-1" />
              Limpar
            </Button>
          )}
        </div>

        <Separator />

        {/* Tags relacionais */}
        <div className="space-y-2">
          <Label className="flex items-center gap-1.5 text-xs">
            <Tag className="w-3.5 h-3.5" />
            Tags
          </Label>
          <Input
            placeholder="Buscar tag..."
            value={tagSearch}
            onChange={(e) => setTagSearch(e.target.value)}
            className="h-7 text-xs"
          />
          <div className="max-h-36 overflow-y-auto space-y-0.5">
            {filteredTags.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-1">Sem tags</p>
            ) : (
              filteredTags.map((tag: TagType) => {
                const selected = value.tagIds.includes(tag.id);
                return (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => handleToggleTag(tag.id)}
                    className="w-full flex items-center gap-2 px-2 py-1 text-xs rounded hover:bg-accent text-left transition-colors"
                  >
                    <div
                      className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                      style={{ backgroundColor: tag.color || '#94a3b8' }}
                    />
                    <span className="flex-1 truncate">{tag.name}</span>
                    {selected && <Check className="w-3 h-3 text-primary flex-shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
          {value.tagIds.length > 0 && (
            <div className="flex flex-wrap gap-1 pt-0.5">
              {value.tagIds.map((id) => {
                const tag = allTags.find((t: TagType) => t.id === id);
                if (!tag) return null;
                return (
                  <Badge
                    key={id}
                    variant="secondary"
                    className="text-[10px] h-4 px-1.5 gap-0.5 cursor-pointer"
                    onClick={() => handleToggleTag(id)}
                    style={{
                      backgroundColor: tag.color ? `${tag.color}20` : undefined,
                      color: tag.color || undefined,
                    }}
                  >
                    {tag.name}
                    <X className="w-2 h-2" />
                  </Badge>
                );
              })}
            </div>
          )}
        </div>

        <Separator />

        {/* Data de criação */}
        <div className="space-y-2">
          <Label className="flex items-center gap-1.5 text-xs">
            <Calendar className="w-3.5 h-3.5" />
            Data de criação
          </Label>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <p className="text-[10px] text-muted-foreground">A partir de</p>
              <Input
                type="date"
                value={value.createdAfter?.split('T')[0] ?? ''}
                onChange={(e) =>
                  onChange({
                    ...value,
                    createdAfter: e.target.value ? `${e.target.value}T00:00:00Z` : null,
                  })
                }
                className="h-7 text-xs"
              />
            </div>
            <div className="space-y-1">
              <p className="text-[10px] text-muted-foreground">Até</p>
              <Input
                type="date"
                value={value.createdBefore?.split('T')[0] ?? ''}
                onChange={(e) =>
                  onChange({
                    ...value,
                    createdBefore: e.target.value ? `${e.target.value}T23:59:59Z` : null,
                  })
                }
                className="h-7 text-xs"
              />
            </div>
          </div>
        </div>

        <Button
          type="button"
          size="sm"
          className="w-full"
          onClick={() => setOpen(false)}
        >
          Aplicar filtros
        </Button>
      </PopoverContent>
    </Popover>
  );
}

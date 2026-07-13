import { useState, useMemo } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Tag as TagIcon, X } from 'lucide-react';
import { useTagsQuery, type Tag } from '@/hooks/useTags';
import { isHexColor, getTagClasses } from '@/components/shared/TagsList';
import { InputWithVariables } from './InputWithVariables';
import type { PayloadVariable } from '@/lib/automation/flattenPayload';
import type { UpstreamOutput } from '@/lib/automation/nodeOutputs';
import type { CustomField } from '@/hooks/useCustomFields';

// Fase 107-01: seletor de NOMES de tag pras superfícies do editor. Emite
// nomes, nunca ids (executor/dispatcher consomem nome). Single preserva
// valor livre e {{...}} via InputWithVariables (spec 104-03b depende do
// input interno receber {...rest}).

function tagBadgeVisual(color?: string | null): { className: string; style?: React.CSSProperties } {
  if (isHexColor(color)) {
    return { className: '', style: { backgroundColor: `${color}25`, borderColor: `${color}60`, color: color as string } };
  }
  const c = getTagClasses(color);
  return { className: `${c.bg} ${c.text}` };
}

interface TagNameSelectProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> {
  value?: string;
  onChange: (name: string) => void;
  allowVariables?: boolean;
  webhookVariables?: PayloadVariable[];
  upstreamVariables?: UpstreamOutput[];
  customFields?: CustomField[];
}

export function TagNameSelect({
  value = '',
  onChange,
  allowVariables,
  webhookVariables,
  upstreamVariables,
  customFields,
  ...rest
}: TagNameSelectProps) {
  const { data: tags = [], isLoading } = useTagsQuery();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const filtered = useMemo(
    () => tags.filter((t) => t.name.toLowerCase().includes(query.toLowerCase())),
    [tags, query]
  );

  const trimmedQuery = query.trim();
  const hasExactMatchForQuery = trimmedQuery
    ? tags.some((t) => t.name === trimmedQuery)
    : true;

  const matchedTag: Tag | undefined = value ? tags.find((t) => t.name === value) : undefined;

  const selectTag = (name: string) => {
    onChange(name);
    setOpen(false);
    setQuery('');
  };

  const handlePlainInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    onChange(e.target.value);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <div className="flex-1">
          {allowVariables ? (
            <InputWithVariables
              value={value}
              onChange={handlePlainInputChange}
              webhookVariables={webhookVariables}
              upstreamVariables={upstreamVariables}
              customFields={customFields}
              {...rest}
            />
          ) : (
            <Input value={value} onChange={handlePlainInputChange} {...rest} />
          )}
        </div>
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="escolher tag existente"
            >
              <TagIcon className="h-4 w-4" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-64 p-0" align="end">
            <Command shouldFilter={false}>
              <CommandInput placeholder="Buscar tag..." value={query} onValueChange={setQuery} />
              <CommandList>
                <CommandEmpty>
                  {isLoading ? 'Carregando...' : 'Nenhuma tag encontrada.'}
                </CommandEmpty>
                <CommandGroup>
                  {trimmedQuery && !hasExactMatchForQuery && (
                    <CommandItem value={`__free__${trimmedQuery}`} onSelect={() => selectTag(trimmedQuery)}>
                      <span className="truncate">Usar "{trimmedQuery}"</span>
                    </CommandItem>
                  )}
                  {filtered.map((tag) => {
                    const visual = tagBadgeVisual(tag.color);
                    return (
                      <CommandItem key={tag.id} value={tag.name} onSelect={() => selectTag(tag.name)}>
                        <Badge variant="outline" className={visual.className} style={visual.style}>
                          {tag.name}
                        </Badge>
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      </div>
      {matchedTag && (
        <Badge
          data-testid="tag-name-matched"
          variant="outline"
          className={tagBadgeVisual(matchedTag.color).className}
          style={tagBadgeVisual(matchedTag.color).style}
        >
          {matchedTag.name}
        </Badge>
      )}
    </div>
  );
}

interface TagNameMultiSelectProps {
  value: string[];
  onChange: (names: string[]) => void;
  placeholder?: string;
  id?: string;
}

export function TagNameMultiSelect({
  value = [],
  onChange,
  placeholder = 'Selecionar tags...',
  id,
}: TagNameMultiSelectProps) {
  const { data: tags = [], isLoading } = useTagsQuery();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const trimmedQuery = query.trim();
  const hasExactMatchForQuery = trimmedQuery ? tags.some((t) => t.name === trimmedQuery) : true;

  const toggle = (name: string) => {
    const next = value.includes(name) ? value.filter((n) => n !== name) : [...value, name];
    onChange(next);
  };

  const addFree = () => {
    if (!trimmedQuery || hasExactMatchForQuery || value.includes(trimmedQuery)) return;
    onChange([...value, trimmedQuery]);
    setQuery('');
  };

  const remove = (name: string) => {
    onChange(value.filter((n) => n !== name));
  };

  const badgeForName = (name: string) => {
    const tag: Tag | undefined = tags.find((t) => t.name === name);
    return tag ? tagBadgeVisual(tag.color) : null;
  };

  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-2 p-2 border rounded-md bg-muted/50">
          {value.map((name) => {
            const visual = badgeForName(name);
            return (
              <Badge
                key={name}
                variant={visual ? 'outline' : 'secondary'}
                className={visual ? `gap-1 ${visual.className}` : 'gap-1'}
                style={visual?.style}
              >
                {name}
                <button
                  type="button"
                  aria-label={`Remover tag ${name}`}
                  onClick={() => remove(name)}
                  className="ml-1 hover:bg-destructive/20 rounded-full p-0.5"
                >
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            );
          })}
        </div>
      )}

      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className="w-full justify-start text-left font-normal"
          >
            {value.length > 0 ? `${value.length} tag(s) selecionada(s)` : placeholder}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-full p-0" align="start">
          <Command shouldFilter={false}>
            <CommandInput placeholder="Buscar tag..." value={query} onValueChange={setQuery} />
            <CommandList>
              <CommandEmpty>
                {isLoading ? 'Carregando...' : 'Nenhuma tag encontrada.'}
              </CommandEmpty>
              <CommandGroup>
                {trimmedQuery && !hasExactMatchForQuery && !value.includes(trimmedQuery) && (
                  <CommandItem value={`__free__${trimmedQuery}`} onSelect={addFree}>
                    <span className="truncate">Adicionar "{trimmedQuery}"</span>
                  </CommandItem>
                )}
                {tags
                  .filter((t) => t.name.toLowerCase().includes(query.toLowerCase()))
                  .map((tag) => {
                    const isSelected = value.includes(tag.name);
                    return (
                      <CommandItem key={tag.id} value={tag.name} onSelect={() => toggle(tag.name)}>
                        <div className="flex items-center gap-2 w-full">
                          <div className={`w-4 h-4 border rounded-sm flex items-center justify-center ${
                            isSelected ? 'bg-primary border-primary' : 'border-muted-foreground'
                          }`}>
                            {isSelected && (
                              <svg
                                className="w-3 h-3 text-primary-foreground"
                                fill="none"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth="2"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                              >
                                <polyline points="20 6 9 17 4 12"></polyline>
                              </svg>
                            )}
                          </div>
                          <span className="flex-1 truncate">{tag.name}</span>
                        </div>
                      </CommandItem>
                    );
                  })}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}

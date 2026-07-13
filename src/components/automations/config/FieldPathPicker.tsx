import { useMemo, useState } from 'react';
import { Check, ChevronsUpDown, PencilLine } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import type { FieldGroup } from '@/lib/automation/fieldCatalog';

interface FieldPathPickerProps {
  value: string;
  onChange: (value: string) => void;
  groups: FieldGroup[];
  /** Texto no botão quando nada está selecionado */
  placeholder?: string;
  /** Permite digitar um caminho manual (campos aninhados) — default true */
  allowManual?: boolean;
  /** Campos da lista ainda carregando (ex: custom fields da org) */
  loading?: boolean;
  disabled?: boolean;
  'data-testid'?: string;
}

export function FieldPathPicker({
  value,
  onChange,
  groups,
  placeholder = 'Selecione o campo',
  allowManual = true,
  loading = false,
  disabled = false,
  'data-testid': testId,
}: FieldPathPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const allOptions = useMemo(() => groups.flatMap((g) => g.options), [groups]);
  const selected = useMemo(() => allOptions.find((o) => o.value === value), [allOptions, value]);

  const trimmedQuery = query.trim();
  const queryIsKnownOption = allOptions.some((o) => o.value === trimmedQuery);
  const showManualAction = allowManual && trimmedQuery.length > 0 && !queryIsKnownOption;

  const filterOptions = (options: FieldGroup['options']) => {
    if (!trimmedQuery) return options;
    const q = trimmedQuery.toLowerCase();
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        o.value.toLowerCase().includes(q) ||
        (o.description?.toLowerCase().includes(q) ?? false)
    );
  };

  const visibleGroups = groups
    .map((g) => ({ ...g, options: filterOptions(g.options) }))
    .filter((g) => g.options.length > 0);

  const commit = (next: string) => {
    onChange(next);
    setQuery('');
    setOpen(false);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setQuery('');
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          data-testid={testId}
          className="w-full justify-between font-normal"
        >
          {value ? (
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate">{selected?.label ?? value}</span>
              {!selected && (
                <span className="shrink-0 rounded bg-muted px-1 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                  manual
                </span>
              )}
            </span>
          ) : (
            <span className="text-muted-foreground">{placeholder}</span>
          )}
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[var(--radix-popover-trigger-width)] min-w-[18rem] p-0"
        align="start"
      >
        <Command shouldFilter={false}>
          <CommandInput
            placeholder={allowManual ? 'Buscar ou digitar caminho...' : 'Buscar campo...'}
            value={query}
            onValueChange={setQuery}
          />
          <CommandList>
            {loading && (
              <div className="px-3 py-2 text-xs text-muted-foreground">Carregando campos...</div>
            )}
            {visibleGroups.length === 0 && !showManualAction && !loading && (
              <CommandEmpty>Nenhum campo encontrado.</CommandEmpty>
            )}
            {visibleGroups.map((group) => (
              <CommandGroup key={group.category} heading={group.category}>
                {group.options.map((option) => (
                  <CommandItem
                    key={option.value}
                    value={option.value}
                    onSelect={() => commit(option.value)}
                  >
                    <Check
                      className={cn(
                        'mr-2 h-4 w-4 shrink-0',
                        value === option.value ? 'opacity-100' : 'opacity-0'
                      )}
                    />
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate font-medium">{option.label}</span>
                      <span className="truncate font-mono text-[11px] text-muted-foreground">
                        {option.value}
                      </span>
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
            {showManualAction && (
              <CommandGroup heading="Manual">
                <CommandItem value={`__manual__${trimmedQuery}`} onSelect={() => commit(trimmedQuery)}>
                  <PencilLine className="mr-2 h-4 w-4 shrink-0" />
                  <span className="truncate">
                    Usar <span className="font-mono">{trimmedQuery}</span>
                  </span>
                </CommandItem>
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

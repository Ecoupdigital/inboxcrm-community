import { useState, useEffect } from "react";
import { Check, ChevronsUpDown, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";

interface DealResult {
  id: string;
  title: string | null;
}

interface DealComboboxProps {
  value: string;
  onChange: (dealId: string) => void;
  orgId: string;
  disabled?: boolean;
  /** Label da negociação já selecionada — evita refetch apenas para exibir o título */
  selectedLabel?: string;
}

export function DealCombobox({
  value,
  onChange,
  orgId,
  disabled = false,
  selectedLabel,
}: DealComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<DealResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);

  const debouncedQuery = useDebouncedValue(query, 200);

  useEffect(() => {
    if (!open || !orgId) return;

    let cancelled = false;
    setSearchLoading(true);

    const fetchDeals = async () => {
      try {
        let qb = supabase
          .from("deals_crmecoup")
          .select("id, title")
          .eq("org_id", orgId)
          .range(0, 19);

        if (debouncedQuery.trim()) {
          // Mesmo escaping do ContactCombobox (RV-002): neutraliza chars do PostgREST.
          const safe = debouncedQuery.trim().replace(/[,()*\\]/g, " ");
          qb = qb.ilike("title", `%${safe}%`).order("title", { ascending: true });
        } else {
          qb = qb.order("created_at", { ascending: false });
        }

        const { data, error } = await qb;
        if (error) throw error;
        if (!cancelled) setResults((data ?? []) as DealResult[]);
      } catch (err) {
        console.error("[DealCombobox] search error:", err);
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setSearchLoading(false);
      }
    };

    fetchDeals();
    return () => { cancelled = true; };
  }, [debouncedQuery, open, orgId]);

  const displayLabel = (id: string): string => {
    if (id === value && selectedLabel) return selectedLabel;
    const found = results.find(r => r.id === id);
    if (found) return found.title || id.slice(0, 8);
    if (id) return id.slice(0, 8);
    return "Selecione uma negociacao";
  };

  const handleSelect = (dealId: string) => {
    onChange(dealId);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          data-testid="deal-combobox"
          className="w-full justify-between font-normal"
        >
          <span className="truncate">
            {value ? displayLabel(value) : "Selecione uma negociacao"}
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-full p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput
            placeholder="Buscar negociacao..."
            value={query}
            onValueChange={setQuery}
          />
          <CommandList>
            {searchLoading ? (
              <div className="flex items-center justify-center py-4 text-muted-foreground">
                <Loader2 className="w-4 h-4 animate-spin mr-2" />
                <span className="text-sm">Buscando...</span>
              </div>
            ) : (
              <>
                <CommandEmpty>Nenhuma negociacao encontrada.</CommandEmpty>
                <CommandGroup>
                  {results.map(deal => (
                    <CommandItem
                      key={deal.id}
                      value={deal.id}
                      onSelect={() => handleSelect(deal.id)}
                    >
                      <Check
                        className={cn(
                          "mr-2 h-4 w-4 shrink-0",
                          value === deal.id ? "opacity-100" : "opacity-0"
                        )}
                      />
                      <span className="font-medium truncate">
                        {deal.title || `Negociacao ${deal.id.slice(0, 8)}`}
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

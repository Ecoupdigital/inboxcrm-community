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

interface ContactResult {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
}

interface ContactComboboxProps {
  value: string;
  onChange: (contactId: string) => void;
  orgId: string;
  disabled?: boolean;
  /** Label do contato já selecionado — evita refetch apenas para exibir o nome */
  selectedLabel?: string;
}

export function ContactCombobox({
  value,
  onChange,
  orgId,
  disabled = false,
  selectedLabel,
}: ContactComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ContactResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);

  const debouncedQuery = useDebouncedValue(query, 200);

  useEffect(() => {
    if (!open || !orgId) return;

    let cancelled = false;
    setSearchLoading(true);

    const fetchContacts = async () => {
      try {
        let qb = supabase
          .from("contacts_crmecoup")
          .select("id, name, email, phone")
          .eq("org_id", orgId)
          .range(0, 19);

        if (debouncedQuery.trim()) {
          // RV-002: escapar chars significativos do PostgREST .or()/ilike (,()* e \) pra evitar
          // quebra do filtro / injeção. RLS + .eq('org_id') já contêm vazamento; isto blinda o parsing.
          const safe = debouncedQuery.trim().replace(/[,()*\\]/g, " ");
          const q = `%${safe}%`;
          qb = qb.or(`name.ilike.${q},email.ilike.${q},phone.ilike.${q}`);
          qb = qb.order("name", { ascending: true });
        } else {
          qb = qb.order("created_at", { ascending: false });
        }

        const { data, error } = await qb;
        if (error) throw error;
        if (!cancelled) setResults(data ?? []);
      } catch (err) {
        console.error("[ContactCombobox] search error:", err);
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setSearchLoading(false);
      }
    };

    fetchContacts();
    return () => { cancelled = true; };
  }, [debouncedQuery, open, orgId]);

  const displayLabel = (id: string): string => {
    if (id === value && selectedLabel) return selectedLabel;
    const found = results.find(r => r.id === id);
    if (found) return found.name || found.email || found.phone || id.slice(0, 8);
    if (id === value && selectedLabel) return selectedLabel;
    if (id) return id.slice(0, 8);
    return "Selecione um contato";
  };

  const handleSelect = (contactId: string) => {
    onChange(contactId);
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
          data-testid="contact-combobox"
          className="w-full justify-between font-normal"
        >
          <span className="truncate">
            {value ? displayLabel(value) : "Selecione um contato"}
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-full p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput
            placeholder="Buscar contato..."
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
                <CommandEmpty>Nenhum contato encontrado.</CommandEmpty>
                <CommandGroup>
                  {results.map(contact => (
                    <CommandItem
                      key={contact.id}
                      value={contact.id}
                      onSelect={() => handleSelect(contact.id)}
                    >
                      <Check
                        className={cn(
                          "mr-2 h-4 w-4 shrink-0",
                          value === contact.id ? "opacity-100" : "opacity-0"
                        )}
                      />
                      <div className="flex flex-col min-w-0">
                        <span className="font-medium truncate">
                          {contact.name || contact.email || contact.phone || `Contato ${contact.id.slice(0, 8)}`}
                        </span>
                        {(contact.email || contact.phone) && (
                          <span className="text-xs text-muted-foreground truncate">
                            {contact.email || contact.phone}
                          </span>
                        )}
                      </div>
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

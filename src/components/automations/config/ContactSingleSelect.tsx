import { useState, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Check, ChevronsUpDown, User, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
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

export interface SimpleContact {
  id: string;
  name: string | null;
  phone?: string | null;
  email?: string | null;
}

interface ContactSingleSelectProps {
  value: SimpleContact | null;
  onChange: (contact: SimpleContact | null) => void;
  placeholder?: string;
}

/**
 * Fase 74-02: seletor de UM contato real (UUID) para o dry-run server-side.
 * Tipado de verdade (sem @ts-nocheck) — a lição da onda 3 foi que @ts-nocheck
 * mascarou um crash de runtime.
 */
export function ContactSingleSelect({
  value,
  onChange,
  placeholder = 'Selecione um contato real...',
}: ContactSingleSelectProps) {
  const [open, setOpen] = useState(false);
  const [contacts, setContacts] = useState<SimpleContact[]>([]);
  const [loading, setLoading] = useState(false);
  // BUG-04 (multi-tenant): RLS de contacts_crmecoup é permissiva (user_has_org_access);
  // sem .eq('org_id') este picker vaza contatos de outras orgs do usuário multi-org.
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;

  const loadContacts = useCallback(async (search?: string) => {
    if (!orgId) {
      setContacts([]);
      return;
    }
    setLoading(true);
    try {
      let query = supabase
        .from('contacts_crmecoup')
        .select('id, name, phone, email')
        .eq('org_id', orgId)
        .order('name')
        .limit(50);

      if (search && search.length >= 2) {
        // Escapa chars do PostgREST .or()/ilike (,()* e \) p/ evitar quebra/manipulação do filtro (RV-002).
        const safe = search.replace(/[,()*\\]/g, ' ');
        query = query.or(
          `name.ilike.%${safe}%,phone.ilike.%${safe}%,email.ilike.%${safe}%`,
        );
      }

      const { data, error } = await query;
      if (error) throw error;
      setContacts((data as SimpleContact[]) || []);
    } catch (err) {
      console.error('Error loading contacts:', err);
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    if (open) loadContacts();
  }, [open, loadContacts]);

  const label = value
    ? value.name || value.phone || value.email || value.id
    : placeholder;

  return (
    <div className="flex items-center gap-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className="flex-1 justify-between font-normal"
          >
            <span className="flex items-center gap-2 truncate">
              <User className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="truncate">{label}</span>
            </span>
            <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
          <Command shouldFilter={false}>
            <CommandInput
              placeholder="Buscar por nome, telefone ou email..."
              onValueChange={(v) => loadContacts(v)}
            />
            <CommandList>
              <CommandEmpty>
                {loading ? 'Carregando...' : 'Nenhum contato encontrado.'}
              </CommandEmpty>
              <CommandGroup>
                {contacts.map((c) => (
                  <CommandItem
                    key={c.id}
                    value={c.id}
                    onSelect={() => {
                      onChange(c);
                      setOpen(false);
                    }}
                  >
                    <Check
                      className={
                        'mr-2 h-4 w-4 ' +
                        (value?.id === c.id ? 'opacity-100' : 'opacity-0')
                      }
                    />
                    <div className="flex flex-col">
                      <span className="text-sm">{c.name || '(sem nome)'}</span>
                      <span className="text-xs text-muted-foreground">
                        {c.phone || c.email || c.id}
                      </span>
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {value && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-9 w-9 shrink-0"
          onClick={() => onChange(null)}
          aria-label="Limpar contato"
        >
          <X className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
}

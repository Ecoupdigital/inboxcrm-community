import { useState, useEffect } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { X, Search, User } from 'lucide-react';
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

interface Contact {
  id: string;
  name: string;
  phone?: string;
  email?: string;
}

interface ContactMultiSelectProps {
  value: string[]; // Array de contact IDs
  onChange: (contactIds: string[]) => void;
  placeholder?: string;
}

export function ContactMultiSelect({
  value = [],
  onChange,
  placeholder = 'Selecione contatos...',
}: ContactMultiSelectProps) {
  const [open, setOpen] = useState(false);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [selectedContacts, setSelectedContacts] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  // BUG-04 (multi-tenant): RLS de contacts_crmecoup é permissiva (user_has_org_access),
  // então sem .eq('org_id') este picker vaza contatos de OUTRAS orgs do usuário multi-org.
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;

  // Carregar contatos (recarrega quando a org fica disponível/muda)
  useEffect(() => {
    loadContacts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId]);

  // Carregar detalhes dos contatos selecionados
  useEffect(() => {
    if (value.length > 0) {
      loadSelectedContacts(value);
    } else {
      setSelectedContacts([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, orgId]);

  const loadContacts = async (search?: string) => {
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
        .order('name');

      if (search && search.length >= 2) {
        // Escapa chars do PostgREST .or()/ilike (,()* e \) p/ evitar quebra/manipulação do filtro (RV-002).
        const safe = search.replace(/[,()*\\]/g, ' ');
        query = query.or(`name.ilike.%${safe}%,phone.ilike.%${safe}%,email.ilike.%${safe}%`);
      }

      const { data, error } = await query;

      if (error) throw error;
      setContacts((data || []) as unknown as Contact[]);
    } catch (error) {
      console.error('Error loading contacts:', error);
    } finally {
      setLoading(false);
    }
  };

  const loadSelectedContacts = async (contactIds: string[]) => {
    if (!orgId) return;
    try {
      const { data, error } = await supabase
        .from('contacts_crmecoup')
        .select('id, name, phone, email')
        .eq('org_id', orgId)
        .in('id', contactIds);

      if (error) throw error;
      setSelectedContacts((data || []) as unknown as Contact[]);
    } catch (error) {
      console.error('Error loading selected contacts:', error);
    }
  };

  const handleSearch = (search: string) => {
    setSearchQuery(search);
    if (search.length >= 2) {
      loadContacts(search);
    } else if (search.length === 0) {
      loadContacts();
    }
  };

  const handleSelect = (contact: Contact) => {
    const newValue = value.includes(contact.id)
      ? value.filter(id => id !== contact.id)
      : [...value, contact.id];

    onChange(newValue);
  };

  const handleRemove = (contactId: string) => {
    onChange(value.filter(id => id !== contactId));
  };

  return (
    <div className="space-y-2">
      {/* Contatos selecionados */}
      {selectedContacts.length > 0 && (
        <div className="flex flex-wrap gap-2 p-2 border rounded-md bg-muted/50">
          {selectedContacts.map((contact) => (
            <Badge key={contact.id} variant="secondary" className="gap-1">
              <User className="h-3 w-3" />
              {contact.name}
              <button
                type="button"
                onClick={() => handleRemove(contact.id)}
                className="ml-1 hover:bg-destructive/20 rounded-full p-0.5"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
        </div>
      )}

      {/* Popover de seleção */}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className="w-full justify-start text-left font-normal"
          >
            <Search className="mr-2 h-4 w-4 shrink-0 opacity-50" />
            {selectedContacts.length > 0
              ? `${selectedContacts.length} contato(s) selecionado(s)`
              : placeholder}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-full p-0" align="start">
          <Command>
            <CommandInput
              placeholder="Buscar contato..."
              value={searchQuery}
              onValueChange={handleSearch}
            />
            <CommandList>
              <CommandEmpty>
                {loading ? 'Carregando...' : 'Nenhum contato encontrado.'}
              </CommandEmpty>
              <CommandGroup>
                {contacts.map((contact) => {
                  const isSelected = value.includes(contact.id);
                  return (
                    <CommandItem
                      key={contact.id}
                      value={contact.id}
                      onSelect={() => handleSelect(contact)}
                    >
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
                        <div className="flex-1">
                          <div className="font-medium">{contact.name}</div>
                          <div className="text-sm text-muted-foreground">
                            {contact.phone || contact.email}
                          </div>
                        </div>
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

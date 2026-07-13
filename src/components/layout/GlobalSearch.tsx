import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList,
} from '@/components/ui/command';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { User, Briefcase, FileText } from 'lucide-react';

interface SearchHit {
  id: string;
  label: string;
  sublabel?: string;
  group: 'Contatos' | 'Negócios' | 'Respostas rápidas';
  href: string;
}

/**
 * Fase 76-02: busca global Cmd+K (Ctrl+K). Command palette cross-entidade
 * (contatos, negócios, templates), navega ao selecionar. RLS filtra por org.
 */
export function GlobalSearch() {
  const navigate = useNavigate();
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const debounced = useDebouncedValue(term, 250);

  // Atalho global Cmd+K / Ctrl+K
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const runSearch = useCallback(async (q: string) => {
    if (!orgId || q.trim().length < 2) {
      setHits([]);
      return;
    }
    // Escapa chars do PostgREST .or()/ilike (,()* e \) p/ evitar quebra/manipulação do filtro (RV-002).
    const safe = q.replace(/[,()*\\]/g, ' ');
    const like = `%${safe}%`;
    const [contacts, deals, templates] = await Promise.all([
      supabase.from('contacts_crmecoup').select('id, name, phone').eq('org_id', orgId)
        .or(`name.ilike.${like},phone.ilike.${like}`).limit(5),
      supabase.from('deals_crmecoup').select('id, title').eq('org_id', orgId)
        .ilike('title', like).limit(5),
      supabase.from('message_templates_crmecoup').select('id, name').eq('org_id', orgId)
        .ilike('name', like).limit(5),
    ]);
    const out: SearchHit[] = [];
    for (const c of contacts.data ?? []) {
      out.push({ id: c.id, label: c.name || c.phone || c.id, sublabel: c.phone ?? undefined, group: 'Contatos', href: `/app/contacts?id=${c.id}` });
    }
    for (const d of deals.data ?? []) {
      out.push({ id: d.id, label: d.title || d.id, group: 'Negócios', href: `/app/crm?deal=${d.id}` });
    }
    for (const t of templates.data ?? []) {
      out.push({ id: t.id, label: t.name, group: 'Respostas rápidas', href: `/app/message-templates` });
    }
    setHits(out);
  }, [orgId]);

  useEffect(() => {
    runSearch(debounced);
  }, [debounced, runSearch]);

  const go = (href: string) => {
    setOpen(false);
    setTerm('');
    navigate(href);
  };

  const groups: SearchHit['group'][] = ['Contatos', 'Negócios', 'Respostas rápidas'];
  const iconFor = (g: SearchHit['group']) =>
    g === 'Contatos' ? User : g === 'Negócios' ? Briefcase : FileText;

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder="Buscar contatos, negócios, templates... (Ctrl+K)" value={term} onValueChange={setTerm} />
      <CommandList>
        <CommandEmpty>{term.length < 2 ? 'Digite ao menos 2 caracteres.' : 'Nenhum resultado.'}</CommandEmpty>
        {groups.map((g) => {
          const items = hits.filter((h) => h.group === g);
          if (items.length === 0) return null;
          const Icon = iconFor(g);
          return (
            <CommandGroup key={g} heading={g}>
              {items.map((h) => (
                <CommandItem key={`${g}-${h.id}`} value={`${g}-${h.label}-${h.id}`} onSelect={() => go(h.href)}>
                  <Icon className="mr-2 h-4 w-4 text-muted-foreground" />
                  <div className="flex flex-col">
                    <span className="text-sm">{h.label}</span>
                    {h.sublabel && <span className="text-xs text-muted-foreground">{h.sublabel}</span>}
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          );
        })}
      </CommandList>
    </CommandDialog>
  );
}

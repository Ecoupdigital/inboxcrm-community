/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useToast } from '@/hooks/use-toast';

export interface List {
  id: string;
  org_id: string;
  name: string;
  description: string | null;
  created_at: string;
}

export type ListInsert = Omit<List, 'id' | 'org_id' | 'created_at'>;
export type ListUpdate = Partial<ListInsert>;

export function useLists() {
  const [lists, setLists] = useState<List[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { currentOrganization } = useOrganizationContext();
  const { toast } = useToast();

  const orgId = currentOrganization?.id ?? null;

  const fetchLists = useCallback(async () => {
    if (!orgId) { setLists([]); setLoading(false); return; }
    try {
      setLoading(true);
      setError(null);
      const { data, error: err } = await (supabase as any)
        .from('lists_crmecoup')
        .select('id, org_id, name, description, created_at')
        .eq('org_id', orgId)
        .order('created_at', { ascending: false });
      if (err) throw err;
      setLists(data ?? []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao carregar listas';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => { fetchLists(); }, [fetchLists]);

  const createList = async (payload: ListInsert) => {
    try {
      const { data, error: err } = await (supabase as any)
        .from('lists_crmecoup')
        .insert({ ...payload, org_id: orgId })
        .select()
        .single();
      if (err) throw err;
      setLists(prev => [data, ...prev]);
      toast({ title: 'Lista criada', description: `"${data.name}" foi criada com sucesso.` });
      return data as List;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao criar lista';
      toast({ title: 'Erro', description: msg, variant: 'destructive' });
      throw err;
    }
  };

  const updateList = async (id: string, payload: ListUpdate) => {
    try {
      const { data, error: err } = await (supabase as any)
        .from('lists_crmecoup')
        .update(payload)
        .eq('id', id)
        .eq('org_id', orgId)
        .select()
        .single();
      if (err) throw err;
      setLists(prev => prev.map(l => (l.id === id ? { ...l, ...data } : l)));
      toast({ title: 'Lista atualizada', description: `"${data.name}" foi atualizada.` });
      return data as List;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao atualizar lista';
      toast({ title: 'Erro', description: msg, variant: 'destructive' });
      throw err;
    }
  };

  const deleteList = async (id: string) => {
    try {
      const { error: err } = await (supabase as any)
        .from('lists_crmecoup')
        .delete()
        .eq('id', id)
        .eq('org_id', orgId);
      if (err) throw err;
      setLists(prev => prev.filter(l => l.id !== id));
      toast({ title: 'Lista removida', description: 'A lista foi removida com sucesso.' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao remover lista';
      toast({ title: 'Erro', description: msg, variant: 'destructive' });
      throw err;
    }
  };

  return { lists, loading, error, fetchLists, createList, updateList, deleteList };
}

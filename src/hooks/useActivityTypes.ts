/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useToast } from '@/hooks/use-toast';

export interface ActivityType {
  id: string;
  org_id: string;
  name: string;
  icon: string;
  color: string;
  created_at: string;
}

export type ActivityTypeInsert = Omit<ActivityType, 'id' | 'org_id' | 'created_at'>;
export type ActivityTypeUpdate = Partial<ActivityTypeInsert>;

export function useActivityTypes() {
  const [activityTypes, setActivityTypes] = useState<ActivityType[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { currentOrganization } = useOrganizationContext();
  const { toast } = useToast();

  const orgId = currentOrganization?.id ?? null;

  const fetchActivityTypes = useCallback(async () => {
    if (!orgId) { setActivityTypes([]); setLoading(false); return; }
    try {
      setLoading(true);
      setError(null);
      const { data, error: err } = await (supabase as any)
        .from('activity_types_crmecoup')
        .select('id, org_id, name, icon, color, created_at')
        .eq('org_id', orgId)
        .order('created_at', { ascending: false });
      if (err) throw err;
      setActivityTypes(data ?? []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao carregar tipos de atividade';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => { fetchActivityTypes(); }, [fetchActivityTypes]);

  const createActivityType = async (payload: ActivityTypeInsert) => {
    try {
      const { data, error: err } = await (supabase as any)
        .from('activity_types_crmecoup')
        .insert({ ...payload, org_id: orgId })
        .select()
        .single();
      if (err) throw err;
      setActivityTypes(prev => [data, ...prev]);
      toast({ title: 'Tipo de atividade criado', description: `"${data.name}" foi criado com sucesso.` });
      return data as ActivityType;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao criar tipo de atividade';
      toast({ title: 'Erro', description: msg, variant: 'destructive' });
      throw err;
    }
  };

  const updateActivityType = async (id: string, payload: ActivityTypeUpdate) => {
    try {
      const { data, error: err } = await (supabase as any)
        .from('activity_types_crmecoup')
        .update(payload)
        .eq('id', id)
        .eq('org_id', orgId)
        .select()
        .single();
      if (err) throw err;
      setActivityTypes(prev => prev.map(a => (a.id === id ? { ...a, ...data } : a)));
      toast({ title: 'Tipo atualizado', description: `"${data.name}" foi atualizado.` });
      return data as ActivityType;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao atualizar tipo de atividade';
      toast({ title: 'Erro', description: msg, variant: 'destructive' });
      throw err;
    }
  };

  const deleteActivityType = async (id: string) => {
    try {
      const { error: err } = await (supabase as any)
        .from('activity_types_crmecoup')
        .delete()
        .eq('id', id)
        .eq('org_id', orgId);
      if (err) throw err;
      setActivityTypes(prev => prev.filter(a => a.id !== id));
      toast({ title: 'Tipo removido', description: 'O tipo de atividade foi removido com sucesso.' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao remover tipo de atividade';
      toast({ title: 'Erro', description: msg, variant: 'destructive' });
      throw err;
    }
  };

  return { activityTypes, loading, error, fetchActivityTypes, createActivityType, updateActivityType, deleteActivityType };
}

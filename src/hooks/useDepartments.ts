/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useToast } from '@/hooks/use-toast';

export interface Department {
  id: string;
  org_id: string;
  name: string;
  created_at: string;
}

export type DepartmentInsert = Omit<Department, 'id' | 'org_id' | 'created_at'>;
export type DepartmentUpdate = Partial<DepartmentInsert>;

export function useDepartments() {
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { currentOrganization } = useOrganizationContext();
  const { toast } = useToast();

  const orgId = currentOrganization?.id ?? null;

  const fetchDepartments = useCallback(async () => {
    if (!orgId) { setDepartments([]); setLoading(false); return; }
    try {
      setLoading(true);
      setError(null);
      const { data, error: err } = await (supabase as any)
        .from('departments_crmecoup')
        .select('id, org_id, name, created_at')
        .eq('org_id', orgId)
        .order('created_at', { ascending: false });
      if (err) throw err;
      setDepartments(data ?? []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao carregar departamentos';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => { fetchDepartments(); }, [fetchDepartments]);

  const createDepartment = async (payload: DepartmentInsert) => {
    try {
      const { data, error: err } = await (supabase as any)
        .from('departments_crmecoup')
        .insert({ ...payload, org_id: orgId })
        .select()
        .single();
      if (err) throw err;
      setDepartments(prev => [data, ...prev]);
      toast({ title: 'Departamento criado', description: `"${data.name}" foi criado com sucesso.` });
      return data as Department;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao criar departamento';
      toast({ title: 'Erro', description: msg, variant: 'destructive' });
      throw err;
    }
  };

  const updateDepartment = async (id: string, payload: DepartmentUpdate) => {
    try {
      const { data, error: err } = await (supabase as any)
        .from('departments_crmecoup')
        .update(payload)
        .eq('id', id)
        .eq('org_id', orgId)
        .select()
        .single();
      if (err) throw err;
      setDepartments(prev => prev.map(d => (d.id === id ? { ...d, ...data } : d)));
      toast({ title: 'Departamento atualizado', description: `"${data.name}" foi atualizado.` });
      return data as Department;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao atualizar departamento';
      toast({ title: 'Erro', description: msg, variant: 'destructive' });
      throw err;
    }
  };

  const deleteDepartment = async (id: string) => {
    try {
      const { error: err } = await (supabase as any)
        .from('departments_crmecoup')
        .delete()
        .eq('id', id)
        .eq('org_id', orgId);
      if (err) throw err;
      setDepartments(prev => prev.filter(d => d.id !== id));
      toast({ title: 'Departamento removido', description: 'O departamento foi removido com sucesso.' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao remover departamento';
      toast({ title: 'Erro', description: msg, variant: 'destructive' });
      throw err;
    }
  };

  return { departments, loading, error, fetchDepartments, createDepartment, updateDepartment, deleteDepartment };
}

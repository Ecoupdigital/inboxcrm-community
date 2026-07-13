/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useToast } from '@/hooks/use-toast';

export interface DaySchedule {
  enabled: boolean;
  start: string;
  end: string;
}

export interface WeekSchedule {
  monday: DaySchedule;
  tuesday: DaySchedule;
  wednesday: DaySchedule;
  thursday: DaySchedule;
  friday: DaySchedule;
  saturday: DaySchedule;
  sunday: DaySchedule;
}

export const DAY_LABELS: Record<keyof WeekSchedule, string> = {
  monday: 'Segunda-feira',
  tuesday: 'Terca-feira',
  wednesday: 'Quarta-feira',
  thursday: 'Quinta-feira',
  friday: 'Sexta-feira',
  saturday: 'Sabado',
  sunday: 'Domingo',
};

export const DEFAULT_SCHEDULE: WeekSchedule = {
  monday: { enabled: true, start: '09:00', end: '18:00' },
  tuesday: { enabled: true, start: '09:00', end: '18:00' },
  wednesday: { enabled: true, start: '09:00', end: '18:00' },
  thursday: { enabled: true, start: '09:00', end: '18:00' },
  friday: { enabled: true, start: '09:00', end: '18:00' },
  saturday: { enabled: false, start: '09:00', end: '13:00' },
  sunday: { enabled: false, start: '09:00', end: '13:00' },
};

export interface WorkingHours {
  id: string;
  org_id: string;
  name: string;
  schedule: WeekSchedule;
  created_at: string;
}

export type WorkingHoursInsert = Omit<WorkingHours, 'id' | 'org_id' | 'created_at'>;
export type WorkingHoursUpdate = Partial<WorkingHoursInsert>;

export function useWorkingHours() {
  const [workingHours, setWorkingHours] = useState<WorkingHours[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { currentOrganization } = useOrganizationContext();
  const { toast } = useToast();

  const orgId = currentOrganization?.id ?? null;

  const fetchWorkingHours = useCallback(async () => {
    if (!orgId) { setWorkingHours([]); setLoading(false); return; }
    try {
      setLoading(true);
      setError(null);
      const { data, error: err } = await (supabase as any)
        .from('working_hours_crmecoup')
        .select('*')
        .eq('org_id', orgId)
        .order('created_at', { ascending: false });
      if (err) throw err;
      setWorkingHours(data ?? []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao carregar horarios';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => { fetchWorkingHours(); }, [fetchWorkingHours]);

  const createWorkingHours = async (payload: WorkingHoursInsert) => {
    try {
      const { data, error: err } = await (supabase as any)
        .from('working_hours_crmecoup')
        .insert({ ...payload, org_id: orgId })
        .select()
        .single();
      if (err) throw err;
      setWorkingHours(prev => [data, ...prev]);
      toast({ title: 'Horario criado', description: `"${data.name}" foi criado com sucesso.` });
      return data as WorkingHours;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao criar horario';
      toast({ title: 'Erro', description: msg, variant: 'destructive' });
      throw err;
    }
  };

  const updateWorkingHours = async (id: string, payload: WorkingHoursUpdate) => {
    try {
      const { data, error: err } = await (supabase as any)
        .from('working_hours_crmecoup')
        .update(payload)
        .eq('id', id)
        .eq('org_id', orgId)
        .select()
        .single();
      if (err) throw err;
      setWorkingHours(prev => prev.map(w => (w.id === id ? { ...w, ...data } : w)));
      toast({ title: 'Horario atualizado', description: `"${data.name}" foi atualizado.` });
      return data as WorkingHours;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao atualizar horario';
      toast({ title: 'Erro', description: msg, variant: 'destructive' });
      throw err;
    }
  };

  const deleteWorkingHours = async (id: string) => {
    try {
      const { error: err } = await (supabase as any)
        .from('working_hours_crmecoup')
        .delete()
        .eq('id', id)
        .eq('org_id', orgId);
      if (err) throw err;
      setWorkingHours(prev => prev.filter(w => w.id !== id));
      toast({ title: 'Horario removido', description: 'O horario foi removido com sucesso.' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao remover horario';
      toast({ title: 'Erro', description: msg, variant: 'destructive' });
      throw err;
    }
  };

  return { workingHours, loading, error, fetchWorkingHours, createWorkingHours, updateWorkingHours, deleteWorkingHours };
}

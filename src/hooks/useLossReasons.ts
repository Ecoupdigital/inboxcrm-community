/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useToast } from '@/hooks/use-toast';

export interface LossReason {
  id: string;
  org_id: string;
  name: string;
  is_required: boolean;
  created_at: string;
}

export type LossReasonInsert = Omit<LossReason, 'id' | 'org_id' | 'created_at'>;
export type LossReasonUpdate = Partial<LossReasonInsert>;

export function useLossReasons() {
  const [lossReasons, setLossReasons] = useState<LossReason[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { currentOrganization } = useOrganizationContext();
  const { toast } = useToast();

  const orgId = currentOrganization?.id ?? null;

  const fetchLossReasons = useCallback(async () => {
    if (!orgId) { setLossReasons([]); setLoading(false); return; }
    try {
      setLoading(true);
      setError(null);
      const { data, error: err } = await (supabase as any)
        .from('loss_reasons_crmecoup')
        .select('id, org_id, name, is_required, created_at')
        .eq('org_id', orgId)
        .order('created_at', { ascending: false });
      if (err) throw err;
      setLossReasons(data ?? []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao carregar motivos de perda';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => { fetchLossReasons(); }, [fetchLossReasons]);

  const createLossReason = async (payload: LossReasonInsert) => {
    try {
      const { data, error: err } = await (supabase as any)
        .from('loss_reasons_crmecoup')
        .insert({ ...payload, org_id: orgId })
        .select()
        .single();
      if (err) throw err;
      setLossReasons(prev => [data, ...prev]);
      toast({ title: 'Motivo de perda criado', description: `"${data.name}" foi criado com sucesso.` });
      return data as LossReason;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao criar motivo de perda';
      toast({ title: 'Erro', description: msg, variant: 'destructive' });
      throw err;
    }
  };

  const updateLossReason = async (id: string, payload: LossReasonUpdate) => {
    try {
      const { data, error: err } = await (supabase as any)
        .from('loss_reasons_crmecoup')
        .update(payload)
        .eq('id', id)
        .eq('org_id', orgId)
        .select()
        .single();
      if (err) throw err;
      setLossReasons(prev => prev.map(r => (r.id === id ? { ...r, ...data } : r)));
      toast({ title: 'Motivo de perda atualizado', description: `"${data.name}" foi atualizado.` });
      return data as LossReason;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao atualizar motivo de perda';
      toast({ title: 'Erro', description: msg, variant: 'destructive' });
      throw err;
    }
  };

  const deleteLossReason = async (id: string) => {
    try {
      const { error: err } = await (supabase as any)
        .from('loss_reasons_crmecoup')
        .delete()
        .eq('id', id)
        .eq('org_id', orgId);
      if (err) throw err;
      setLossReasons(prev => prev.filter(r => r.id !== id));
      toast({ title: 'Motivo de perda removido', description: 'O motivo foi removido com sucesso.' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao remover motivo de perda';
      toast({ title: 'Erro', description: msg, variant: 'destructive' });
      throw err;
    }
  };

  return { lossReasons, loading, error, fetchLossReasons, createLossReason, updateLossReason, deleteLossReason };
}

/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useToast } from '@/hooks/use-toast';

export interface SuppressionEntry {
  id: string;
  org_id: string;
  phone: string | null;
  contact_id: string | null;
  reason: string | null;
  source: string | null;
  created_at: string;
}

export function useSuppression() {
  const { currentOrganization } = useOrganizationContext();
  const { toast } = useToast();
  const [entries, setEntries] = useState<SuppressionEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const orgId = currentOrganization?.id;

  const fetchEntries = useCallback(async () => {
    if (!orgId) { setEntries([]); setLoading(false); return; }
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('suppression_list_crmecoup' as any)
        .select('id, org_id, phone, contact_id, reason, source, created_at')
        .eq('org_id', orgId)
        .order('created_at', { ascending: false })
        .limit(500);
      if (error) throw error;
      setEntries((data || []) as unknown as SuppressionEntry[]);
    } catch (err: any) {
      toast({ title: 'Erro ao carregar lista de supressao', description: err.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId]);

  useEffect(() => { fetchEntries(); }, [fetchEntries]);

  const addSuppression = async (phone: string, reason?: string) => {
    if (!orgId) return null;
    const cleanPhone = phone.replace(/\D/g, '');
    if (!cleanPhone) {
      toast({ title: 'Telefone invalido', description: 'Digite apenas digitos', variant: 'destructive' });
      return null;
    }
    try {
      const { data, error } = await supabase
        .from('suppression_list_crmecoup' as any)
        .insert({
          org_id: orgId,
          phone: cleanPhone,
          reason: reason || 'manual',
          source: 'manual',
        })
        .select()
        .single();
      if (error) {
        if (error.code === '23505') {
          toast({ title: 'Telefone ja esta na lista', variant: 'destructive' });
        } else {
          throw error;
        }
        return null;
      }
      toast({ title: 'Numero adicionado a lista de supressao' });
      await fetchEntries();
      return data;
    } catch (err: any) {
      toast({ title: 'Erro', description: err.message, variant: 'destructive' });
      return null;
    }
  };

  const removeSuppression = async (id: string) => {
    try {
      const { error } = await supabase
        .from('suppression_list_crmecoup' as any)
        .delete()
        .eq('id', id)
        .eq('org_id', orgId);
      if (error) throw error;
      toast({ title: 'Numero removido da lista' });
      await fetchEntries();
    } catch (err: any) {
      toast({ title: 'Erro', description: err.message, variant: 'destructive' });
    }
  };

  return {
    entries,
    loading,
    addSuppression,
    removeSuppression,
    refetch: fetchEntries,
  };
}

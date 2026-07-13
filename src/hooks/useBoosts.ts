/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useToast } from '@/hooks/use-toast';

export interface Boost {
  id: string;
  org_id: string;
  name: string;
  description: string | null;
  boost_type: string;
  automation_id: string | null;
  status: string;
  total_leads: number;
  processed_leads: number;
  successful_leads: number;
  failed_leads: number;
  config: Record<string, any>;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  automation_name?: string;
}

export interface BoostLead {
  id: string;
  boost_id: string;
  contact_id: string;
  status: string;
  error_message: string | null;
  processed_at: string | null;
  created_at: string;
  contact_name?: string;
  contact_phone?: string;
}

export interface CreateBoostInput {
  name: string;
  description?: string;
  boost_type: string;
  automation_id: string;
  contact_ids: string[];
  config?: Record<string, any>;
}

export function useBoosts() {
  const { currentOrganization } = useOrganizationContext();
  const { toast } = useToast();
  const [boosts, setBoosts] = useState<Boost[]>([]);
  const [loading, setLoading] = useState(true);

  const orgId = currentOrganization?.id;

  const fetchBoosts = useCallback(async () => {
    if (!orgId) { setBoosts([]); setLoading(false); return; }
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('boosts_crmecoup' as any)
        .select('*')
        .eq('org_id', orgId)
        .order('created_at', { ascending: false });

      if (error) throw error;

      // Resolve automation names separately
      const automationIds = [...new Set((data || []).map((b: any) => b.automation_id).filter(Boolean))];
      let automationMap: Record<string, string> = {};
      if (automationIds.length > 0) {
        const { data: automations } = await supabase
          .from('automations_crmecoup')
          .select('id, name')
          .in('id', automationIds);
        automationMap = (automations || []).reduce((acc: any, a: any) => ({ ...acc, [a.id]: a.name }), {});
      }

      setBoosts((data || []).map((b: any) => ({
        ...b,
        automation_name: automationMap[b.automation_id] || null
      })));
    } catch (err: any) {
      toast({ title: 'Erro ao carregar impulsos', description: err.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId]);

  useEffect(() => { fetchBoosts(); }, [fetchBoosts]);

  const createBoost = async (input: CreateBoostInput) => {
    if (!orgId) return null;
    try {
      // Create boost
      const { data: boost, error: boostError } = await supabase
        .from('boosts_crmecoup' as any)
        .insert({
          org_id: orgId,
          name: input.name,
          description: input.description || null,
          boost_type: input.boost_type,
          automation_id: input.automation_id,
          total_leads: input.contact_ids.length,
          config: input.config || { delay_between_ms: 2000, batch_size: 10 },
          status: 'draft'
        })
        .select()
        .single();

      if (boostError) throw boostError;

      // Insert boost leads
      const boostLeads = input.contact_ids.map(contactId => ({
        boost_id: (boost as any).id,
        contact_id: contactId,
        status: 'pending'
      }));

      const { error: leadsError } = await supabase
        .from('boost_leads_crmecoup' as any)
        .insert(boostLeads);

      if (leadsError) throw leadsError;

      toast({ title: 'Impulso criado', description: `${input.contact_ids.length} leads selecionados` });
      await fetchBoosts();
      return boost;
    } catch (err: any) {
      toast({ title: 'Erro ao criar impulso', description: err.message, variant: 'destructive' });
      return null;
    }
  };

  const startBoost = async (boostId: string) => {
    try {
      // F63 CAMP-07: claim condicional — nao "reinicia" boost completed/failed
      const { data: rows, error } = await supabase
        .from('boosts_crmecoup' as any)
        .update({ status: 'running', started_at: new Date().toISOString() })
        .eq('id', boostId)
        .in('status', ['draft', 'paused'])
        .select('id');
      if (error) throw error;
      if (!rows?.length) throw new Error('Impulso nao pode ser iniciado no estado atual');
      // kick best-effort: tick 1x/min garante; isso so reduz latencia
      supabase.functions.invoke('boosts-process', { body: { boost_id: boostId } })
        .catch(() => {});
      toast({ title: 'Impulso iniciado', description: 'Os leads comecam a ser processados em instantes.' });
      await fetchBoosts();
    } catch (err: any) {
      toast({ title: 'Erro', description: err.message, variant: 'destructive' });
    }
  };

  const pauseBoost = async (boostId: string) => {
    try {
      const { data: rows, error } = await supabase
        .from('boosts_crmecoup' as any)
        .update({ status: 'paused' })
        .eq('id', boostId)
        .in('status', ['running'])
        .select('id');
      if (error) throw error;
      if (!rows?.length) {
        toast({ title: 'Impulso não está em execução', variant: 'destructive' });
        return;
      }
      toast({ title: 'Impulso pausado' });
      await fetchBoosts();
    } catch (err: any) {
      toast({ title: 'Erro', description: err.message, variant: 'destructive' });
    }
  };

  const resumeBoost = async (boostId: string) => {
    try {
      const { error } = await supabase.functions.invoke('boosts-process', {
        body: { boost_id: boostId, action: 'resume' },
      });
      if (error) throw error;
      toast({ title: 'Impulso retomado', description: 'Os leads continuam sendo processados.' });
      await fetchBoosts();
    } catch (err: any) {
      toast({ title: 'Erro ao retomar', description: err.message, variant: 'destructive' });
    }
  };

  const cancelBoost = async (boostId: string) => {
    try {
      const { error } = await supabase.functions.invoke('boosts-process', {
        body: { boost_id: boostId, action: 'cancel' },
      });
      if (error) throw error;
      toast({ title: 'Impulso cancelado' });
      await fetchBoosts();
    } catch (err: any) {
      toast({ title: 'Erro ao cancelar', description: err.message, variant: 'destructive' });
    }
  };

  const deleteBoost = async (boostId: string) => {
    try {
      const { error } = await supabase
        .from('boosts_crmecoup' as any)
        .delete()
        .eq('id', boostId);
      if (error) throw error;
      toast({ title: 'Impulso removido' });
      await fetchBoosts();
    } catch (err: any) {
      toast({ title: 'Erro', description: err.message, variant: 'destructive' });
    }
  };

  const getBoostLeads = async (boostId: string): Promise<BoostLead[]> => {
    try {
      const { data, error } = await supabase
        .from('boost_leads_crmecoup' as any)
        .select('*, contacts_crmecoup(name, phone)')
        .eq('boost_id', boostId)
        .order('created_at', { ascending: true });
      if (error) throw error;
      return (data || []).map((l: any) => ({
        ...l,
        contact_name: l.contacts_crmecoup?.name,
        contact_phone: l.contacts_crmecoup?.phone
      }));
    } catch {
      return [];
    }
  };

  return {
    boosts,
    loading,
    createBoost,
    startBoost,
    pauseBoost,
    resumeBoost,
    cancelBoost,
    deleteBoost,
    getBoostLeads,
    fetchBoosts,
    refetch: fetchBoosts
  };
}

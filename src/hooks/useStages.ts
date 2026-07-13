import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

export interface Stage {
  id: string;
  name: string;
  position: number;
  count_in_metrics: boolean;
  org_id: string;
  pipeline_id: string;
  created_at: string;
  updated_at: string;
}

export function useStages(pipelineId?: string) {
  const [stages, setStages] = useState<Stage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { user } = useAuth();
  const { currentOrganization } = useOrganizationContext();

  const fetchStages = useCallback(async () => {
    if (!currentOrganization?.id) return;

    try {
      setLoading(true);
      let query = supabase
        .from('stages_crmecoup')
        .select('id, name, position, count_in_metrics, org_id, pipeline_id, created_at, updated_at')
        .eq('org_id', currentOrganization.id)
        .order('position', { ascending: true });

      if (pipelineId) {
        query = query.eq('pipeline_id', pipelineId);
      }

      const { data, error } = await query;

      if (error) throw error;
      setStages(data || []);
    } catch (err) {
      console.error('Error fetching stages:', err);
      setError(err instanceof Error ? err.message : 'Error fetching stages');
    } finally {
      setLoading(false);
    }
  }, [pipelineId, currentOrganization?.id]);

  useEffect(() => {
    if (user?.id && currentOrganization?.id) {
      fetchStages();
    }
  }, [user?.id, currentOrganization?.id, fetchStages]);

  const createStage = async (stageData: Omit<Stage, 'id' | 'created_at' | 'updated_at'>) => {
    try {
      const { data, error } = await supabase
        .from('stages_crmecoup')
        .insert(stageData)
        .select()
        .single();

      if (error) throw error;

      await fetchStages();
      return data;
    } catch (err) {
      console.error('Error creating stage:', err);
      throw err;
    }
  };

  const updateStage = async (id: string, updates: Partial<Stage>) => {
    try {
      const { data, error } = await supabase
        .from('stages_crmecoup')
        .update(updates)
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;

      await fetchStages();
      return data;
    } catch (err) {
      console.error('Error updating stage:', err);
      throw err;
    }
  };

  const deleteStage = async (id: string) => {
    try {
      // ONDA0 CRM-01: mover deals ANTES de deletar (FK agora bloqueia delete com deals)
      const stage = stages.find(s => s.id === id);
      if (!stage) throw new Error('Estágio não encontrado');

      const { data: siblings, error: sibErr } = await supabase
        .from('stages_crmecoup')
        .select('id, name, position')
        .eq('pipeline_id', stage.pipeline_id)
        .neq('id', id)
        .order('position', { ascending: true });
      if (sibErr) throw sibErr;
      if (!siblings || siblings.length === 0) {
        throw new Error('Não é possível excluir o último estágio do pipeline.');
      }
      const target = siblings[0];

      const { error: moveErr } = await supabase
        .from('deals_crmecoup')
        .update({ stage_id: target.id })
        .eq('stage_id', id);
      if (moveErr) throw moveErr;

      const { error } = await supabase
        .from('stages_crmecoup')
        .delete()
        .eq('id', id);
      if (error) throw error;

      setStages(prev => prev.filter(s => s.id !== id));
    } catch (err) {
      console.error('Error deleting stage:', err);
      throw err;
    }
  };

  return {
    stages,
    loading,
    error,
    fetchStages,
    createStage,
    updateStage,
    deleteStage,
  };
}

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

export interface Pipeline {
  id: string;
  name: string;
  is_default: boolean;
  org_id: string;
  created_at: string;
  updated_at: string;
}

export function usePipelines() {
  const { currentOrganization } = useOrganizationContext();
  const queryClient = useQueryClient();
  const orgId = currentOrganization?.id;

  const query = useQuery<Pipeline[]>({
    queryKey: ['pipelines', orgId],
    enabled: !!orgId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('pipelines_crmecoup')
        .select('id, name, is_default, org_id, created_at, updated_at')
        .eq('org_id', orgId!)
        .order('created_at', { ascending: true });
      if (error) throw error;
      return (data as Pipeline[]) || [];
    },
  });

  const pipelines = useMemo<Pipeline[]>(() => query.data ?? [], [query.data]);
  const defaultPipeline = useMemo<Pipeline | null>(() => {
    if (!pipelines.length) return null;
    return pipelines.find((p) => p.is_default) ?? pipelines[0] ?? null;
  }, [pipelines]);

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ['pipelines', orgId] });

  const fetchPipelines = async () => {
    await query.refetch();
  };

  const createPipeline = async (
    pipelineData: Omit<Pipeline, 'id' | 'created_at' | 'updated_at'>
  ) => {
    try {
      const { data, error } = await supabase
        .from('pipelines_crmecoup')
        .insert(pipelineData)
        .select()
        .single();

      if (error) throw error;
      await invalidate();
      return data;
    } catch (err) {
      console.error('Error creating pipeline:', err);
      throw err;
    }
  };

  const updatePipeline = async (id: string, updates: Partial<Pipeline>) => {
    try {
      const { data, error } = await supabase
        .from('pipelines_crmecoup')
        .update(updates)
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;
      await invalidate();
      return data;
    } catch (err) {
      console.error('Error updating pipeline:', err);
      throw err;
    }
  };

  const deletePipeline = async (id: string) => {
    try {
      // Block deletion when only one pipeline remains
      if (pipelines.length <= 1) {
        throw new Error('A organização precisa de pelo menos um pipeline.');
      }

      // First check if this is the default pipeline
      const pipeline = pipelines.find((p) => p.id === id);
      if (pipeline?.is_default) {
        throw new Error('Não é possível excluir o pipeline padrão. Defina outro pipeline como padrão primeiro.');
      }

      // Check if there are deals in this pipeline
      const { count: dealCount, error: countError } = await supabase
        .from('deals_crmecoup')
        .select('*', { count: 'exact', head: true })
        .eq('pipeline_id', id);

      if (countError) throw countError;

      if (dealCount && dealCount > 0) {
        throw new Error(`Este pipeline possui ${dealCount} deal(s) ativo(s). Mova ou exclua os deals antes de excluir o pipeline.`);
      }

      // Check if there are pipeline rules targeting this pipeline
      const { count: rulesCount, error: rulesError } = await supabase
        .from('pipeline_rules_crmecoup')
        .select('*', { count: 'exact', head: true })
        .eq('target_pipeline_id', id);

      if (rulesError) throw rulesError;

      if (rulesCount && rulesCount > 0) {
        throw new Error(`Este pipeline possui ${rulesCount} regra(s) ativa(s). Remova ou altere as regras antes de excluir o pipeline.`);
      }

      // Delete the pipeline (stages will be deleted automatically due to CASCADE)
      const { error } = await supabase
        .from('pipelines_crmecoup')
        .delete()
        .eq('id', id);

      if (error) throw error;
      await invalidate();
    } catch (err) {
      console.error('Error deleting pipeline:', err);
      throw err;
    }
  };

  return {
    pipelines,
    defaultPipeline,
    loading: query.isLoading,
    error: query.error ? (query.error as Error).message : null,
    fetchPipelines,
    createPipeline,
    updatePipeline,
    deletePipeline,
  };
}

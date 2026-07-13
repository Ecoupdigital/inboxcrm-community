/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useToast } from '@/hooks/use-toast';
import type { TablesUpdate } from '@/integrations/supabase/types';
import type {
  Automation,
  CreateAutomationInput,
  UpdateAutomationInput,
  AutomationWithDetails,
} from '@/types/automation';

export function useAutomations() {
  const { currentOrganization } = useOrganizationContext();
  const { toast } = useToast();
  const orgId = currentOrganization?.id;

  // PERF-01 (auditoria fatia2): lista via React Query (cache/dedup/refetch),
  // keyed por org — substitui o useState/fetchAutomations manual. As mutações e o
  // realtime chamam refetch() (mesmo comportamento de recarga total de antes).
  const queryKey = useMemo(() => ['automations', orgId], [orgId]);

  const {
    data: automations = [],
    isLoading: loading,
    error: queryError,
    refetch,
  } = useQuery<Automation[]>({
    queryKey,
    enabled: !!orgId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('automations_crmecoup')
        .select('*')
        .eq('org_id', orgId!)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data || []) as unknown as Automation[];
    },
  });

  // Preserva o toast de erro de carga que o fetch manual exibia.
  useEffect(() => {
    if (queryError) {
      console.error('Error fetching automations:', queryError);
      toast({
        title: 'Erro ao carregar automações',
        description: (queryError as Error).message,
        variant: 'destructive',
      });
    }
  }, [queryError, toast]);

  // Create automation
  const createAutomation = async (input: CreateAutomationInput) => {
    if (!currentOrganization?.id) {
      toast({
        title: 'Erro',
        description: 'Nenhuma organização selecionada',
        variant: 'destructive',
      });
      return null;
    }

    try {
      const { data, error } = await supabase
        .from('automations_crmecoup')
        .insert({
          org_id: currentOrganization.id,
          name: input.name,
          description: input.description,
          trigger_type: input.trigger_type,
          trigger_config: input.trigger_config || {},
          is_active: false,
          // Fase 107-05: só envia group_name quando informado (coluna pode não existir
          // no banco antes da migration; nenhum caller atual envia, campo inerte)
          ...(input.group_name ? { group_name: input.group_name } : {}),
        })
        .select()
        .single();

      if (error) throw error;

      toast({
        title: 'Automação criada',
        description: `"${input.name}" foi criada com sucesso.`,
      });

      await refetch();
      return data as unknown as Automation;
    } catch (error: any) {
      console.error('Error creating automation:', error);
      toast({
        title: 'Erro ao criar automação',
        description: error.message,
        variant: 'destructive',
      });
      return null;
    }
  };

  // Update automation
  const updateAutomation = async (id: string, input: UpdateAutomationInput) => {
    try {
      const { data, error } = await supabase
        .from('automations_crmecoup')
        .update(input as TablesUpdate<'automations_crmecoup'>)
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;

      toast({
        title: 'Automação atualizada',
        description: 'As alterações foram salvas.',
      });

      await refetch();
      return data as unknown as Automation;
    } catch (error: any) {
      console.error('Error updating automation:', error);
      toast({
        title: 'Erro ao atualizar automação',
        description: error.message,
        variant: 'destructive',
      });
      return null;
    }
  };

  // Duplicate automation
  const duplicateAutomation = async (id: string, newName?: string) => {
    try {
      const { data, error } = await supabase.rpc('clone_automation', {
        p_automation_id: id,
        p_new_name: newName || undefined,
      });

      if (error) throw error;

      toast({
        title: 'Automação duplicada',
        description: `"${newName || 'Automação'}" foi criada com sucesso.`,
      });

      await refetch();
      return data as string; // Retorna o ID da nova automação
    } catch (error: any) {
      console.error('Error duplicating automation:', error);
      toast({
        title: 'Erro ao duplicar automação',
        description: error.message,
        variant: 'destructive',
      });
      return null;
    }
  };

  // Toggle automation active status
  const toggleAutomation = async (id: string, isActive: boolean) => {
    try {
      const { error } = await supabase
        .from('automations_crmecoup')
        .update({ is_active: isActive })
        .eq('id', id);

      if (error) throw error;

      toast({
        title: isActive ? 'Automação ativada' : 'Automação desativada',
        description: isActive
          ? 'A automação começará a processar eventos.'
          : 'A automação foi pausada.',
      });

      await refetch();
    } catch (error: any) {
      console.error('Error toggling automation:', error);
      toast({
        title: 'Erro ao alterar status',
        description: error.message,
        variant: 'destructive',
      });
    }
  };

  // Delete automation
  const deleteAutomation = async (id: string) => {
    try {
      // BUG-02 (auditoria 2026-06-14 fatia2): removidas 3 queries de debug
      // (executions/node_executions/nodes) que só serviam para console.log de
      // contagem antes de cada delete — os resultados nunca eram usados. O delete
      // cascateia os relacionados via FK no banco; basta deletar a automação.
      const { error } = await supabase
        .from('automations_crmecoup')
        .delete()
        .eq('id', id);

      if (error) throw error;

      toast({
        title: 'Automação excluída',
        description: 'A automação foi removida permanentemente.',
      });

      await refetch();
    } catch (error: any) {
      console.error('Error deleting automation:', error);
      toast({
        title: 'Erro ao excluir automação',
        description: error.message,
        variant: 'destructive',
      });
    }
  };

  // Clone automation
  const cloneAutomation = async (id: string, newName?: string) => {
    try {
      const { data, error } = await supabase.rpc('clone_automation', {
        p_automation_id: id,
        p_new_name: newName,
      });

      if (error) throw error;

      toast({
        title: 'Automação clonada',
        description: 'Uma cópia da automação foi criada.',
      });

      await refetch();
      return data as string; // Returns new automation ID
    } catch (error: any) {
      console.error('Error cloning automation:', error);
      toast({
        title: 'Erro ao clonar automação',
        description: error.message,
        variant: 'destructive',
      });
      return null;
    }
  };

  // Get automation with full details (nodes + edges)
  const getAutomationWithDetails = async (id: string): Promise<AutomationWithDetails | null> => {
    try {
      const { data, error } = await supabase.rpc('get_automation_full_data', {
        p_automation_id: id,
      });

      if (error) throw error;
      // get_automation_full_data retorna Json; sem guard, automação inexistente (data null)
      // causaria crash em `...data.automation`. Retorna null honesto.
      if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
      const full = data as { automation?: Record<string, unknown>; nodes?: unknown[]; edges?: unknown[] };

      return {
        ...full.automation,
        nodes: full.nodes || [],
        edges: full.edges || [],
      } as AutomationWithDetails;
    } catch (error: any) {
      console.error('Error fetching automation details:', error);
      toast({
        title: 'Erro ao carregar detalhes',
        description: error.message,
        variant: 'destructive',
      });
      return null;
    }
  };

  // Real-time subscription. A carga inicial é feita pelo useQuery (enabled);
  // aqui só re-busca quando o banco muda (refetch invalida e recarrega a lista).
  useEffect(() => {
    if (!orgId) return;

    const channel = supabase
      .channel('automations_changes')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'automations_crmecoup',
          filter: `org_id=eq.${orgId}`,
        },
        () => {
          refetch();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId]);

  // Execute automation (trigger manually)
  const executeAutomation = async (
    automationId: string,
    triggerData?: any,
    context?: any
  ) => {
    try {
      const { data, error } = await supabase.functions.invoke('automation-executor', {
        body: {
          automation_id: automationId,
          trigger_data: triggerData || {},
          context: context || {},
        },
      });

      if (error) throw error;

      toast({
        title: 'Automação executada',
        description: `${data.completed_nodes} nós executados com sucesso.`,
      });

      return data;
    } catch (error: any) {
      console.error('Error executing automation:', error);
      toast({
        title: 'Erro ao executar automação',
        description: error.message,
        variant: 'destructive',
      });
      return null;
    }
  };

  return {
    automations,
    loading,
    createAutomation,
    updateAutomation,
    duplicateAutomation,
    toggleAutomation,
    deleteAutomation,
    cloneAutomation,
    getAutomationWithDetails,
    executeAutomation,
    refetch,
  };
}

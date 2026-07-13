/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

export interface AutomationExecution {
  id: string;
  automation_id: string;
  org_id: string;
  trigger_data: any;
  context_data: any;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'paused' | 'cancelled';
  started_at: string;
  completed_at?: string;
  error_message?: string;
  execution_log: any[];
  total_nodes: number;
  completed_nodes: number;
  failed_nodes: number;
  skipped_nodes: number;
  is_simulation?: boolean;
}

export interface AutomationNodeExecution {
  id: string;
  execution_id: string;
  node_id: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
  input_data?: any;
  output_data?: any;
  error_message?: string;
  error_details?: any;
  started_at?: string;
  completed_at?: string;
  duration_ms?: number;
  node_label?: string;
  node_subtype?: string;
}

export function useAutomationExecutions(automationId?: string) {
  const { currentOrganization } = useOrganizationContext();
  const [executions, setExecutions] = useState<AutomationExecution[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchExecutions = async () => {
    if (!currentOrganization?.id) {
      setExecutions([]);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      let query = supabase
        .from('automation_executions_crmecoup')
        .select('*')
        .eq('org_id', currentOrganization.id)
        .order('started_at', { ascending: false })
        .limit(50);

      if (automationId) {
        query = query.eq('automation_id', automationId);
      }

      const { data, error } = await query;

      if (error) throw error;
      setExecutions((data || []) as unknown as AutomationExecution[]);
    } catch (error: any) {
      console.error('Error fetching executions:', error);
    } finally {
      setLoading(false);
    }
  };

  const getExecutionDetails = async (executionId: string) => {
    try {
      // Buscar execução
      const { data: execution, error: execError } = await supabase
        .from('automation_executions_crmecoup')
        .select('*')
        .eq('id', executionId)
        .single();

      if (execError) throw execError;

      // Buscar execuções de nodes individuais
      const { data: nodeExecutions, error: nodesError } = await supabase
        .from('automation_node_executions_crmecoup')
        .select('*')
        .eq('execution_id', executionId)
        .order('started_at');

      if (nodesError) throw nodesError;

      // Fase 74-03: resolver node_id → nome legível (label/subtype) da automação.
      // Fallback gracioso quando o nó foi deletado depois da execução.
      const nodeMap: Record<string, { label?: string; node_subtype?: string }> = {};
      if (execution?.automation_id) {
        const { data: defs } = await supabase
          .from('automation_nodes_crmecoup')
          .select('id, label, node_subtype')
          .eq('automation_id', execution.automation_id);
        for (const d of defs || []) {
          nodeMap[d.id] = { label: d.label ?? undefined, node_subtype: d.node_subtype };
        }
      }

      const enriched = (nodeExecutions || []).map((ne) => ({
        ...ne,
        node_label: nodeMap[ne.node_id]?.label,
        node_subtype: nodeMap[ne.node_id]?.node_subtype,
      }));

      return {
        execution,
        nodeExecutions: enriched,
      };
    } catch (error: any) {
      console.error('Error fetching execution details:', error);
      return null;
    }
  };

  // Real-time subscription
  useEffect(() => {
    if (!currentOrganization?.id) return;

    fetchExecutions();

    const channel = supabase
      .channel('automation_executions_changes')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'automation_executions_crmecoup',
          filter: `org_id=eq.${currentOrganization.id}`,
        },
        (payload) => {
          console.log('Execution change:', payload);
          fetchExecutions();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentOrganization?.id, automationId]);

  return {
    executions,
    loading,
    getExecutionDetails,
    refetch: fetchExecutions,
  };
}

/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
// Fase 68-05 VIS-AUTOMACOES-04: query limitada + chunking para evitar URL 400
import { useEffect, useState, useMemo } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

export interface NodeStatistics {
  nodeId: string;
  successes: number;
  alerts: number;
  errors: number;
  total: number;
}

export interface NodeStatisticsMap {
  [nodeId: string]: NodeStatistics;
}

export function useNodeStatistics(automationId?: string, nodeIds?: string[]) {
  const { currentOrganization } = useOrganizationContext();
  const [statistics, setStatistics] = useState<NodeStatisticsMap>({});
  const [loading, setLoading] = useState(false);

  const fetchStatistics = async () => {
    if (!currentOrganization?.id || !automationId) {
      setStatistics({});
      return;
    }

    try {
      setLoading(true);

      // Buscar as últimas 100 execuções da automação
      // (estatísticas das últimas 100; limita tamanho da query downstream)
      const { data: executions, error: execError } = await supabase
        .from('automation_executions_crmecoup')
        .select('id')
        .eq('automation_id', automationId)
        .eq('org_id', currentOrganization.id)
        // BUG: a tabela tem `started_at`, não `created_at` — ordenar por created_at
        // dava PostgREST 400 ("column does not exist") e as estatísticas de nós
        // nunca carregavam (achado no smoke de interação).
        .order('started_at', { ascending: false })
        .limit(100);

      if (execError) throw execError;

      if (!executions || executions.length === 0) {
        setStatistics({});
        return;
      }

      const executionIds = executions.map((e) => e.id);

      // Chunking defensivo: fetch em lotes de 50 ids para evitar URL 400
      const chunks: string[][] = [];
      for (let i = 0; i < executionIds.length; i += 50) {
        chunks.push(executionIds.slice(i, i + 50));
      }

      const chunkResults = await Promise.all(
        chunks.map(async (chunk) => {
          let q = supabase
            .from('automation_node_executions_crmecoup')
            .select('node_id, status')
            .in('execution_id', chunk);
          if (nodeIds && nodeIds.length > 0) {
            q = q.in('node_id', nodeIds);
          }
          const result = await q;
          if (result.error) {
            console.error('Erro ao buscar node executions (chunk):', result.error);
            return [];
          }
          return result.data ?? [];
        })
      );

      const nodeExecutions = chunkResults.flat();

      // Agregar estatísticas por node_id
      const statsMap: NodeStatisticsMap = {};

      nodeExecutions.forEach((execution: any) => {
        const nodeId = execution.node_id;
        const status = execution.status;

        if (!statsMap[nodeId]) {
          statsMap[nodeId] = {
            nodeId,
            successes: 0,
            alerts: 0,
            errors: 0,
            total: 0,
          };
        }

        statsMap[nodeId].total++;

        switch (status) {
          case 'completed':
            statsMap[nodeId].successes++;
            break;
          case 'skipped':
            statsMap[nodeId].alerts++;
            break;
          case 'failed':
            statsMap[nodeId].errors++;
            break;
        }
      });

      setStatistics(statsMap);
    } catch (error: any) {
      console.error('Error fetching node statistics:', error);
      setStatistics({});
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStatistics();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [automationId, currentOrganization?.id, nodeIds?.join(',')]);

  // Função para obter estatísticas de um nó específico
  const getNodeStatistics = useMemo(
    () => (nodeId: string): NodeStatistics => {
      return (
        statistics[nodeId] || {
          nodeId,
          successes: 0,
          alerts: 0,
          errors: 0,
          total: 0,
        }
      );
    },
    [statistics]
  );

  return {
    statistics,
    loading,
    getNodeStatistics,
    refetch: fetchStatistics,
  };
}

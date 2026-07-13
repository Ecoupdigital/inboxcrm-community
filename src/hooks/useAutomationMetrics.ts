import { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';

export interface DailyStat {
  day: string;
  total: number;
  completed: number;
  failed: number;
}

export interface NodeErrorStat {
  node_id: string;
  node_label: string;
  error_message: string;
  count: number;
}

/**
 * Fase 74-03: métricas de uma automação — série temporal (via RPC com lockdown)
 * + ranking de erros por nó. Exclui simulações.
 */
export function useAutomationMetrics(automationId?: string, days = 30) {
  const [daily, setDaily] = useState<DailyStat[]>([]);
  const [topErrors, setTopErrors] = useState<NodeErrorStat[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchMetrics = useCallback(async () => {
    if (!automationId) {
      setDaily([]);
      setTopErrors([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      // Série temporal (RPC agregada, guard por org)
      const { data: rows, error: rpcErr } = await supabase.rpc('get_automation_daily_stats', {
        p_automation_id: automationId,
        p_days: days,
      });
      if (rpcErr) throw rpcErr;
      setDaily(
        (rows || []).map((r: { day: string; total: number; completed: number; failed: number }) => ({
          day: r.day,
          total: Number(r.total),
          completed: Number(r.completed),
          failed: Number(r.failed),
        })),
      );

      // Top erros por nó: execuções reais (não-simulação) → node_executions falhos.
      const { data: execs } = await supabase
        .from('automation_executions_crmecoup')
        .select('id')
        .eq('automation_id', automationId)
        .eq('is_simulation', false)
        .eq('status', 'failed')
        .order('started_at', { ascending: false })
        .limit(200);

      const execIds = (execs || []).map((e: { id: string }) => e.id);
      if (execIds.length > 0) {
        const { data: failedNodes } = await supabase
          .from('automation_node_executions_crmecoup')
          .select('node_id, error_message')
          .in('execution_id', execIds)
          .eq('status', 'failed');

        // resolver node_id → label
        const { data: defs } = await supabase
          .from('automation_nodes_crmecoup')
          .select('id, label, node_subtype')
          .eq('automation_id', automationId);
        const labelMap: Record<string, string> = {};
        for (const d of defs || []) {
          labelMap[d.id] = d.label || d.node_subtype || d.id.substring(0, 8);
        }

        const agg: Record<string, NodeErrorStat> = {};
        for (const n of failedNodes || []) {
          const key = `${n.node_id}::${n.error_message ?? ''}`;
          if (!agg[key]) {
            agg[key] = {
              node_id: n.node_id,
              node_label: labelMap[n.node_id] || (n.node_id ? n.node_id.substring(0, 8) : 'nó removido'),
              error_message: n.error_message || '(sem mensagem)',
              count: 0,
            };
          }
          agg[key].count += 1;
        }
        setTopErrors(Object.values(agg).sort((a, b) => b.count - a.count).slice(0, 5));
      } else {
        setTopErrors([]);
      }
    } catch (e) {
      console.error('Error fetching automation metrics:', e);
    } finally {
      setLoading(false);
    }
  }, [automationId, days]);

  useEffect(() => {
    fetchMetrics();
  }, [fetchMetrics]);

  return { daily, topErrors, loading, refetch: fetchMetrics };
}

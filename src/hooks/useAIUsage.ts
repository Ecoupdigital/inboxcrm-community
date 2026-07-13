import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

export interface AIUsageTotals {
  tokens: number;
  cost_usd: number;
  calls: number;
  avg_latency_ms: number;
}
export interface AIUsageDay {
  day: string;
  tokens: number;
  cost_usd: number;
  calls: number;
}
export interface AIUsageProviderModel {
  provider: string;
  model: string;
  tokens: number;
  cost_usd: number;
  calls: number;
}
export interface AIUsageSummary {
  totals: AIUsageTotals;
  by_day: AIUsageDay[];
  by_provider_model: AIUsageProviderModel[];
}

/**
 * Fase 75-03: dashboard de uso/custos de IA via RPC agregada ai_usage_summary
 * (lockdown por org). Substitui o placeholder "em breve" da aba "Uso e custos".
 */
export function useAIUsage(rangeDays = 30) {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;
  return useQuery({
    queryKey: ['ai-usage', orgId, rangeDays],
    enabled: !!orgId,
    queryFn: async (): Promise<AIUsageSummary> => {
      const from = new Date(Date.now() - rangeDays * 86400_000).toISOString();
      const { data, error } = await supabase.rpc('ai_usage_summary', {
        p_org_id: orgId ?? '',
        p_from: from,
        p_to: new Date().toISOString(),
      });
      if (error) throw error;
      return data as unknown as AIUsageSummary;
    },
  });
}

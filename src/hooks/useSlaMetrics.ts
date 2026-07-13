import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useConversationSlaConfig } from './useConversationSlaConfig';

export interface SlaMetrics {
  total_conversations: number;
  avg_first_response_minutes: number | null;
  median_first_response_minutes: number | null;
  avg_resolution_minutes: number | null;
  p90_first_response_minutes: number | null;
  sla_first_response_met_pct: number | null;
  sla_resolution_met_pct: number | null;
  conversations_waiting_now: number;
  conversations_breached_now: number;
  disabled?: boolean;
}

export interface SlaMetricsFilters {
  since: string;
  until: string;
  assignee_id?: string;
  channel_id?: string;
}

export function useSlaMetrics(filters: SlaMetricsFilters) {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;
  const { effectiveConfig: slaConfig } = useConversationSlaConfig();

  return useQuery<SlaMetrics>({
    queryKey: ['sla-metrics', orgId, filters],
    enabled: !!orgId,
    staleTime: 30_000,
    queryFn: async () => {
      // Fase 68-03 GESTAO-18: SLA desabilitado — retornar early sem chamar RPC
      if (!slaConfig.enabled) {
        return {
          total_conversations: 0,
          avg_first_response_minutes: null,
          median_first_response_minutes: null,
          avg_resolution_minutes: null,
          p90_first_response_minutes: null,
          sla_first_response_met_pct: null,
          sla_resolution_met_pct: null,
          conversations_waiting_now: 0,
          conversations_breached_now: 0,
          disabled: true,
        };
      }
      // Convert date-only strings to full ISO timestamps so the RPC receives
      // unambiguous timestamptz values.
      const sinceISO = filters.since.includes('T')
        ? filters.since
        : `${filters.since}T00:00:00.000Z`;
      const untilISO = filters.until.includes('T')
        ? filters.until
        : `${filters.until}T23:59:59.999Z`;

      // get_sla_metrics RPC was created in fase 66-01.
      // The generated types may not include it yet, so we cast to any.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.rpc as any)('get_sla_metrics', {
        p_org_id: orgId!,
        p_since: sinceISO,
        p_until: untilISO,
        p_assignee_id: filters.assignee_id || null,
        p_channel_id: filters.channel_id || null,
      });
      if (error) throw error;

      const row = Array.isArray(data) ? data[0] : data;
      if (!row) {
        return {
          total_conversations: 0,
          avg_first_response_minutes: null,
          median_first_response_minutes: null,
          avg_resolution_minutes: null,
          p90_first_response_minutes: null,
          sla_first_response_met_pct: null,
          sla_resolution_met_pct: null,
          conversations_waiting_now: 0,
          conversations_breached_now: 0,
        };
      }

      return {
        total_conversations: Number(row.total_conversations),
        avg_first_response_minutes:
          row.avg_first_response_minutes !== null
            ? Number(row.avg_first_response_minutes)
            : null,
        median_first_response_minutes:
          row.median_first_response_minutes !== null
            ? Number(row.median_first_response_minutes)
            : null,
        avg_resolution_minutes:
          row.avg_resolution_minutes !== null
            ? Number(row.avg_resolution_minutes)
            : null,
        p90_first_response_minutes:
          row.p90_first_response_minutes !== null
            ? Number(row.p90_first_response_minutes)
            : null,
        sla_first_response_met_pct:
          row.sla_first_response_met_pct !== null
            ? Number(row.sla_first_response_met_pct)
            : null,
        sla_resolution_met_pct:
          row.sla_resolution_met_pct !== null
            ? Number(row.sla_resolution_met_pct)
            : null,
        conversations_waiting_now: Number(row.conversations_waiting_now),
        conversations_breached_now: Number(row.conversations_breached_now),
      };
    },
  });
}

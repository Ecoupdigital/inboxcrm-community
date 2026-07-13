import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

export interface AttendanceMetric {
  org_id: string;
  metric_date: string;
  total_conversations: number;
  conversations_with_handoff: number;
  handoff_rate: number;
  avg_time_to_pickup_seconds: number | null;
  top_handover_reasons: Record<string, number> | null;
  return_to_ai_count: number;
  return_to_ai_rate: number;
  attendants_active: number;
  attendants_offline: number;
}

export function useAttendanceMetrics(days = 30) {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;

  return useQuery<AttendanceMetric[]>({
    queryKey: ['attendance-metrics', orgId, days],
    enabled: !!orgId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_attendance_metrics', {
        p_org_id: orgId!,
        p_days: days,
      });
      if (error) throw error;
      return (data || []) as AttendanceMetric[];
    },
    staleTime: 5 * 60_000,
  });
}

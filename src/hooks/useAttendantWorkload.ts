import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

export interface AttendantWorkload {
  membership_id: string;
  org_id: string;
  user_id: string;
  is_available: boolean;
  max_concurrent_chats: number;
  last_assigned_at: string | null;
  attendant_channels: string[];
  current_load: number;
  conversations_today: number;
  avg_response_time_today_seconds: number | null;
}

export function useAttendantWorkload() {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;
  const qc = useQueryClient();
  const queryKey = ['attendant-workload', orgId] as const;

  const query = useQuery<AttendantWorkload[]>({
    queryKey,
    enabled: !!orgId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_attendant_workload', {
        p_org_id: orgId!,
      });
      if (error) throw error;
      return (data || []) as AttendantWorkload[];
    },
    refetchInterval: 10_000,
  });

  // Realtime: invalida quando memberships ou conversations mudam
  useEffect(() => {
    if (!orgId) return;

    const ch = supabase
      .channel(`workload-${orgId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'memberships_crmecoup',
          filter: `org_id=eq.${orgId}`,
        },
        () => qc.invalidateQueries({ queryKey })
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'conversations_crmecoup',
          filter: `org_id=eq.${orgId}`,
        },
        () => qc.invalidateQueries({ queryKey })
      )
      .subscribe();

    return () => {
      supabase.removeChannel(ch);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, qc]);

  return query;
}

import { useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

export interface AttendantStatus {
  membership_id: string;
  is_attendant: boolean;
  is_available: boolean;
  max_concurrent_chats: number;
  current_load: number;
}

export function useAttendantStatus() {
  const { user } = useAuth();
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;
  const qc = useQueryClient();

  const queryKey = ['attendant-status', orgId, user?.id] as const;

  const query = useQuery<AttendantStatus | null>({
    queryKey,
    enabled: !!user?.id && !!orgId,
    queryFn: async () => {
      const { data: m, error } = await supabase
        .from('memberships_crmecoup')
        .select('id, is_attendant, is_available, max_concurrent_chats')
        .eq('user_id', user!.id)
        .eq('org_id', orgId!)
        .single();
      if (error) throw error;
      if (!m.is_attendant) return null;

      const { count } = await supabase
        .from('conversations_crmecoup')
        .select('*', { count: 'exact', head: true })
        .eq('org_id', orgId!)
        .eq('assignee_id', user!.id)
        .eq('status', 'open');

      return {
        membership_id: m.id,
        is_attendant: m.is_attendant,
        is_available: m.is_available,
        max_concurrent_chats: m.max_concurrent_chats,
        current_load: count || 0,
      };
    },
    refetchInterval: 30_000,
  });

  // Realtime: escuta mudancas em memberships da org para propagar status entre atendentes
  useEffect(() => {
    if (!orgId) return;
    const ch = supabase
      .channel(`attendance-${orgId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'memberships_crmecoup',
          filter: `org_id=eq.${orgId}`,
        },
        () => {
          // Invalida queries relacionadas (proprio status + tabela de atendentes em settings)
          qc.invalidateQueries({ queryKey });
          qc.invalidateQueries({ queryKey: ['attendance-attendants', orgId] });
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, qc]);

  // Listener separado para mudanca de assignee em conversas (current_load)
  useEffect(() => {
    if (!orgId || !user?.id) return;
    const ch = supabase
      .channel(`conversations-load-${orgId}-${user.id}`)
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
  }, [orgId, user?.id, qc]);

  const setAvailability = useMutation({
    mutationFn: async (available: boolean) => {
      if (!query.data) throw new Error('Nao eh atendente');
      const { error } = await supabase
        .from('memberships_crmecoup')
        .update({ is_available: available })
        .eq('id', query.data.membership_id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey }),
  });

  return {
    status: query.data ?? null,
    isLoading: query.isLoading,
    setAvailability: setAvailability.mutateAsync,
  };
}

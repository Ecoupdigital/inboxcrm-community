/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

export interface BusinessHoursConfig {
  timezone?: string;
  days?: Array<{
    day: 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
    active: boolean;
    ranges: Array<{ start: string; end: string }>;
  }>;
  auto_assign_only_in_hours?: boolean;
  outside_hours_action?: 'ai_continues' | 'send_auto_message';
  outside_hours_message?: string;
}

export interface OrgAttendanceConfig {
  auto_assign_enabled: boolean;
  auto_assign_strategy: 'round_robin' | 'least_loaded' | 'random';
  auto_assign_fallback: 'queue' | 'notify_admin' | 'reactivate_ai';
  assign_transition_message: string | null;
  business_hours_config: BusinessHoursConfig;
  stale_reassign_minutes: number;
}

export interface AttendantRow {
  membership_id: string;
  user_id: string;
  user_name: string;
  user_email: string;
  user_avatar: string | null;
  role: string;
  is_attendant: boolean;
  max_concurrent_chats: number;
  is_available: boolean;
  attendant_channels: string[];
  last_assigned_at: string | null;
  current_load: number;
}

export function useAttendanceSettings() {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;
  const qc = useQueryClient();

  const orgConfigQuery = useQuery<OrgAttendanceConfig>({
    queryKey: ['attendance-org-config', orgId],
    enabled: !!orgId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('organizations_crmecoup')
        .select(
          'auto_assign_enabled, auto_assign_strategy, auto_assign_fallback, assign_transition_message, business_hours_config, stale_reassign_minutes'
        )
        .eq('id', orgId!)
        .single();
      if (error) throw error;
      return data as OrgAttendanceConfig;
    },
  });

  const attendantsQuery = useQuery<AttendantRow[]>({
    queryKey: ['attendance-attendants', orgId],
    enabled: !!orgId,
    queryFn: async () => {
      // 1. Memberships com campos de atendente
      const { data: members, error: e1 } = await supabase
        .from('memberships_crmecoup')
        .select(
          'id, user_id, role, is_attendant, max_concurrent_chats, is_available, attendant_channels, last_assigned_at'
        )
        .eq('org_id', orgId!);
      if (e1) throw e1;

      const memberList = members || [];
      const userIds = memberList.map((m) => m.user_id);

      // 2. Perfis via profiles_crmecoup (padrao do projeto)
      const profileMap = new Map<string, { nome: string; nome_usuario: string | null; email: string; avatar_url: string | null }>();
      if (userIds.length > 0) {
        const { data: profiles } = await supabase
          .from('profiles_crmecoup')
          .select('user_id, nome, nome_usuario, email, avatar_url')
          .in('user_id', userIds);
        (profiles || []).forEach((p) => profileMap.set(p.user_id, p));
      }

      // 3. Carga atual por atendente (conversas abertas com assignee_id)
      // Criterio de carga unificado (fase 66): mesmo filtro de assign_next_attendant e v_attendant_workload.
      const { data: loads } = await supabase
        .from('conversations_crmecoup')
        .select('assignee_id')
        .eq('org_id', orgId!)
        .in('status', ['open', 'assigned', 'pending'])
        .in(
          'assignee_id',
          userIds.length ? userIds : ['00000000-0000-0000-0000-000000000000']
        );
      const loadMap = new Map<string, number>();
      (loads || []).forEach((c) => {
        if (c.assignee_id) {
          loadMap.set(c.assignee_id, (loadMap.get(c.assignee_id) || 0) + 1);
        }
      });

      return memberList.map((m) => {
        const profile = profileMap.get(m.user_id);
        const shortId = m.user_id.slice(0, 8);
        let userName = `Usuario ${shortId}`;
        let userEmail = '';

        if (profile) {
          if (profile.nome_usuario && profile.nome_usuario.trim() !== '') {
            userName = profile.nome_usuario;
          } else if (profile.nome && profile.nome.trim() !== '') {
            userName = profile.nome;
          } else if (profile.email) {
            userName = profile.email.split('@')[0] || userName;
          }
          userEmail = profile.email || '';
        }

        return {
          membership_id: m.id,
          user_id: m.user_id,
          user_name: userName,
          user_email: userEmail,
          user_avatar: profile?.avatar_url || null,
          role: m.role,
          is_attendant: m.is_attendant ?? false,
          max_concurrent_chats: m.max_concurrent_chats ?? 5,
          is_available: m.is_available ?? true,
          attendant_channels: m.attendant_channels || [],
          last_assigned_at: m.last_assigned_at,
          current_load: loadMap.get(m.user_id) || 0,
        };
      });
    },
    refetchInterval: 30_000,
  });

  const updateOrgConfig = useMutation({
    mutationFn: async (patch: Partial<OrgAttendanceConfig>) => {
      const { data, error } = await supabase
        .from('organizations_crmecoup')
        .update(patch as any)
        .eq('id', orgId!)
        .select('id');
      if (error) throw error;
      // Anti-toast-mentiroso (GES-01): RLS pode silenciosamente afetar 0 linhas.
      if (!data || data.length === 0) {
        throw new Error('Nenhuma linha atualizada — voce precisa ser owner/admin desta organizacao.');
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['attendance-org-config', orgId] }),
  });

  const updateAttendant = useMutation({
    mutationFn: async ({
      membership_id,
      patch,
    }: {
      membership_id: string;
      patch: Partial<
        Pick<
          AttendantRow,
          'is_attendant' | 'max_concurrent_chats' | 'attendant_channels' | 'is_available'
        >
      >;
    }) => {
      const { error } = await supabase
        .from('memberships_crmecoup')
        .update(patch as any)
        .eq('id', membership_id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['attendance-attendants', orgId] }),
  });

  return {
    orgConfig: orgConfigQuery.data,
    orgConfigLoading: orgConfigQuery.isLoading,
    attendants: attendantsQuery.data || [],
    attendantsLoading: attendantsQuery.isLoading,
    updateOrgConfig: updateOrgConfig.mutateAsync,
    updateAttendant: updateAttendant.mutateAsync,
    refetchAttendants: attendantsQuery.refetch,
  };
}

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

export interface ConversationSlaConfig {
  id: string;
  org_id: string;
  first_response_warning_minutes: number;
  first_response_breach_minutes: number;
  resolution_warning_minutes: number;
  resolution_breach_minutes: number;
  business_hours_only: boolean;
  business_hours_start: string | null;
  business_hours_end: string | null;
  business_hours_timezone: string | null;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

export const SLA_DEFAULTS = {
  first_response_warning_minutes: 30,
  first_response_breach_minutes: 60,
  resolution_warning_minutes: 240,
  resolution_breach_minutes: 480,
  enabled: true,
  business_hours_only: false,
  business_hours_start: '09:00',
  business_hours_end: '18:00',
  business_hours_timezone: 'America/Sao_Paulo',
};

export function useConversationSlaConfig() {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;
  const qc = useQueryClient();
  const queryKey = ['conversation-sla-config', orgId];

  const { data: config, isLoading } = useQuery({
    queryKey,
    enabled: !!orgId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('conversation_sla_config_crmecoup')
        .select('id, org_id, first_response_warning_minutes, first_response_breach_minutes, resolution_warning_minutes, resolution_breach_minutes, business_hours_only, business_hours_start, business_hours_end, business_hours_timezone, enabled, created_at, updated_at')
        .eq('org_id', orgId!)
        .maybeSingle();
      if (error) throw error;
      return data as ConversationSlaConfig | null;
    },
  });

  const upsertMutation = useMutation({
    mutationFn: async (updates: Partial<ConversationSlaConfig>) => {
      const { data, error } = await supabase
        .from('conversation_sla_config_crmecoup')
        .upsert({
          org_id: orgId!,
          ...updates,
        }, { onConflict: 'org_id' })
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey }),
  });

  const effectiveConfig = config ?? SLA_DEFAULTS;

  return { config, effectiveConfig, isLoading, upsert: upsertMutation };
}

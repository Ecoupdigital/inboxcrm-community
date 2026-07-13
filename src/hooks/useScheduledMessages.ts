import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import type { TablesInsert } from '@/integrations/supabase/types';

export interface ScheduledMessage {
  id: string;
  org_id: string;
  conversation_id: string | null;
  contact_id: string | null;
  body: string | null;
  scheduled_for: string;
  status: string;
  sent_at: string | null;
  error_message: string | null;
  created_at: string;
}

export interface ScheduleInput {
  conversation_id?: string;
  contact_id?: string;
  body: string;
  scheduled_for: string; // ISO
}

/**
 * Fase 76-05: agendamento de mensagem individual. Cria/lista/cancela registros em
 * scheduled_messages_crmecoup (RLS por org). O DISPARO real é feito pela edge function
 * process-scheduled-messages, gated por flag `scheduled_send` (default OFF).
 */
export function useScheduledMessages(conversationId?: string) {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;
  const qc = useQueryClient();

  const { data: scheduled = [], isLoading: loading } = useQuery({
    queryKey: ['scheduled-messages', orgId, conversationId],
    enabled: !!orgId,
    queryFn: async (): Promise<ScheduledMessage[]> => {
      let q = supabase
        .from('scheduled_messages_crmecoup')
        .select('id, org_id, conversation_id, contact_id, body, scheduled_for, status, sent_at, error_message, created_at')
        .eq('org_id', orgId ?? '')
        .eq('status', 'pending')
        .order('scheduled_for', { ascending: true });
      if (conversationId) q = q.eq('conversation_id', conversationId);
      const { data, error } = await q;
      if (error) throw error;
      return (data as ScheduledMessage[]) || [];
    },
  });

  const schedule = async (input: ScheduleInput): Promise<boolean> => {
    if (!orgId) return false;
    const { error } = await supabase.from('scheduled_messages_crmecoup').insert({
      org_id: orgId,
      conversation_id: input.conversation_id ?? null,
      contact_id: input.contact_id ?? null,
      body: input.body,
      scheduled_for: input.scheduled_for,
      status: 'pending',
    } as unknown as TablesInsert<'scheduled_messages_crmecoup'>);
    if (error) {
      console.error('❌ schedule message insert failed:', error);
      return false;
    }
    qc.invalidateQueries({ queryKey: ['scheduled-messages', orgId] });
    return true;
  };

  const cancel = async (id: string): Promise<boolean> => {
    const { error } = await supabase
      .from('scheduled_messages_crmecoup')
      .update({ status: 'cancelled' })
      .eq('id', id)
      .eq('org_id', orgId ?? '');
    if (error) return false;
    qc.invalidateQueries({ queryKey: ['scheduled-messages', orgId] });
    return true;
  };

  return { scheduled, loading, schedule, cancel };
}

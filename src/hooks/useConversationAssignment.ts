import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

export function useConversationAssignment() {
  const { user } = useAuth();
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;
  const qc = useQueryClient();

  const invalidate = () => qc.invalidateQueries({ queryKey: ['conversations', orgId] });

  const takeConversation = useMutation({
    mutationFn: async (conversationId: string) => {
      if (!user) throw new Error('Sem usuario autenticado');
      const { error } = await supabase
        .from('conversations_crmecoup')
        .update({ assignee_id: user.id, status: 'open' })
        .eq('id', conversationId);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });

  const assignTo = useMutation({
    mutationFn: async ({ conversationId, userId }: { conversationId: string; userId: string }) => {
      const { error } = await supabase
        .from('conversations_crmecoup')
        .update({ assignee_id: userId, status: 'open' })
        .eq('id', conversationId);
      if (error) throw error;
      // Log de atribuicao manual (nao bloqueia fluxo — erro e logado)
      if (orgId) {
        const { error: logErr } = await supabase.from('assignment_log_crmecoup').insert({
          org_id: orgId,
          conversation_id: conversationId,
          attendant_id: userId,
          strategy_used: 'manual',
          reason: 'manual_redistribute',
        });
        if (logErr) console.error('assignment_log insert failed', logErr);
      }
    },
    onSuccess: invalidate,
  });

  const returnToAi = useMutation({
    mutationFn: async (conversationId: string) => {
      const { error } = await supabase.rpc('return_to_ai', { p_conversation_id: conversationId });
      if (error) throw error;
    },
    onSuccess: invalidate,
  });

  // Fase 39-04: pausar IA explicitamente (sem desatribuir atendente)
  const pauseAi = useMutation({
    mutationFn: async (conversationId: string) => {
      const { error } = await supabase
        .from('conversations_crmecoup')
        .update({
          is_ai_enabled: false,
          handover_reason: 'manual_pause',
          handed_over_at: new Date().toISOString(),
        })
        .eq('id', conversationId);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });

  const unassign = useMutation({
    mutationFn: async (conversationId: string) => {
      const { error } = await supabase
        .from('conversations_crmecoup')
        .update({ assignee_id: null })
        .eq('id', conversationId);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });

  const bulkAssign = useMutation({
    mutationFn: async ({ conversationIds, userId }: { conversationIds: string[]; userId: string }) => {
      const { error } = await supabase
        .from('conversations_crmecoup')
        .update({ assignee_id: userId, status: 'open' })
        .in('id', conversationIds);
      if (error) throw error;
      // Log em batch (nao bloqueia fluxo — erro e logado)
      if (orgId) {
        const rows = conversationIds.map((cid) => ({
          org_id: orgId,
          conversation_id: cid,
          attendant_id: userId,
          strategy_used: 'manual',
          reason: 'bulk_reassign' as const,
        }));
        const { error: logErr } = await supabase.from('assignment_log_crmecoup').insert(rows);
        if (logErr) console.error('assignment_log insert failed', logErr);
      }
    },
    onSuccess: invalidate,
  });

  return {
    takeConversation: takeConversation.mutateAsync,
    assignTo: assignTo.mutateAsync,
    returnToAi: returnToAi.mutateAsync,
    pauseAi: pauseAi.mutateAsync,
    unassign: unassign.mutateAsync,
    bulkAssign: bulkAssign.mutateAsync,
    isLoading:
      takeConversation.isPending ||
      assignTo.isPending ||
      returnToAi.isPending ||
      pauseAi.isPending ||
      unassign.isPending ||
      bulkAssign.isPending,
  };
}

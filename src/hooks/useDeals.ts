import { useMemo, useEffect } from 'react';
import type React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import type { TablesInsert } from '@/integrations/supabase/types';

export interface Deal {
  id: string;
  title: string;
  value?: number;
  stage_id: string;
  contact_id: string;
  assignee_id?: string;
  created_at: string;
  updated_at: string;
  org_id: string;
  pipeline_id: string;
  intent?: string;
  conversation_id?: string;
  outcome?: 'open' | 'won' | 'lost';
  loss_reason_id?: string | null;
  closed_at?: string | null;
  position?: number | null;
  /** Ajustes de total — persistidos desde migration 20260613191001 */
  discount?: number | null;
  addition?: number | null;
  freight?: number | null;
  contacts_crmecoup?: {
    name?: string;
    email?: string;
    phone?: string;
    attributes_json?: Record<string, unknown>;
  };
  stages_crmecoup?: {
    name?: string;
    position?: number;
  };
  pipelines_crmecoup?: {
    name?: string;
  };
}

/**
 * @param isDraggingRef - Ref opcional que indica se um drag está ativo.
 *   Quando true, o handler de realtime pula a invalidação de queries para
 *   evitar jank visual durante o drag (o refetch ocorre no onDragEnd).
 */
export function useDeals(isDraggingRef?: React.RefObject<boolean>) {
  const { user } = useAuth();
  const { currentOrganization } = useOrganizationContext();
  const queryClient = useQueryClient();
  const orgId = currentOrganization?.id;

  const queryKey = useMemo(() => ['deals', orgId], [orgId]);

  const {
    data: deals = [],
    isLoading: loading,
    error: queryError,
    refetch: fetchDeals,
  } = useQuery<Deal[]>({
    queryKey,
    enabled: !!user && !!orgId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('deals_crmecoup')
        .select(`
          *,
          contacts_crmecoup(name, email, phone, attributes_json),
          stages_crmecoup(name, position),
          pipelines_crmecoup(name)
        `)
        .eq('org_id', orgId ?? '')
        .order('position', { ascending: true, nullsFirst: false })
        .order('created_at', { ascending: false });

      if (error) throw error;
      return (data || []) as unknown as Deal[];
    },
  });

  // Realtime subscription: reflect external changes (other tabs / triggers) without polling.
  // Guard: the moveDeal mutation uses optimistic update + onSettled invalidation;
  // this subscription only adds external changes. Dedup is idempotent (same data re-fetched).
  useEffect(() => {
    if (!orgId) return;
    const channel = supabase
      .channel(`deals-board-${orgId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'deals_crmecoup', filter: `org_id=eq.${orgId}` },
        () => {
          // Guard: não invalida durante drag para evitar jank visual.
          // O onDragEnd já invalida o cache via reorderDeals/moveDeal mutations.
          if (isDraggingRef?.current) return;
          queryClient.invalidateQueries({ queryKey });
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [orgId, queryClient, queryKey, isDraggingRef]);

  const createDealMutation = useMutation({
    mutationFn: async (dealData: Omit<Deal, 'id' | 'created_at' | 'updated_at'> & Record<string, unknown>) => {
      const { data, error } = await supabase
        .from('deals_crmecoup')
        .insert({ ...dealData, org_id: orgId } as unknown as TablesInsert<'deals_crmecoup'>)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey });
    },
  });

  const updateDealMutation = useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Partial<Deal> }) => {
      const { data, error } = await supabase
        .from('deals_crmecoup')
        .update(updates)
        .eq('id', id)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey });
    },
  });

  const deleteDealMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('deals_crmecoup')
        .delete()
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey });
    },
  });

  const moveDealMutation = useMutation({
    mutationFn: async ({ dealId, newStageId }: { dealId: string; newStageId: string }) => {
      const { data, error } = await supabase
        .from('deals_crmecoup')
        .update({ stage_id: newStageId })
        .eq('id', dealId)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onMutate: async ({ dealId, newStageId }) => {
      await queryClient.cancelQueries({ queryKey });
      const previousDeals = queryClient.getQueryData<Deal[]>(queryKey);
      queryClient.setQueryData<Deal[]>(queryKey, (old) =>
        old?.map((deal) =>
          deal.id === dealId ? { ...deal, stage_id: newStageId } : deal
        )
      );
      return { previousDeals };
    },
    onError: (_err, _variables, context) => {
      if (context?.previousDeals) {
        queryClient.setQueryData(queryKey, context.previousDeals);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey });
    },
  });

  const setDealOutcomeMutation = useMutation({
    mutationFn: async ({ id, outcome, lossReasonId }: { id: string; outcome: 'open' | 'won' | 'lost'; lossReasonId?: string | null }) => {
      const updates: Record<string, unknown> = {
        outcome,
        closed_at: outcome === 'open' ? null : new Date().toISOString(),
        loss_reason_id: outcome === 'lost' ? (lossReasonId ?? null) : null,
      };
      const { data, error } = await supabase
        .from('deals_crmecoup')
        .update(updates)
        .eq('id', id)
        .select('id')
        .single();
      if (error) throw error;
      if (!data) throw new Error('Nenhuma linha atualizada — verifique suas permissões.');
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey }),
  });

  // Fase 89: mover 1..N deals pra um estágio de QUALQUER pipeline (um UPDATE em lote).
  // position zerada — os deals entram no fim da coluna destino; reorder ajusta depois.
  const moveDealsToPipelineMutation = useMutation({
    mutationFn: async ({ dealIds, pipelineId, stageId }: { dealIds: string[]; pipelineId: string; stageId: string }) => {
      const { error } = await supabase
        .from('deals_crmecoup')
        .update({ pipeline_id: pipelineId, stage_id: stageId, position: null })
        .in('id', dealIds);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey });
    },
  });

  const reorderDealsMutation = useMutation({
    mutationFn: async (updates: { id: string; position: number; stage_id?: string }[]) => {
      await Promise.all(
        updates.map((u) => {
          const patch: Record<string, unknown> = { position: u.position };
          if (u.stage_id) patch.stage_id = u.stage_id;
          return supabase.from('deals_crmecoup').update(patch).eq('id', u.id);
        })
      );
    },
    onMutate: async (updates) => {
      await queryClient.cancelQueries({ queryKey });
      const prev = queryClient.getQueryData<Deal[]>(queryKey);
      queryClient.setQueryData<Deal[]>(queryKey, (old) =>
        old?.map((d) => {
          const u = updates.find((x) => x.id === d.id);
          return u ? { ...d, position: u.position, ...(u.stage_id ? { stage_id: u.stage_id } : {}) } : d;
        })
      );
      return { prev };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(queryKey, ctx.prev);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });

  const createDealFromConversationMutation = useMutation({
    mutationFn: async ({ conversationId, contactId, dealData }: {
      conversationId: string;
      contactId: string;
      dealData: Partial<Omit<Deal, 'id' | 'created_at' | 'updated_at' | 'conversation_id' | 'contact_id'>>
    }) => {
      const { data: conversation, error: convError } = await supabase
        .from('conversations_crmecoup')
        .select(`
          *,
          contacts_crmecoup(name),
          channels_crmecoup(type)
        `)
        .eq('id', conversationId)
        .single();

      if (convError) throw convError;

      const conversationData = conversation as unknown as { contacts_crmecoup?: { name?: string }; channels_crmecoup?: { type?: string } };
      const contactName = conversationData.contacts_crmecoup?.name || 'Contato';
      const channelType = conversationData.channels_crmecoup?.type || 'Conversa';
      const channelLabel =
        channelType === 'whatsapp' ? 'WhatsApp' :
        channelType === 'email' ? 'Email' :
        channelType === 'ig' ? 'Instagram' :
        'Conversa';

      const defaultTitle = `${contactName} - ${channelLabel}`;

      const dealPayload = {
        ...dealData,
        contact_id: contactId,
        conversation_id: conversationId,
        org_id: orgId,
        title: dealData.title || defaultTitle,
        value: dealData.value || 0,
      };

      const { data, error } = await supabase
        .from('deals_crmecoup')
        .insert(dealPayload as unknown as TablesInsert<'deals_crmecoup'>)
        .select()
        .single();

      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey });
    },
  });

  return {
    deals,
    loading,
    error: queryError ? (queryError as Error).message : null,
    fetchDeals,
    createDeal: createDealMutation.mutateAsync as (dealData: Omit<Deal, 'id' | 'created_at' | 'updated_at'>) => Promise<Deal>,
    updateDeal: (id: string, updates: Partial<Deal>) => updateDealMutation.mutateAsync({ id, updates }),
    deleteDeal: deleteDealMutation.mutateAsync,
    moveDeal: (dealId: string, newStageId: string) => moveDealMutation.mutateAsync({ dealId, newStageId }),
    moveDealsToPipeline: (dealIds: string[], pipelineId: string, stageId: string) =>
      moveDealsToPipelineMutation.mutateAsync({ dealIds, pipelineId, stageId }),
    setDealOutcome: (id: string, outcome: 'open' | 'won' | 'lost', lossReasonId?: string | null) =>
      setDealOutcomeMutation.mutateAsync({ id, outcome, lossReasonId }),
    reorderDeals: (updates: { id: string; position: number; stage_id?: string }[]) =>
      reorderDealsMutation.mutateAsync(updates),
    createDealFromConversation: (conversationId: string, contactId: string, dealData: Partial<Deal>) =>
      createDealFromConversationMutation.mutateAsync({ conversationId, contactId, dealData }),
  };
}

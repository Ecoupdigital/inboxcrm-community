import { useEffect, useMemo, useCallback } from 'react';
import { useQuery, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { ConversationFilter, ConversationSort } from '@/components/inbox/ConversationFilters';
import { Conversation } from './conversations/types';
import type { TablesUpdate } from '@/integrations/supabase/types';
import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import {
  fetchConversations,
  fetchConversationById,
  filterAndSortConversations,
  calculateConversationCounts
} from './conversations/utils';

const PAGE_LIMIT = 30;

export type { Conversation };

export function useConversations(filters?: ConversationFilter, sort?: ConversationSort) {
  const { user } = useAuth();
  const { currentOrganization } = useOrganizationContext();
  const queryClient = useQueryClient();
  const orgId = currentOrganization?.id;

  // RV-001 (perf): flag default OFF. ON desliga o full-load de TODAS as conversas
  // (`fetchConversations`) — a lista já roda 100% server-side via list_conversations_page.
  // OFF = comportamento idêntico ao atual (zero regressão para orgs sem a flag).
  const pagedOnly = useFeatureFlag('inbox_paged_only');

  const queryKey = useMemo(() => ['conversations', orgId] as const, [orgId]);
  const countsKey = useMemo(() => ['conversation-counts', orgId] as const, [orgId]);
  // Fase 70-03: chave de paginação inclui filtros para cache separado por filtro ativo
  const pageKey = useMemo(() => ['conversations-page', orgId, filters?.status, filters?.channel,
    filters?.assignee, filters?.readStatus, filters?.waiting,
    filters?.priority, filters?.tagIds,
    filters?.dateFrom, filters?.dateTo] as const,
    [orgId, filters]);

  const {
    data: conversations = [],
    isLoading,
    error,
    refetch,
  } = useQuery<Conversation[], Error>({
    queryKey,
    // RV-001: full-load só roda quando a flag está OFF (default). Com a flag ON, os consumidores
    // do array completo (nav por teclado, ForwardDialog) caem no pagedConversations.
    enabled: !!user && !!orgId && !pagedOnly,
    queryFn: () =>
      fetchConversations(
        orgId!,
        user?.id,
        user?.user_metadata?.name
      ),
    staleTime: 30_000,
  });

  // Fase 70-03: counts server-side via RPC (não dependem de carregar todas as conversas)
  const {
    data: serverCounts,
  } = useQuery({
    queryKey: countsKey,
    enabled: !!user && !!orgId,
    staleTime: 15_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error: err } = await (supabase.rpc as any)('get_conversation_counts');
      if (err) return null;
      // Mapear snake_case → camelCase
      return data?.[0] ? {
        total: data[0].total ?? 0,
        open: data[0].open ?? 0,
        assigned: data[0].assigned ?? 0,
        closed: data[0].closed ?? 0,
        snoozed: data[0].snoozed ?? 0,
        unread: data[0].unread ?? 0,
        unassigned: data[0].unassigned ?? 0,
        waiting: data[0].waiting ?? 0,
        myAssigned: data[0].my_assigned ?? 0,
      } : null;
    },
  });

  // Fase 70-03: paginação por cursor via list_conversations_page
  const {
    data: pagedData,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: pageKey,
    enabled: !!user && !!orgId,
    staleTime: 30_000,
    initialPageParam: null as { ts: string; id: string } | null,
    queryFn: async ({ pageParam }) => {
      const f = filters ?? {};
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error: err } = await (supabase.rpc as any)('list_conversations_page', {
        p_status: f.status && f.status !== 'all' ? f.status : null,
        p_channel_id: f.channel && f.channel !== 'all' ? f.channel : null,
        p_assignee: f.assignee && f.assignee !== 'all' ? f.assignee : null,
        p_read: f.readStatus && f.readStatus !== 'all' ? f.readStatus : null,
        p_waiting: f.waiting === true,
        p_priority: f.priority ?? null,
        p_tag_ids: (f.tagIds?.length ?? 0) > 0 ? f.tagIds : null,
        p_date_from: f.dateFrom ?? null,
        p_date_to: f.dateTo ?? null,
        p_cursor_ts: pageParam?.ts ?? null,
        p_cursor_id: pageParam?.id ?? null,
        p_limit: PAGE_LIMIT,
      });
      if (err) throw err;
      return (data ?? []) as Conversation[];
    },
    getNextPageParam: (lastPage) => {
      if (!lastPage || lastPage.length < PAGE_LIMIT) return undefined;
      const last = lastPage[lastPage.length - 1];
      // RV-001: aba Aguardando ordena por waiting_since ASC — cursor deve usar waiting_since,
      // nao last_message_at, para que a pagina 2+ nao pule/sobrepoe registros.
      if (filters?.waiting === true) {
        return last?.waiting_since
          ? { ts: last.waiting_since, id: last.id }
          : undefined;
      }
      return last?.last_message_at
        ? { ts: last.last_message_at, id: last.id }
        : undefined;
    },
  });

  // Real-time subscription: write to React Query cache
  useEffect(() => {
    if (!user || !orgId) return;

    const conversationsChannel = supabase
      .channel(`conversations-changes-${orgId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'conversations_crmecoup',
          filter: `org_id=eq.${orgId}`,
        },
        () => {
          queryClient.invalidateQueries({ queryKey });
          // RV-001: no modo paginado, a fonte é o pageKey/countsKey — manter frescos.
          if (pagedOnly) {
            queryClient.invalidateQueries({ queryKey: pageKey });
            queryClient.invalidateQueries({ queryKey: countsKey });
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'conversations_crmecoup',
          filter: `org_id=eq.${orgId}`,
        },
        (payload) => {
          // RV-001: modo paginado não mantém o cache full-load; invalida as fontes server-side.
          if (pagedOnly) {
            queryClient.invalidateQueries({ queryKey: pageKey });
            queryClient.invalidateQueries({ queryKey: countsKey });
            return;
          }
          const current = queryClient.getQueryData<Conversation[]>(queryKey);
          // Soft-deletada: remover do cache
          if (payload.new.deleted_at) {
            queryClient.setQueryData<Conversation[]>(queryKey, (old) =>
              old ? old.filter((c) => c.id !== payload.new.id) : old
            );
            return;
          }
          // Fase 62 INBOX-02/05: conversa UNDELETADA nao esta no cache (foi removida no
          // delete) — map() nao re-adiciona. Invalidate refaz o fetch com joins completos.
          if (current && !current.some((c) => c.id === payload.new.id)) {
            queryClient.invalidateQueries({ queryKey });
            return;
          }
          queryClient.setQueryData<Conversation[]>(queryKey, (old) => {
            if (!old) return old;
            return old.map((conv) =>
              conv.id === payload.new.id
                ? {
                    ...conv,
                    ...payload.new,
                    status: payload.new.status as 'open' | 'closed' | 'assigned',
                  }
                : conv
            );
          });
        }
      )
      .subscribe();

    const messagesChannel = supabase
      .channel(`messages-for-conversations-${orgId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages_crmecoup',
          filter: `org_id=eq.${orgId}`,
        },
        (payload) => {
          const newMessage = payload.new;

          // RV-001: modo paginado — invalida pageKey/countsKey (a lista/nav vêm do server).
          if (pagedOnly) {
            queryClient.invalidateQueries({ queryKey: pageKey });
            queryClient.invalidateQueries({ queryKey: countsKey });
            return;
          }

          // BUG-FIX: mensagem para conversa que NAO esta na lista (nova ou
          // undeletada via deleted_at->null) -> o map abaixo nao a adiciona.
          // Refetch pra traze-la de volta (senao inbound numa conversa excluida
          // nao a faz reaparecer na lista regular via realtime).
          const currentForMsg = queryClient.getQueryData<Conversation[]>(queryKey);
          if (currentForMsg && !currentForMsg.some((c) => c.id === newMessage.conversation_id)) {
            queryClient.invalidateQueries({ queryKey });
            queryClient.invalidateQueries({ queryKey: pageKey });
            queryClient.invalidateQueries({ queryKey: countsKey });
            return;
          }

          queryClient.setQueryData<Conversation[]>(queryKey, (old) => {
            if (!old) return old;
            return old
              .map((conv) => {
                if (conv.id === newMessage.conversation_id) {
                  // Fase 70-02: incrementar unread_count em tempo real para inbound não-privado
                  const isInbound = newMessage.direction === 'in' && !newMessage.private;
                  return {
                    ...conv,
                    last_message_at: newMessage.created_at,
                    updated_at: newMessage.created_at,
                    unread_count: isInbound
                      ? (conv.unread_count ?? 0) + 1
                      : conv.unread_count,
                    last_message: {
                      id: newMessage.id,
                      body: newMessage.body,
                      direction: newMessage.direction as 'in' | 'out',
                      created_at: newMessage.created_at,
                    },
                  };
                }
                return conv;
              })
              .sort((a, b) => {
                const aTime = new Date(a.last_message_at || a.created_at).getTime();
                const bTime = new Date(b.last_message_at || b.created_at).getTime();
                return bTime - aTime;
              });
          });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(conversationsChannel);
      supabase.removeChannel(messagesChannel);
    };
  }, [user, orgId, queryClient, queryKey, pagedOnly, pageKey, countsKey]);

  // Mutation helpers — they invalidate the cache so real-time doesn't have to catch up
  const invalidate = useCallback(() => {
    queryClient.invalidateQueries({ queryKey });
  }, [queryClient, queryKey]);

  const createConversation = useCallback(
    async (conversationData: {
      contact_id: string;
      channel_id: string;
      org_id: string;
      status?: string;
    }) => {
      const { data, error: err } = await supabase
        .from('conversations_crmecoup')
        .insert({
          ...conversationData,
          status: conversationData.status || 'open',
        })
        .select()
        .single();
      if (err) throw err;
      invalidate();
      return data;
    },
    [invalidate]
  );

  const updateConversation = useCallback(
    async (id: string, updates: Partial<Conversation>) => {
      const { data, error: err } = await supabase
        .from('conversations_crmecoup')
        // RV-006: Conversation inclui campos joined/computados (não-coluna); o update aceita só
        // colunas reais — cast para o tipo gerado da tabela (sem `any`, sem @ts-nocheck).
        .update(updates as TablesUpdate<'conversations_crmecoup'>)
        .eq('id', id)
        .select()
        .single();
      if (err) throw err;
      return data;
    },
    []
  );

  const assignConversation = useCallback(
    async (conversationId: string, assigneeId: string) => {
      await updateConversation(conversationId, {
        assignee_id: assigneeId,
        status: 'assigned',
      });
    },
    [updateConversation]
  );

  const unassignConversation = useCallback(
    async (conversationId: string) => {
      await updateConversation(conversationId, {
        assignee_id: null,
        status: 'open',
      } as unknown as Partial<Conversation>);
    },
    [updateConversation]
  );

  const closeConversation = useCallback(
    async (conversationId: string) => {
      await updateConversation(conversationId, { status: 'closed' });
    },
    [updateConversation]
  );

  const reopenConversation = useCallback(
    async (conversationId: string) => {
      await updateConversation(conversationId, { status: 'open' });
    },
    [updateConversation]
  );

  const deleteConversation = useCallback(
    async (conversationId: string) => {
      // Soft delete via deleted_at
      const now = new Date().toISOString();
      const { error: err } = await supabase
        .from('conversations_crmecoup')
        .update({ deleted_at: now, updated_at: now } as TablesUpdate<'conversations_crmecoup'>)
        .eq('id', conversationId);
      if (err) throw err;
      // Optimistically remove from cache
      queryClient.setQueryData<Conversation[]>(queryKey, (old) =>
        old ? old.filter((conv) => conv.id !== conversationId) : old
      );
    },
    [queryClient, queryKey]
  );

  const markAsRead = useCallback(
    async (conversationId: string) => {
      // Fase 70-02: usar RPC mark_conversation_read (per-user last_read_at + zera agregado)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error: err } = await (supabase.rpc as any)('mark_conversation_read', {
        p_conversation_id: conversationId,
      });
      if (err) throw err;
      queryClient.setQueryData<Conversation[]>(queryKey, (old) =>
        old
          ? old.map((conv) =>
              conv.id === conversationId
                ? { ...conv, is_read: true, unread_count: 0 }
                : conv
            )
          : old
      );
    },
    [queryClient, queryKey]
  );

  const markAsUnread = useCallback(
    async (conversationId: string) => {
      const { error: err } = await supabase
        .from('conversations_crmecoup')
        .update({ is_read: false })
        .eq('id', conversationId);
      if (err) throw err;
      // Fase 70-02: hint visual de 1 não-lida (não há RPC de "marcar não-lido" per-user)
      queryClient.setQueryData<Conversation[]>(queryKey, (old) =>
        old
          ? old.map((conv) =>
              conv.id === conversationId
                ? { ...conv, is_read: false, unread_count: conv.unread_count || 1 }
                : conv
            )
          : old
      );
    },
    [queryClient, queryKey]
  );

  const forceRefresh = useCallback(() => {
    refetch();
  }, [refetch]);

  // Busca uma conversa direto por id (independente de filtro/aba/paginação),
  // escopada à org ativa. Sem org ativa, não há o que buscar.
  const getConversationById = useCallback(
    (conversationId: string) =>
      orgId
        ? fetchConversationById(conversationId, orgId, user?.id, user?.user_metadata?.name)
        : Promise.resolve(null),
    [orgId, user?.id, user?.user_metadata?.name]
  );

  // Client-side filtering & sorting
  const filteredAndSortedConversations = useMemo(() => {
    return filterAndSortConversations(conversations, filters, sort, user?.id);
  }, [conversations, filters, sort, user?.id]);

  // Fase 70-03: counts server-side têm prioridade; fallback para client-side
  const conversationCounts = useMemo(() => {
    if (serverCounts) return serverCounts;
    return calculateConversationCounts(conversations, user?.id);
  }, [serverCounts, conversations, user?.id]);

  // Fase 70-03: conversas paginadas (flatten de todas as páginas carregadas)
  const pagedConversations = useMemo(() => {
    if (!pagedData) return [];
    // BUG-FIX: list_conversations_page retorna campos FLAT (contact_name,
    // contact_phone, channel_type...), mas o render e a busca por nome/email/
    // telefone esperam o shape ANINHADO (contacts_crmecoup/channels_crmecoup).
    // Sem normalizar, em modo paginado (flag inbox_paged_only) o nome cai pro
    // fallback "Contato <id>" e a busca por contato nao acha nada.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return pagedData.pages.flat().map((c: any) => ({
      ...c,
      contacts_crmecoup: c.contacts_crmecoup ?? {
        id: c.contact_id,
        name: c.contact_name ?? undefined,
        email: c.contact_email ?? undefined,
        phone: c.contact_phone ?? undefined,
        avatar_url: c.contact_avatar_url ?? undefined,
      },
      channels_crmecoup: c.channels_crmecoup ?? {
        id: c.channel_id,
        type: c.channel_type,
        provider: c.channel_provider,
      },
    }));
  }, [pagedData]);

  return {
    // RV-001: com a flag ON, os consumidores do array completo (nav teclado, ForwardDialog)
    // recebem o pagedConversations; a lista já usa pagedConversations diretamente. Flag OFF
    // (default) mantém o full-load filtrado — comportamento idêntico ao atual.
    conversations: pagedOnly ? pagedConversations : filteredAndSortedConversations,
    allConversations: conversations,
    // Fase 70-03: página atual da lista paginada (exposta para consumidores que precisam de paginação)
    pagedConversations,
    loadMore: fetchNextPage,
    hasMore: hasNextPage ?? false,
    loadingMore: isFetchingNextPage,
    loading: isLoading,
    error: error?.message ?? null,
    conversationCounts,
    fetchConversations: refetch,
    forceRefresh,
    getConversationById,
    createConversation,
    updateConversation,
    assignConversation,
    unassignConversation,
    closeConversation,
    reopenConversation,
    deleteConversation,
    markAsRead,
    markAsUnread,
  };
}

import { useEffect, useCallback, useRef, useMemo } from 'react';
import { useInfiniteQuery, useQueryClient, InfiniteData } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useRealtimeConnection } from '@/hooks/useRealtimeConnection';

export interface Message {
  id: string;
  conversation_id: string;
  direction: 'in' | 'out';
  body: string;
  status: 'queued' | 'sending' | 'sent' | 'delivered' | 'read' | 'failed';
  provider_message_id?: string;
  media_url?: string;
  media_type?: string;
  error_json?: Record<string, unknown>;
  created_at: string;
  // Fase 5: acoes de mensagem
  reply_to_id?: string | null;
  reply_to_message_id?: string | null;
  reactions?: Array<{
    emoji: string;
    sender_id: string;
    sender_name?: string;
    timestamp: number;
  }>;
  edited_at?: string | null;
  edit_history?: Array<{ previous_body: string; edited_at: string }>;
  is_forwarded?: boolean;
  deleted_at?: string | null;
  private?: boolean;
  // Fase 12: link previews
  link_preview?: Array<{
    url: string;
    title?: string;
    description?: string;
    image?: string;
    site_name?: string;
    fetched_at?: string;
  }> | null;
  // Fase 12: activity messages
  message_type?: 'message' | 'activity' | 'system';
  // Marcador de mensagem enviada por automação/IA (badge interno de IA no inbox)
  metadata_json?: { automation_sent?: boolean; [key: string]: unknown } | null;
}

interface MessagePage {
  messages: Message[];
  nextCursor: string | null; // oldest message timestamp in this page (for load-more)
}

const PAGE_SIZE = 50;

/**
 * Fetch a page of messages for a conversation.
 * Uses cursor-based pagination: passing `cursor` loads messages older than it.
 */
async function fetchMessagePage(
  conversationId: string,
  cursor?: string
): Promise<MessagePage> {
  let query = supabase
    .from('messages_crmecoup')
    .select('*')
    .eq('conversation_id', conversationId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(PAGE_SIZE);

  if (cursor) {
    query = query.lt('created_at', cursor);
  }

  const { data, error } = await query;
  if (error) throw error;

  const raw = (data || []) as Array<Record<string, unknown>>;
  const formatted = raw
    .map((msg) => ({
      ...(msg as unknown as Message),
      direction: msg.direction as 'in' | 'out',
      status: msg.status as Message['status'],
    }))
    .reverse(); // chronological order within page

  return {
    messages: formatted,
    nextCursor:
      formatted.length === PAGE_SIZE && formatted.length > 0
        ? formatted[0].created_at
        : null,
  };
}

export function useMessages(conversationId?: string) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const prevConnectionStatusRef = useRef<string>('connecting');
  const { status: connectionStatus } = useRealtimeConnection();

  const queryKey = useMemo(
    () => ['messages', conversationId] as const,
    [conversationId]
  );

  const infiniteQuery = useInfiniteQuery<
    MessagePage,
    Error,
    InfiniteData<MessagePage>,
    readonly [string, string | undefined],
    string | undefined
  >({
    queryKey,
    enabled: !!user && !!conversationId,
    initialPageParam: undefined,
    queryFn: async ({ pageParam }) => {
      if (!conversationId) return { messages: [], nextCursor: null };
      return fetchMessagePage(conversationId, pageParam);
    },
    // For cursor pagination: `getPreviousPageParam` lets us load OLDER pages.
    // pages[0] is the OLDEST page after fetchPreviousPage prepends; the last page is the most recent.
    getNextPageParam: () => undefined, // no "newer" pagination — realtime handles that
    getPreviousPageParam: (firstPage) => firstPage.nextCursor ?? undefined,
    staleTime: 30_000,
  });

  // Flatten pages into a single chronological array.
  // TanStack Query v5: fetchPreviousPage PREPENDS older pages, so data.pages is
  // already ordered [oldestPage, ..., newestPage] and each page is internally
  // chronological (see .reverse() in fetchMessagePage). No extra reverse needed.
  const messages = useMemo(() => {
    const pages = infiniteQuery.data?.pages ?? [];
    if (pages.length === 0) return [];
    return pages.flatMap((p) => p.messages);
  }, [infiniteQuery.data?.pages]);

  // Setup real-time subscription
  useEffect(() => {
    if (!user || !conversationId) return;

    // Cleanup previous channel
    if (channelRef.current) {
      supabase.removeChannel(channelRef.current);
      channelRef.current = null;
    }

    const channel = supabase
      .channel(`messages-${conversationId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages_crmecoup',
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const newMessage = {
            ...payload.new,
            direction: payload.new.direction as 'in' | 'out',
            status: payload.new.status as Message['status'],
          } as Message;

          // Update React Query cache: append to the LAST page (newest).
          // pages[0] becomes the OLDEST page after fetchPreviousPage prepends.
          queryClient.setQueryData<InfiniteData<MessagePage>>(queryKey, (old) => {
            if (!old || old.pages.length === 0) return old;
            // Skip if already present in ANY page
            if (old.pages.some((p) => p.messages.some((m) => m.id === newMessage.id))) return old;
            const lastIdx = old.pages.length - 1;
            const updatedLastPage: MessagePage = {
              ...old.pages[lastIdx],
              messages: [...old.pages[lastIdx].messages, newMessage],
            };
            return {
              ...old,
              pages: [...old.pages.slice(0, lastIdx), updatedLastPage],
            };
          });
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'messages_crmecoup',
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const updated = {
            ...payload.new,
            direction: payload.new.direction as 'in' | 'out',
            status: payload.new.status as Message['status'],
          } as Message;

          queryClient.setQueryData<InfiniteData<MessagePage>>(queryKey, (old) => {
            if (!old) return old;
            return {
              ...old,
              pages: old.pages.map((page) => ({
                ...page,
                messages: page.messages.map((m) =>
                  m.id === updated.id ? updated : m
                ),
              })),
            };
          });
        }
      )
      .subscribe();

    channelRef.current = channel;

    return () => {
      supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [user, conversationId, queryClient, queryKey]);

  // When reconnecting after disconnect, refetch the most recent page to close the gap
  useEffect(() => {
    const prev = prevConnectionStatusRef.current;
    if (
      connectionStatus === 'connected' &&
      (prev === 'disconnected' || prev === 'error')
    ) {
      infiniteQuery.refetch();
    }
    prevConnectionStatusRef.current = connectionStatus;
  }, [connectionStatus, infiniteQuery]);

  // Load older messages by fetching the previous page
  const loadMoreMessages = useCallback(() => {
    if (infiniteQuery.hasPreviousPage && !infiniteQuery.isFetchingPreviousPage) {
      infiniteQuery.fetchPreviousPage();
    }
  }, [infiniteQuery]);

  // Create a message in DB (real-time subscription will update the cache)
  const sendMessage = async (messageData: {
    conversation_id: string;
    body: string;
    direction: 'in' | 'out';
    media_url?: string | null;
    media_type?: string | null;
    reply_to_id?: string | null;
    is_forwarded?: boolean;
    private?: boolean;
  }) => {
    // Resolver org_id e contact_id via conversation (messages_crmecoup tem ambos NOT NULL)
    const { data: conv, error: convErr } = await supabase
      .from('conversations_crmecoup')
      .select('org_id, contact_id')
      .eq('id', messageData.conversation_id)
      .single();
    if (convErr || !conv) {
      throw new Error(`sendMessage: conversation ${messageData.conversation_id} not found`);
    }

    const { data, error } = await supabase
      .from('messages_crmecoup')
      .insert({
        ...messageData,
        org_id: conv.org_id,
        contact_id: conv.contact_id,
        status: 'queued',
      })
      .select()
      .single();

    if (error) throw error;

    // Update conversation's last_message_at
    await supabase
      .from('conversations_crmecoup')
      .update({
        last_message_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', messageData.conversation_id);

    return data;
  };

  const updateMessageStatus = async (
    messageId: string,
    status: Message['status']
  ) => {
    const { data, error } = await supabase
      .from('messages_crmecoup')
      .update({ status })
      .eq('id', messageId)
      .select()
      .single();

    if (error) throw error;
    return data;
  };

  const markAsRead = async (messageIds: string[]) => {
    const { error } = await supabase
      .from('messages_crmecoup')
      .update({ status: 'read' })
      .in('id', messageIds)
      .eq('direction', 'in');

    if (error) throw error;
  };

  return {
    messages,
    loading: infiniteQuery.isLoading,
    loadingMore: infiniteQuery.isFetchingPreviousPage,
    hasMore: !!infiniteQuery.hasPreviousPage,
    error: infiniteQuery.error?.message ?? null,
    fetchMessages: () => infiniteQuery.refetch(),
    forceRefresh: () => infiniteQuery.refetch(),
    loadMoreMessages,
    sendMessage,
    updateMessageStatus,
    markAsRead,
  };
}

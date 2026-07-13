// Fase 70-01: busca server-side full-text em mensagens (INBOX-MEL-01)
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

export interface SearchResult {
  message_id: string;
  conversation_id: string;
  contact_id: string;
  contact_name: string | null;
  channel_id: string | null;
  body: string | null;
  snippet: string | null;
  direction: 'in' | 'out';
  created_at: string;
  rank: number;
}

export interface SearchFilters {
  channelId?: string | null;
  dateFrom?: string | null; // ISO
  dateTo?: string | null;   // ISO
}

/**
 * Busca full-text server-side sobre todo o histórico de mensagens da org.
 * Ativa quando query.trim().length >= 3.
 * Usa RPC search_conversations (Fase 70-01, GIN tsvector portuguese).
 */
export function useConversationSearch(query: string, filters?: SearchFilters) {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;
  const enabled = !!orgId && query.trim().length >= 3;

  return useQuery<SearchResult[]>({
    queryKey: [
      'conversation-search',
      orgId,
      query.trim(),
      filters?.channelId ?? null,
      filters?.dateFrom ?? null,
      filters?.dateTo ?? null,
    ],
    enabled,
    staleTime: 15_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.rpc as any)('search_conversations', {
        p_query: query.trim(),
        p_channel_id: filters?.channelId ?? null,
        p_date_from: filters?.dateFrom ?? null,
        p_date_to: filters?.dateTo ?? null,
        p_limit: 30,
        p_offset: 0,
      });
      if (error) throw error;
      return (data ?? []) as SearchResult[];
    },
  });
}

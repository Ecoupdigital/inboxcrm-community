import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { Contact } from './useContacts';

export interface ContactsSearchParams {
  search?: string;
  page: number;
  pageSize: number;
  tagIds?: string[];
  source?: string | null;
  createdAfter?: string | null;
  createdBefore?: string | null;
}

export interface ContactsSearchResult {
  rows: Contact[];
  total: number;
}

/**
 * Hook React Query paginado que chama o RPC search_contacts (72-01).
 * Usa placeholderData para manter a página anterior durante o fetch (sem flicker).
 */
export function useContactsSearch(params: ContactsSearchParams) {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;

  return useQuery<ContactsSearchResult>({
    queryKey: ['contacts-search', orgId, params],
    enabled: !!orgId,
    // Mantém os dados da página anterior enquanto carrega a próxima (sem flicker de paginação)
    placeholderData: (prev) => prev,
    queryFn: async (): Promise<ContactsSearchResult> => {
      const { data, error } = await supabase.rpc('search_contacts', {
        p_org_id: orgId ?? '',
        p_search: params.search || undefined,
        p_limit: params.pageSize,
        p_offset: (params.page - 1) * params.pageSize,
        p_tag_ids: params.tagIds?.length ? params.tagIds : undefined,
        p_source: params.source || undefined,
        p_created_after: params.createdAfter || undefined,
        p_created_before: params.createdBefore || undefined,
      });

      if (error) throw error;

      const result = data as { rows: Contact[]; total: number } | null;
      return {
        rows: (result?.rows ?? []) as Contact[],
        total: (result?.total ?? 0) as number,
      };
    },
  });
}

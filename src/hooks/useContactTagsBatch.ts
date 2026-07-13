/**
 * useContactTagsBatch (72-04)
 * Busca tags de múltiplos contatos em UMA única query (evita N queries).
 * Retorna Record<contactId, Tag[]>.
 *
 * Usado pela ContactsTableView quando flag contacts_unified_tags está ON.
 */

import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { Tag } from './useTags';

export function useContactTagsBatch(contactIds: string[]) {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;

  return useQuery<Record<string, Tag[]>>({
    queryKey: ['contact-tags-batch', orgId, contactIds],
    enabled: !!orgId && contactIds.length > 0,
    staleTime: 30_000,
    queryFn: async (): Promise<Record<string, Tag[]>> => {
      // 1 query: contact_tags_crmecoup + join tags_crmecoup WHERE contact_id = ANY(ids)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as unknown as any)
        .from('contact_tags_crmecoup')
        .select('contact_id, tags_crmecoup!inner(id, org_id, name, color, description, created_at)')
        .in('contact_id', contactIds)
        .eq('org_id', orgId);

      if (error) throw error;

      const result: Record<string, Tag[]> = {};
      for (const row of (data ?? []) as Array<{ contact_id: string; tags_crmecoup: Tag }>) {
        const cid = row.contact_id;
        if (!result[cid]) result[cid] = [];
        result[cid].push(row.tags_crmecoup);
      }
      return result;
    },
  });
}

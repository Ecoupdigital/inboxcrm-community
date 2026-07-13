import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

export interface ApiKey {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  is_active: boolean;
  last_used_at: string | null;
  created_at: string;
}

/**
 * Fase 76-08 (UI): gerencia API keys da API pública. key_hash NUNCA é lido (omitido no
 * select). create_api_key retorna a key em plaintext uma única vez.
 */
export function useApiKeys() {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;
  const qc = useQueryClient();

  const { data: keys = [], isLoading: loading } = useQuery({
    queryKey: ['api-keys', orgId],
    enabled: !!orgId,
    queryFn: async (): Promise<ApiKey[]> => {
      const { data, error } = await supabase
        .from('api_keys_crmecoup')
        .select('id, name, key_prefix, scopes, is_active, last_used_at, created_at')
        .eq('org_id', orgId ?? '')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data as ApiKey[]) || [];
    },
  });

  /** Retorna a key em PLAINTEXT (mostrar uma única vez) ou null em erro. */
  const createKey = async (name: string): Promise<string | null> => {
    if (!orgId) return null;
    const { data, error } = await supabase.rpc('create_api_key', { p_org_id: orgId, p_name: name });
    if (error) return null;
    const row = Array.isArray(data) ? data[0] : data;
    qc.invalidateQueries({ queryKey: ['api-keys', orgId] });
    return row?.api_key ?? null;
  };

  const revokeKey = async (id: string): Promise<boolean> => {
    const { error } = await supabase.from('api_keys_crmecoup').update({ is_active: false }).eq('id', id).eq('org_id', orgId ?? '');
    if (error) return false;
    qc.invalidateQueries({ queryKey: ['api-keys', orgId] });
    return true;
  };

  return { keys, loading, createKey, revokeKey };
}

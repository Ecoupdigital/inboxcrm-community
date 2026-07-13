/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';

export interface Tag {
  id: string;
  org_id: string;
  name: string;
  color: string;
  description: string | null;
  created_at: string;
}

export type TagInsert = Omit<Tag, 'id' | 'org_id' | 'created_at'>;
export type TagUpdate = Partial<TagInsert>;

// -----------------------------------------------------------------------------
// Hook principal (compat) — estado local + mutations CRUD de tags.
// Mantido no mesmo formato usado por TagsSettings (fetchTags/createTag/...).
// -----------------------------------------------------------------------------
export function useTags() {
  const [tags, setTags] = useState<Tag[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { currentOrganization } = useOrganizationContext();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const orgId = currentOrganization?.id ?? null;

  const fetchTags = useCallback(async () => {
    if (!orgId) {
      setTags([]);
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      setError(null);
      const { data, error: err } = await (supabase as any)
        .from('tags_crmecoup')
        .select('id, org_id, name, color, description, created_at')
        .eq('org_id', orgId)
        .order('name', { ascending: true });

      if (err) throw err;
      setTags(data ?? []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao carregar tags';
      setError(msg);
      console.error('Error fetching tags:', err);
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    fetchTags();
  }, [fetchTags]);

  const createTag = async (payload: TagInsert) => {
    try {
      const { data, error: err } = await (supabase as any)
        .from('tags_crmecoup')
        .insert({ ...payload, org_id: orgId })
        .select()
        .single();

      if (err) throw err;
      setTags(prev => [data, ...prev].sort((a, b) => a.name.localeCompare(b.name)));
      queryClient.invalidateQueries({ queryKey: ['tags'] });
      toast({ title: 'Tag criada', description: `"${data.name}" foi criada com sucesso.` });
      return data as Tag;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao criar tag';
      toast({ title: 'Erro ao criar tag', description: msg, variant: 'destructive' });
      throw err;
    }
  };

  const updateTag = async (id: string, payload: TagUpdate) => {
    try {
      const { data, error: err } = await (supabase as any)
        .from('tags_crmecoup')
        .update(payload)
        .eq('id', id)
        .eq('org_id', orgId)
        .select()
        .single();

      if (err) throw err;
      setTags(prev => prev.map(t => (t.id === id ? { ...t, ...data } : t)));
      queryClient.invalidateQueries({ queryKey: ['tags'] });
      toast({ title: 'Tag atualizada', description: `"${data.name}" foi atualizada.` });
      return data as Tag;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao atualizar tag';
      toast({ title: 'Erro ao atualizar tag', description: msg, variant: 'destructive' });
      throw err;
    }
  };

  const deleteTag = async (id: string) => {
    try {
      const { error: err } = await (supabase as any)
        .from('tags_crmecoup')
        .delete()
        .eq('id', id)
        .eq('org_id', orgId);

      if (err) throw err;
      setTags(prev => prev.filter(t => t.id !== id));
      queryClient.invalidateQueries({ queryKey: ['tags'] });
      queryClient.invalidateQueries({ queryKey: ['contact-tags'] });
      queryClient.invalidateQueries({ queryKey: ['deal-tags'] });
      toast({ title: 'Tag removida', description: 'A tag foi removida com sucesso.' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao remover tag';
      toast({ title: 'Erro ao remover tag', description: msg, variant: 'destructive' });
      throw err;
    }
  };

  return { tags, loading, error, fetchTags, createTag, updateTag, deleteTag };
}

// -----------------------------------------------------------------------------
// Hooks React Query para uso em TagsList e similares
// -----------------------------------------------------------------------------

/** useTagsQuery: versao React Query (para uso em componentes novos) */
export function useTagsQuery() {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id ?? null;

  return useQuery<Tag[]>({
    queryKey: ['tags', orgId],
    enabled: !!orgId,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from('tags_crmecoup')
        .select('id, org_id, name, color, description, created_at')
        .eq('org_id', orgId)
        .order('name', { ascending: true });
      if (error) throw error;
      return (data ?? []) as Tag[];
    },
  });
}

/** useCreateTag: react-query mutation para criar tag */
export function useCreateTag() {
  const queryClient = useQueryClient();
  const { currentOrganization } = useOrganizationContext();
  const { user } = useAuth();
  const { toast } = useToast();
  const orgId = currentOrganization?.id ?? null;

  return useMutation({
    mutationFn: async (payload: TagInsert) => {
      if (!orgId) throw new Error('Sem organizacao ativa');
      const { data, error } = await (supabase as any)
        .from('tags_crmecoup')
        .insert({
          ...payload,
          org_id: orgId,
          created_by: user?.id ?? null,
        })
        .select()
        .single();
      if (error) throw error;
      return data as Tag;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tags'] });
    },
    onError: (err: any) => {
      toast({
        title: 'Erro ao criar tag',
        description: err?.message || String(err),
        variant: 'destructive',
      });
    },
  });
}

export function useUpdateTag() {
  const queryClient = useQueryClient();
  const { currentOrganization } = useOrganizationContext();
  const { toast } = useToast();
  const orgId = currentOrganization?.id ?? null;

  return useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: TagUpdate }) => {
      const { data, error } = await (supabase as any)
        .from('tags_crmecoup')
        .update(updates)
        .eq('id', id)
        .eq('org_id', orgId)
        .select()
        .single();
      if (error) throw error;
      return data as Tag;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tags'] });
    },
    onError: (err: any) => {
      toast({
        title: 'Erro ao atualizar tag',
        description: err?.message || String(err),
        variant: 'destructive',
      });
    },
  });
}

export function useDeleteTag() {
  const queryClient = useQueryClient();
  const { currentOrganization } = useOrganizationContext();
  const { toast } = useToast();
  const orgId = currentOrganization?.id ?? null;

  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await (supabase as any)
        .from('tags_crmecoup')
        .delete()
        .eq('id', id)
        .eq('org_id', orgId);
      if (error) throw error;
      return id;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tags'] });
      queryClient.invalidateQueries({ queryKey: ['contact-tags'] });
      queryClient.invalidateQueries({ queryKey: ['deal-tags'] });
    },
    onError: (err: any) => {
      toast({
        title: 'Erro ao remover tag',
        description: err?.message || String(err),
        variant: 'destructive',
      });
    },
  });
}

// -----------------------------------------------------------------------------
// Contagem de uso (contacts + deals) por tag
// -----------------------------------------------------------------------------

export interface TagUsage {
  tag_id: string;
  contacts: number;
  deals: number;
  total: number;
}

export function useTagsUsage() {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id ?? null;

  return useQuery<Record<string, TagUsage>>({
    queryKey: ['tags-usage', orgId],
    enabled: !!orgId,
    queryFn: async () => {
      const [contactRows, dealRows] = await Promise.all([
        (supabase as any)
          .from('contact_tags_crmecoup')
          .select('tag_id')
          .eq('org_id', orgId),
        (supabase as any)
          .from('deal_tags_crmecoup')
          .select('tag_id')
          .eq('org_id', orgId),
      ]);

      const result: Record<string, TagUsage> = {};
      const bump = (tagId: string, key: 'contacts' | 'deals') => {
        if (!result[tagId]) {
          result[tagId] = { tag_id: tagId, contacts: 0, deals: 0, total: 0 };
        }
        result[tagId][key] += 1;
        result[tagId].total += 1;
      };
      (contactRows.data ?? []).forEach((r: any) => bump(r.tag_id, 'contacts'));
      (dealRows.data ?? []).forEach((r: any) => bump(r.tag_id, 'deals'));
      return result;
    },
  });
}

// -----------------------------------------------------------------------------
// dealTagMap: Map<deal_id, tag_ids[]> para toda a org — usado no filtro do CRM.
// Query única sobre deal_tags_crmecoup (org-scoped via RLS).
// -----------------------------------------------------------------------------

export function useDealTagMap() {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id ?? null;

  return useQuery<Map<string, string[]>>({
    queryKey: ['deal-tag-map', orgId],
    enabled: !!orgId,
    staleTime: 30_000, // 30s — revalidado quando bulk-tag acontece (invalidação manual)
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from('deal_tags_crmecoup')
        .select('deal_id, tag_id')
        .eq('org_id', orgId);
      if (error) throw error;
      const map = new Map<string, string[]>();
      for (const row of data ?? []) {
        const list = map.get(row.deal_id) ?? [];
        list.push(row.tag_id);
        map.set(row.deal_id, list);
      }
      return map;
    },
  });
}

// -----------------------------------------------------------------------------
// Tags atribuidas a um contact / deal especifico
// -----------------------------------------------------------------------------

export function useContactTags(contactId?: string | null) {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id ?? null;

  return useQuery<Tag[]>({
    queryKey: ['contact-tags', contactId, orgId],
    enabled: !!contactId && !!orgId,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from('contact_tags_crmecoup')
        .select('tag_id, tags_crmecoup!inner(id, org_id, name, color, description, created_at)')
        .eq('contact_id', contactId);
      if (error) throw error;
      return (data ?? []).map((row: any) => row.tags_crmecoup as Tag);
    },
  });
}

export function useDealTags(dealId?: string | null) {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id ?? null;

  return useQuery<Tag[]>({
    queryKey: ['deal-tags', dealId, orgId],
    enabled: !!dealId && !!orgId,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from('deal_tags_crmecoup')
        .select('tag_id, tags_crmecoup!inner(id, org_id, name, color, description, created_at)')
        .eq('deal_id', dealId);
      if (error) throw error;
      return (data ?? []).map((row: any) => row.tags_crmecoup as Tag);
    },
  });
}

// -----------------------------------------------------------------------------
// Atribuicao / remocao de tags em contacts e deals
// -----------------------------------------------------------------------------

export function useAddTagToContact() {
  const queryClient = useQueryClient();
  const { currentOrganization } = useOrganizationContext();
  const { user } = useAuth();
  const { toast } = useToast();
  const orgId = currentOrganization?.id ?? null;

  return useMutation({
    mutationFn: async ({ contactId, tagId }: { contactId: string; tagId: string }) => {
      if (!orgId) throw new Error('Sem organizacao ativa');
      const { data, error } = await (supabase as any)
        .from('contact_tags_crmecoup')
        .upsert(
          {
            contact_id: contactId,
            tag_id: tagId,
            org_id: orgId,
            added_by: user?.id ?? null,
          },
          { onConflict: 'contact_id,tag_id' }
        )
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['contact-tags', variables.contactId] });
      queryClient.invalidateQueries({ queryKey: ['tags-usage'] });
    },
    onError: (err: any) => {
      toast({
        title: 'Erro ao adicionar tag',
        description: err?.message || String(err),
        variant: 'destructive',
      });
    },
  });
}

export function useRemoveTagFromContact() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: async ({ contactId, tagId }: { contactId: string; tagId: string }) => {
      const { error } = await (supabase as any)
        .from('contact_tags_crmecoup')
        .delete()
        .eq('contact_id', contactId)
        .eq('tag_id', tagId);
      if (error) throw error;
      return { contactId, tagId };
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['contact-tags', variables.contactId] });
      queryClient.invalidateQueries({ queryKey: ['tags-usage'] });
    },
    onError: (err: any) => {
      toast({
        title: 'Erro ao remover tag',
        description: err?.message || String(err),
        variant: 'destructive',
      });
    },
  });
}

export function useAddTagToDeal() {
  const queryClient = useQueryClient();
  const { currentOrganization } = useOrganizationContext();
  const { user } = useAuth();
  const { toast } = useToast();
  const orgId = currentOrganization?.id ?? null;

  return useMutation({
    mutationFn: async ({ dealId, tagId }: { dealId: string; tagId: string }) => {
      if (!orgId) throw new Error('Sem organizacao ativa');
      const { data, error } = await (supabase as any)
        .from('deal_tags_crmecoup')
        .upsert(
          {
            deal_id: dealId,
            tag_id: tagId,
            org_id: orgId,
            added_by: user?.id ?? null,
          },
          { onConflict: 'deal_id,tag_id' }
        )
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['deal-tags', variables.dealId] });
      queryClient.invalidateQueries({ queryKey: ['tags-usage'] });
    },
    onError: (err: any) => {
      toast({
        title: 'Erro ao adicionar tag',
        description: err?.message || String(err),
        variant: 'destructive',
      });
    },
  });
}

export function useRemoveTagFromDeal() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: async ({ dealId, tagId }: { dealId: string; tagId: string }) => {
      const { error } = await (supabase as any)
        .from('deal_tags_crmecoup')
        .delete()
        .eq('deal_id', dealId)
        .eq('tag_id', tagId);
      if (error) throw error;
      return { dealId, tagId };
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['deal-tags', variables.dealId] });
      queryClient.invalidateQueries({ queryKey: ['tags-usage'] });
    },
    onError: (err: any) => {
      toast({
        title: 'Erro ao remover tag',
        description: err?.message || String(err),
        variant: 'destructive',
      });
    },
  });
}

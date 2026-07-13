/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';

export interface ConversationView {
  id: string;
  org_id: string;
  user_id: string | null;
  name: string;
  filters: Record<string, unknown>;
  sort_field: string | null;
  sort_direction: string | null;
  visibility: 'personal' | 'shared';
  position: number;
  icon: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export function useConversationViews() {
  const { user } = useAuth();
  const { currentOrganization } = useOrganizationContext();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const orgId = currentOrganization?.id;

  const queryKey = ['conversation-views', orgId] as const;

  const { data: views = [], isLoading } = useQuery({
    queryKey,
    enabled: !!user && !!orgId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('conversation_views_crmecoup')
        .select('id, org_id, user_id, name, filters, sort_field, sort_direction, visibility, position, icon, is_active, created_at, updated_at')
        .eq('org_id', orgId!)
        .eq('is_active', true)
        .or(`user_id.eq.${user!.id},visibility.eq.shared`)
        .order('position');
      if (error) throw error;
      return (data || []) as unknown as ConversationView[];
    },
    staleTime: 60_000,
  });

  const createView = useMutation({
    mutationFn: async (data: Omit<ConversationView, 'id' | 'created_at' | 'updated_at'>) => {
      const { data: created, error } = await supabase
        .from('conversation_views_crmecoup')
        .insert(data as any)
        .select()
        .single();
      if (error) throw error;
      return created;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey });
      toast({ title: 'View salva' });
    },
    onError: (err) => {
      toast({ title: 'Erro ao salvar view', description: String(err), variant: 'destructive' });
    },
  });

  const updateView = useMutation({
    mutationFn: async ({ id, ...data }: { id: string } & Partial<ConversationView>) => {
      const { data: updated, error } = await supabase
        .from('conversation_views_crmecoup')
        .update({ ...data, updated_at: new Date().toISOString() } as any)
        .eq('id', id)
        .select()
        .single();
      if (error) throw error;
      return updated;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey });
      toast({ title: 'View atualizada' });
    },
    onError: (err) => {
      toast({ title: 'Erro ao atualizar view', description: String(err), variant: 'destructive' });
    },
  });

  const deleteView = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('conversation_views_crmecoup')
        .delete()
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey });
      toast({ title: 'View removida' });
    },
    onError: (err) => {
      toast({ title: 'Erro ao remover view', description: String(err), variant: 'destructive' });
    },
  });

  return {
    views,
    loading: isLoading,
    createView: createView.mutateAsync,
    updateView: updateView.mutateAsync,
    deleteView: deleteView.mutateAsync,
  };
}

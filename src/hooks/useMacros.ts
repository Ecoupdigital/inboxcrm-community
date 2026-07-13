/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';

export interface MacroAction {
  type: 'assign' | 'set_status' | 'set_priority' | 'add_tag' | 'remove_tag' | 'send_message' | 'snooze';
  params: Record<string, string>;
}

export interface Macro {
  id: string;
  org_id: string;
  user_id: string | null;
  name: string;
  description: string | null;
  actions: MacroAction[];
  visibility: 'personal' | 'shared';
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export function useMacros() {
  const { user } = useAuth();
  const { currentOrganization } = useOrganizationContext();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const orgId = currentOrganization?.id;

  const queryKey = ['macros', orgId] as const;

  const { data: macros = [], isLoading } = useQuery({
    queryKey,
    enabled: !!user && !!orgId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('macros_crmecoup')
        .select('id, org_id, user_id, name, description, actions, visibility, is_active, created_at, updated_at')
        .eq('org_id', orgId!)
        .eq('is_active', true)
        .or(`user_id.eq.${user!.id},visibility.eq.shared`)
        .order('name');
      if (error) throw error;
      return (data || []) as unknown as Macro[];
    },
    staleTime: 60_000,
  });

  const createMacro = useMutation({
    mutationFn: async (data: Omit<Macro, 'id' | 'created_at' | 'updated_at'>) => {
      const { data: created, error } = await supabase
        .from('macros_crmecoup')
        .insert(data as any)
        .select()
        .single();
      if (error) throw error;
      return created;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey });
      toast({ title: 'Macro criada' });
    },
    onError: (err) => {
      toast({ title: 'Erro ao criar macro', description: String(err), variant: 'destructive' });
    },
  });

  const updateMacro = useMutation({
    mutationFn: async ({ id, ...data }: { id: string } & Partial<Macro>) => {
      const { data: updated, error } = await supabase
        .from('macros_crmecoup')
        .update({ ...data, updated_at: new Date().toISOString() } as any)
        .eq('id', id)
        .select()
        .single();
      if (error) throw error;
      return updated;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey });
      toast({ title: 'Macro atualizada' });
    },
    onError: (err) => {
      toast({ title: 'Erro ao atualizar macro', description: String(err), variant: 'destructive' });
    },
  });

  const deleteMacro = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('macros_crmecoup')
        .delete()
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey });
      toast({ title: 'Macro removida' });
    },
    onError: (err) => {
      toast({ title: 'Erro ao remover macro', description: String(err), variant: 'destructive' });
    },
  });

  return {
    macros,
    loading: isLoading,
    createMacro: createMacro.mutateAsync,
    updateMacro: updateMacro.mutateAsync,
    deleteMacro: deleteMacro.mutateAsync,
  };
}

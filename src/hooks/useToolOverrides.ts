// Hooks React Query para system tools globais + overrides per-org.
// Tabelas: ai_tools_crmecoup (org_id NULL = global), ai_tool_org_overrides_crmecoup (per-org).
// Backend RLS: viewers leem own org; admin/owner gerenciam own org; super_admin total.

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import {
  ToolOverride,
  ToolOverrideInput,
  ToolOverrideSchema,
} from '@/lib/aiTools/overrides';

export interface SystemTool {
  id: string;
  name: string;
  description: string;
  parameters_schema: Record<string, unknown> | null;
  category: string;
  is_active: boolean;
  is_system_tool: boolean;
}

// Lista todas as system tools globais (org_id IS NULL e is_system_tool=true).
export function useSystemTools() {
  return useQuery<SystemTool[]>({
    queryKey: ['ai-tools', 'system-globals'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('ai_tools_crmecoup')
        .select(
          'id, name, description, parameters_schema, category, is_active, is_system_tool',
        )
        .is('org_id', null)
        .eq('is_system_tool', true)
        .order('category', { ascending: true })
        .order('name', { ascending: true });

      if (error) throw error;
      return (data ?? []) as SystemTool[];
    },
    staleTime: 60_000,
  });
}

// Lista overrides da org corrente, indexados por tool_name para lookup O(1).
export function useToolOverrides() {
  const { currentOrganization } = useOrganizationContext();
  return useQuery<Map<string, ToolOverride>>({
    queryKey: ['ai-tool-overrides', currentOrganization?.id],
    enabled: !!currentOrganization?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('ai_tool_org_overrides_crmecoup')
        .select('*')
        .eq('org_id', currentOrganization!.id);

      if (error) throw error;
      const parsed = (data ?? []).map((row) => ToolOverrideSchema.parse(row));
      return new Map(parsed.map((o) => [o.tool_name, o]));
    },
    staleTime: 30_000,
  });
}

// Upsert override (INSERT ou UPDATE on conflict org_id+tool_name).
export function useUpsertOverride() {
  const qc = useQueryClient();
  const { currentOrganization } = useOrganizationContext();
  return useMutation({
    mutationFn: async (input: ToolOverrideInput) => {
      if (!currentOrganization?.id) {
        throw new Error('Organização não selecionada');
      }
      const { data, error } = await supabase
        .from('ai_tool_org_overrides_crmecoup')
        .upsert(
          { org_id: currentOrganization.id, ...input },
          { onConflict: 'org_id,tool_name' },
        )
        .select()
        .single();

      if (error) throw error;
      return ToolOverrideSchema.parse(data);
    },
    onSuccess: () => {
      qc.invalidateQueries({
        queryKey: ['ai-tool-overrides', currentOrganization?.id],
      });
    },
  });
}

// Remove override (volta a tool ao comportamento global default).
export function useDeleteOverride() {
  const qc = useQueryClient();
  const { currentOrganization } = useOrganizationContext();
  return useMutation({
    mutationFn: async (toolName: string) => {
      if (!currentOrganization?.id) {
        throw new Error('Organização não selecionada');
      }
      const { error } = await supabase
        .from('ai_tool_org_overrides_crmecoup')
        .delete()
        .eq('org_id', currentOrganization.id)
        .eq('tool_name', toolName);

      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({
        queryKey: ['ai-tool-overrides', currentOrganization?.id],
      });
    },
  });
}

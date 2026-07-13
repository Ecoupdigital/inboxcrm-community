import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

export interface AITool {
  id: string;
  org_id: string | null;
  name: string;
  description: string;
  parameters_schema: unknown;
  is_system_tool: boolean;
  is_active: boolean;
  category: 'crm' | 'communication' | 'task' | 'automation' | 'custom' | 'integration' | 'data' | 'utility';
  execution_count: number;
  last_executed_at: string | null;
  created_at: string;
  updated_at: string;
  is_custom?: boolean; // Indica se é custom tool
}

export interface ToolsByCategory {
  crm: AITool[];
  communication: AITool[];
  task: AITool[];
  automation: AITool[];
  custom: AITool[];
  integration: AITool[];
  data: AITool[];
  utility: AITool[];
}

const EMPTY_BY_CATEGORY: ToolsByCategory = {
  crm: [], communication: [], task: [], automation: [],
  custom: [], integration: [], data: [], utility: [],
};

/**
 * Fase 75-01: migrado para React Query (era useState+useEffect, causava staleness
 * no AIHub — criar/editar tool não refletia sem reload). queryKey ['ai-tools', orgId]
 * + invalidate compartilhado. Superfície pública preservada.
 */
export function useAITools() {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;
  const queryClient = useQueryClient();

  const { data: tools = [], isLoading: loading, error } = useQuery({
    queryKey: ['ai-tools', orgId],
    enabled: !!orgId,
    queryFn: async (): Promise<AITool[]> => {
      // system tools globais (org_id NULL) + per-org (Fase 43-02: system tools em org_id NULL)
      const { data: systemTools, error: systemError } = await supabase
        .from('ai_tools_crmecoup')
        .select('*')
        .or(`org_id.eq.${orgId},org_id.is.null`)
        .eq('is_active', true)
        .order('category')
        .order('name');
      if (systemError) throw systemError;

      // overrides da org (fase 47): is_disabled, description_override
      const { data: overrides } = await supabase
        .from('ai_tool_org_overrides_crmecoup')
        .select('tool_name, is_disabled, description_override')
        .eq('org_id', orgId ?? '');
      const overrideByName = new Map((overrides ?? []).map((o) => [o.tool_name, o]));

      const effectiveSystemTools = (systemTools || [])
        .filter((t) => !(t.org_id === null && overrideByName.get(t.name)?.is_disabled))
        .map((t) => {
          const ov = t.org_id === null ? overrideByName.get(t.name) : undefined;
          return { ...t, is_custom: false, description: ov?.description_override || t.description } as AITool;
        });

      // custom tools
      const { data: customTools, error: customError } = await supabase
        .from('custom_ai_tools_crmecoup')
        .select('*')
        .eq('org_id', orgId ?? '')
        .eq('is_active', true)
        .order('category')
        .order('name');
      if (customError) {
        console.warn('Error fetching custom tools (tabela pode não existir ainda):', customError);
        if (!customError.message?.includes('does not exist')) {
          throw customError;
        }
      }

      // merge por nome: globais primeiro, per-org/custom vence (mesma semântica do backend)
      const toolMap = new Map<string, AITool>();
      for (const t of effectiveSystemTools) {
        toolMap.set(t.name, t);
      }
      for (const t of customTools || []) {
        toolMap.set(t.name, { ...t, is_custom: true, parameters_schema: t.input_schema } as AITool);
      }
      return Array.from(toolMap.values());
    },
  });

  if (error) console.error('Error fetching AI tools:', error);

  const toolsByCategory = useMemo<ToolsByCategory>(() => {
    if (!tools.length) return EMPTY_BY_CATEGORY;
    return {
      crm: tools.filter((t) => t.category === 'crm'),
      communication: tools.filter((t) => t.category === 'communication'),
      task: tools.filter((t) => t.category === 'task'),
      automation: tools.filter((t) => t.category === 'automation'),
      custom: tools.filter((t) => t.category === 'custom'),
      integration: tools.filter((t) => t.category === 'integration'),
      data: tools.filter((t) => t.category === 'data'),
      utility: tools.filter((t) => t.category === 'utility'),
    };
  }, [tools]);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['ai-tools', orgId] });

  const getToolByName = (name: string): AITool | undefined => tools.find((t) => t.name === name);
  const getAllToolNames = (): string[] => tools.map((t) => t.name);

  return {
    tools,
    toolsByCategory,
    loading,
    error: error ? (error as Error).message : null,
    fetchTools: invalidate, // alias backward-compat (consumidores que chamavam fetchTools)
    invalidate,
    getToolByName,
    getAllToolNames,
  };
}

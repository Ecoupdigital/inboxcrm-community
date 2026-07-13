/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { toast } from 'sonner';
import type { TablesInsert, TablesUpdate } from '@/integrations/supabase/types';

export interface CustomToolStep {
  id: string;
  type: 'query_database' | 'insert_record' | 'update_record' | 'delete_record' |
        'transform' | 'validate' | 'condition' | 'loop' | 'http_request' |
        'send_message' | 'date_time' | 'math' | 'text' | 'generate';
  label: string;
  config: Record<string, any>;
  position: { x: number; y: number };
}

export interface CustomToolConnection {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
}

export interface InputParameter {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'object' | 'array';
  required: boolean;
  description?: string;
  default?: any;
  validation?: {
    pattern?: string;
    min?: number;
    max?: number;
    enum?: string[];
  };
}

export interface CustomTool {
  id: string;
  org_id: string;
  name: string;
  display_name: string;
  description?: string;
  category: 'custom' | 'integration' | 'data' | 'utility';
  input_schema: {
    type: 'object';
    properties: Record<string, any>;
    required?: string[];
  };
  output_schema?: Record<string, any>;
  /**
   * Template de mapping para construir o output final apos rodar os steps.
   * NULL = comportamento legacy (retorna ultimo stepResult cru).
   * Pode ser objeto JSON com {{step_X_output.field}} embedded, ou string.
   * Introduzido em fase 49-01.
   */
  output_template?: Record<string, any> | string | null;
  steps: CustomToolStep[];
  connections: CustomToolConnection[];
  icon: string;
  color: string;
  is_active: boolean;
  is_system_tool: boolean;
  execution_count: number;
  last_executed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateCustomToolInput {
  name: string;
  display_name: string;
  description?: string;
  category?: 'custom' | 'integration' | 'data' | 'utility';
  input_schema?: Record<string, any>;
  output_schema?: Record<string, any>;
  /** Template de mapping `{{step_X_output.field}}` -> objeto final. NULL = legacy. Fase 49-01. */
  output_template?: Record<string, any> | string | null;
  steps?: CustomToolStep[];
  connections?: CustomToolConnection[];
  icon?: string;
  color?: string;
}

export const CUSTOM_TOOLS_QUERY_KEY = ['custom-tools'] as const;

// ============================================================================
// HELPERS — duplicate naming (Fase 50-02, resolve UX-006/DC-013)
// ============================================================================

/**
 * Gera um nome interno único para a duplicação de uma tool.
 * Estratégia: remove sufixo "_copy" / "_copy_N" do nome base, busca todos os
 * nomes existentes com prefixo baseName_copy e tenta:
 *   baseName_copy → baseName_copy_2 → baseName_copy_3 ...
 *
 * Ex.: "viacep_lookup" → "viacep_lookup_copy"
 *      "viacep_lookup" (já existe + _copy) → "viacep_lookup_copy_2"
 *      "viacep_lookup_copy" (duplicando cópia) → "viacep_lookup_copy_2"
 */
export async function generateUniqueCopyName(
  srcName: string,
  orgId: string,
): Promise<string> {
  const baseName = srcName.replace(/_copy(_\d+)?$/i, '');

  const { data } = await supabase
    .from('custom_ai_tools_crmecoup')
    .select('name')
    .eq('org_id', orgId)
    .like('name', `${baseName}_copy%`);

  const taken = new Set((data ?? []).map((r: any) => r.name as string));

  let candidate = `${baseName}_copy`;
  let i = 2;
  while (taken.has(candidate)) {
    candidate = `${baseName}_copy_${i}`;
    i++;
  }
  return candidate;
}

/**
 * Gera um display_name único para a duplicação. Reaproveita a mesma estratégia
 * de incremento, removendo sufixo "(Cópia)" / "(Cópia N)" do display_name base.
 *
 * Ex.: "Lookup CEP" → "Lookup CEP (Cópia)"
 *      "Lookup CEP" (já existe + Cópia) → "Lookup CEP (Cópia 2)"
 *      "Lookup CEP (Cópia)" (duplicando cópia) → "Lookup CEP (Cópia 2)"
 */
export async function generateUniqueCopyDisplay(
  srcDisplay: string,
  orgId: string,
): Promise<string> {
  const baseDisplay = srcDisplay.replace(/\s*\(Cópia(?:\s+\d+)?\)\s*$/i, '');

  const { data } = await supabase
    .from('custom_ai_tools_crmecoup')
    .select('display_name')
    .eq('org_id', orgId)
    .ilike('display_name', `${baseDisplay} (Cópia%`);

  const taken = new Set((data ?? []).map((r: any) => r.display_name as string));

  let candidate = `${baseDisplay} (Cópia)`;
  let i = 2;
  while (taken.has(candidate)) {
    candidate = `${baseDisplay} (Cópia ${i})`;
    i++;
  }
  return candidate;
}

// ============================================================================
// QUERY — list tools for current org
// ============================================================================

function useCustomToolsList() {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id ?? null;

  return useQuery<CustomTool[]>({
    queryKey: [...CUSTOM_TOOLS_QUERY_KEY, orgId],
    enabled: !!orgId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('custom_ai_tools_crmecoup')
        .select('*')
        .eq('org_id', orgId!)
        .order('created_at', { ascending: false });

      if (error) throw error;
      return (data ?? []) as unknown as CustomTool[];
    },
  });
}

// ============================================================================
// MUTATIONS — useCreate / useUpdate / useDelete / useDuplicate / useToggleActive
// (Fase 50-02 — resolve UX-002, UX-G-001, UX-015, UX-006/DC-013)
// ============================================================================

export function useCreateTool() {
  const qc = useQueryClient();
  const { currentOrganization } = useOrganizationContext();

  return useMutation({
    mutationFn: async (input: CreateCustomToolInput): Promise<CustomTool> => {
      if (!currentOrganization?.id) {
        throw new Error('Nenhuma organização selecionada');
      }

      const { data, error } = await supabase
        .from('custom_ai_tools_crmecoup')
        .insert({
          org_id: currentOrganization.id,
          name: input.name,
          display_name: input.display_name,
          description: input.description,
          category: input.category || 'custom',
          input_schema: input.input_schema || { type: 'object', properties: {} },
          output_schema: input.output_schema,
          output_template: input.output_template ?? null,
          steps: input.steps || [],
          connections: input.connections || [],
          icon: input.icon || 'Wrench',
          color: input.color || '#6366f1',
          is_active: true,
          is_system_tool: false,
        } as unknown as TablesInsert<'custom_ai_tools_crmecoup'>)
        .select()
        .single();

      if (error) throw error;
      return data as unknown as CustomTool;
    },
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: CUSTOM_TOOLS_QUERY_KEY });
      qc.invalidateQueries({ queryKey: ['ai-tools'] }); // Fase 75-01: AIHub combina system+custom
      toast.success('Tool criada', { description: data.display_name });
    },
    onError: (err: Error) => {
      toast.error('Falha ao criar tool', { description: err.message });
    },
  });
}

export function useUpdateTool() {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: async ({
      toolId,
      updates,
    }: {
      toolId: string;
      updates: Partial<CreateCustomToolInput>;
    }): Promise<CustomTool> => {
      const { data, error } = await supabase
        .from('custom_ai_tools_crmecoup')
        .update(updates as TablesUpdate<'custom_ai_tools_crmecoup'>)
        .eq('id', toolId)
        .select()
        .single();

      if (error) throw error;
      return data as unknown as CustomTool;
    },
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: CUSTOM_TOOLS_QUERY_KEY });
      qc.invalidateQueries({ queryKey: ['ai-tools'] }); // Fase 75-01: AIHub combina system+custom
      toast.success('Tool atualizada', { description: data.display_name });
    },
    onError: (err: Error) => {
      toast.error('Falha ao atualizar tool', { description: err.message });
    },
  });
}

export function useDeleteTool() {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: async (toolId: string): Promise<void> => {
      // Check is_system_tool client-side (defense-in-depth; RLS também protege)
      const { data: tool, error: fetchErr } = await supabase
        .from('custom_ai_tools_crmecoup')
        .select('is_system_tool, display_name')
        .eq('id', toolId)
        .single();

      if (fetchErr) throw fetchErr;
      if (tool?.is_system_tool) {
        throw new Error('Tools do sistema não podem ser deletadas');
      }

      const { error } = await supabase
        .from('custom_ai_tools_crmecoup')
        .delete()
        .eq('id', toolId);

      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: CUSTOM_TOOLS_QUERY_KEY });
      qc.invalidateQueries({ queryKey: ['ai-tools'] }); // Fase 75-01: AIHub combina system+custom
      toast.success('Tool removida');
    },
    onError: (err: Error) => {
      toast.error('Falha ao remover tool', { description: err.message });
    },
  });
}

export function useDuplicateTool() {
  const qc = useQueryClient();
  const { currentOrganization } = useOrganizationContext();

  return useMutation({
    mutationFn: async (toolId: string): Promise<CustomTool> => {
      if (!currentOrganization?.id) {
        throw new Error('Nenhuma organização selecionada');
      }
      const orgId = currentOrganization.id;

      // 1) Buscar tool de origem
      const { data: src, error: e1 } = await supabase
        .from('custom_ai_tools_crmecoup')
        .select('*')
        .eq('id', toolId)
        .single();
      if (e1) throw e1;
      if (!src) throw new Error('Tool não encontrada');

      // 2) Gerar nomes únicos
      const nextName = await generateUniqueCopyName(src.name, orgId);
      const nextDisplay = await generateUniqueCopyDisplay(src.display_name, orgId);

      // 3) Inserir cópia (sem id/created_at/updated_at; zera counters)
      const { data, error } = await supabase
        .from('custom_ai_tools_crmecoup')
        .insert({
          org_id: orgId,
          name: nextName,
          display_name: nextDisplay,
          description: src.description,
          category: src.category,
          input_schema: src.input_schema,
          output_schema: src.output_schema,
          output_template: src.output_template ?? null,
          steps: src.steps ?? [],
          connections: src.connections ?? [],
          icon: src.icon,
          color: src.color,
          is_active: src.is_active,
          is_system_tool: false, // cópias nunca são system
          execution_count: 0,
          last_executed_at: null,
        })
        .select()
        .single();

      if (error) throw error;
      return data as unknown as CustomTool;
    },
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: CUSTOM_TOOLS_QUERY_KEY });
      qc.invalidateQueries({ queryKey: ['ai-tools'] }); // Fase 75-01: AIHub combina system+custom
      toast.success('Tool duplicada', { description: data.display_name });
    },
    onError: (err: Error) => {
      toast.error('Falha ao duplicar tool', { description: err.message });
    },
  });
}

export function useToggleToolActive() {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: async ({
      toolId,
      is_active,
    }: {
      toolId: string;
      is_active: boolean;
    }): Promise<{ toolId: string; is_active: boolean }> => {
      const { error } = await supabase
        .from('custom_ai_tools_crmecoup')
        .update({ is_active })
        .eq('id', toolId);

      if (error) throw error;
      return { toolId, is_active };
    },
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: CUSTOM_TOOLS_QUERY_KEY });
      qc.invalidateQueries({ queryKey: ['ai-tools'] }); // Fase 75-01: AIHub combina system+custom
      toast.success(result.is_active ? 'Tool ativada' : 'Tool desativada');
    },
    onError: (err: Error) => {
      toast.error('Falha ao alterar status', { description: err.message });
    },
  });
}

// ============================================================================
// COMPATIBILITY HOOK — useCustomTools()
// Mantém o shape original (tools, loading, *callbacks*) para não quebrar
// consumers existentes. Internamente usa React Query + mutations novas.
// ============================================================================

export function useCustomTools() {
  const { data: tools = [], isLoading: loading, refetch } = useCustomToolsList();

  const createMutation = useCreateTool();
  const updateMutation = useUpdateTool();
  const deleteMutation = useDeleteTool();
  const duplicateMutation = useDuplicateTool();
  const toggleMutation = useToggleToolActive();

  const fetchTools = async () => {
    await refetch();
  };

  const createTool = async (
    input: CreateCustomToolInput,
  ): Promise<CustomTool | null> => {
    try {
      return await createMutation.mutateAsync(input);
    } catch {
      return null;
    }
  };

  const updateTool = async (
    toolId: string,
    updates: Partial<CreateCustomToolInput>,
  ): Promise<boolean> => {
    try {
      await updateMutation.mutateAsync({ toolId, updates });
      return true;
    } catch {
      return false;
    }
  };

  const deleteTool = async (toolId: string): Promise<boolean> => {
    try {
      await deleteMutation.mutateAsync(toolId);
      return true;
    } catch {
      return false;
    }
  };

  const toggleActive = async (toolId: string): Promise<boolean> => {
    const tool = tools.find((t) => t.id === toolId);
    if (!tool) return false;
    try {
      await toggleMutation.mutateAsync({
        toolId,
        is_active: !tool.is_active,
      });
      return true;
    } catch {
      return false;
    }
  };

  const duplicateTool = async (
    toolId: string,
  ): Promise<CustomTool | null> => {
    try {
      return await duplicateMutation.mutateAsync(toolId);
    } catch {
      return null;
    }
  };

  return {
    tools,
    loading,
    fetchTools,
    createTool,
    updateTool,
    deleteTool,
    toggleActive,
    duplicateTool,
  };
}

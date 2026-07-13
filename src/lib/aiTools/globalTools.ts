/**
 * Tipos + schemas para system tools globais (Fase 48-01).
 *
 * System tools globais sao linhas em `ai_tools_crmecoup` com `org_id=NULL` e
 * `is_system_tool=true`, validas pra todas orgs (pos Fase 43-02). Esse modulo
 * exporta:
 *   - GlobalSystemToolSchema (Zod) — shape da row pura
 *   - GlobalSystemToolWithStats — row + aggregations cross-org
 *   - IMPLEMENTED_HANDLERS — set canonico de handlers em ai-function-executor
 *   - classifyHandler() — preview de status pro form (implementada em 48-02)
 *
 * IMPORTANTE: Lista IMPLEMENTED_HANDLERS e MANUAL. Extraida via grep
 *   `function_name === '...'` no `supabase/functions/ai-function-executor/index.ts`.
 *   Quando a edge function ganhar handlers novos, atualizar aqui.
 */
import { z } from 'zod';

export const ToolCategorySchema = z.enum([
  'crm',
  'communication',
  'task',
  'automation',
  'integration',
  'data',
  'utility',
]);

export type ToolCategory = z.infer<typeof ToolCategorySchema>;

export const GlobalSystemToolSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  description: z.string(),
  parameters_schema: z.record(z.any()),
  category: ToolCategorySchema,
  is_active: z.boolean(),
  is_system_tool: z.literal(true),
  execution_count: z.number().int().nonnegative(),
  created_at: z.string(),
  updated_at: z.string(),
});

export type GlobalSystemTool = z.infer<typeof GlobalSystemToolSchema>;

export interface GlobalSystemToolWithStats extends GlobalSystemTool {
  /** Soma de invocacoes status=success em ai_function_calls_crmecoup cross-org. */
  total_executions_cross_org: number;
  /** Numero distinto de orgs que invocaram a tool (defer: caro, retorna 0 por enquanto). */
  orgs_using: number;
  /** Numero de overrides ativos em ai_tool_org_overrides_crmecoup pra essa tool. */
  overrides_count: number;
}

/**
 * Handlers que possuem implementacao real em
 * `supabase/functions/ai-function-executor/index.ts`. Lista MANUAL.
 *
 * Atualizar quando edge function ganhar novos handlers.
 * Use a sentinela:
 *   grep -E "function_name === '[a-z_]+'" supabase/functions/ai-function-executor/index.ts
 */
export const IMPLEMENTED_HANDLERS = new Set<string>([
  'get_contact_info',
  'create_contact',
  'update_contact',
  'create_deal',
  'update_deal_stage',
  'get_deal_info',
  'add_tag',
  'remove_tag',
  'get_pipeline_stages',
  'send_message',
  'send_template',
  'check_availability',
  'schedule_meeting',
  'cancel_meeting',
  'request_human_agent',
  'request_human_handoff',
  'trigger_automation',
  'search_knowledge_base',
  'log_interaction',
]);

export type HandlerStatus = 'implemented' | 'custom_available' | 'missing';

/**
 * Classifica o status do handler pra uma tool name.
 *
 * - `implemented`: name esta no set IMPLEMENTED_HANDLERS (handler nativo na edge function)
 * - `custom_available`: name nao esta no set MAS existe row em custom_ai_tools_crmecoup
 * - `missing`: nem nativo nem custom — vai falhar em runtime se for invocada
 *
 * Usado no form do 48-02 pra avisar o super_admin antes de salvar.
 */
export function classifyHandler(
  toolName: string,
  hasCustomTool: boolean,
): HandlerStatus {
  if (IMPLEMENTED_HANDLERS.has(toolName)) return 'implemented';
  if (hasCustomTool) return 'custom_available';
  return 'missing';
}

// ----------------------------------------------------------------------------
// 48-02 — Input schema para form CRUD (create + update)
// ----------------------------------------------------------------------------

/**
 * Schema do payload aceito por useCreateGlobalTool / useUpdateGlobalTool.
 *
 * - `name`: snake_case obrigatorio (validacao adicional: unico por org_id NULL,
 *   garantida por unique constraint na tabela). NAO permite uppercase, hifen,
 *   espaco ou comecar com numero — alinha com o dispatch do ai-function-executor.
 * - `description`: 10-500 chars (min para evitar tools genericas demais).
 * - `parameters_schema`: JSON Schema livre, mas usually `{ type: "object", properties: {...} }`.
 *   O form do 48-02 faz a validacao de schema.type === "object" via superRefine.
 * - `category`: enum de 7 categorias (ToolCategorySchema).
 * - `is_active`: default true. Toggle individual via useToggleGlobalToolActive.
 */
export const SystemToolInputSchema = z.object({
  name: z
    .string()
    .min(3, 'Nome muito curto (min 3)')
    .max(50, 'Nome muito longo (max 50)')
    .regex(
      /^[a-z][a-z0-9_]*$/,
      'snake_case obrigatorio: comece com letra minuscula, use apenas a-z, 0-9 e _',
    ),
  description: z
    .string()
    .min(10, 'Descricao muito curta (min 10 chars)')
    .max(500, 'Descricao muito longa (max 500 chars)'),
  parameters_schema: z.record(z.any()),
  category: ToolCategorySchema,
  is_active: z.boolean().default(true),
});

export type SystemToolInput = z.infer<typeof SystemToolInputSchema>;

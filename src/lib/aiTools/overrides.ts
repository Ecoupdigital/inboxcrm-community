// Types e helpers para overrides per-org de system tools globais.
// Backend: tabela ai_tool_org_overrides_crmecoup (fase 46-02).
// resolve_agent_tools aplica COALESCE(override, global) em runtime.

import { z } from 'zod';

export const ToolOverrideSchema = z.object({
  id: z.string().uuid(),
  org_id: z.string().uuid(),
  tool_name: z.string().min(1),
  description_override: z.string().nullable(),
  parameters_schema_override: z.record(z.any()).nullable(),
  is_disabled: z.boolean(),
  reason: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

export type ToolOverride = z.infer<typeof ToolOverrideSchema>;

// Input para upsert (sem id, org_id, created_at, updated_at — atribuidos no backend).
export const ToolOverrideInputSchema = z.object({
  tool_name: z.string().min(1),
  description_override: z
    .string()
    .min(10, 'Descrição deve ter pelo menos 10 caracteres')
    .max(500, 'Descrição não pode exceder 500 caracteres')
    .nullable(),
  parameters_schema_override: z.record(z.any()).nullable(),
  is_disabled: z.boolean().default(false),
  reason: z
    .string()
    .min(5, 'Justificativa deve ter pelo menos 5 caracteres')
    .max(200, 'Justificativa não pode exceder 200 caracteres')
    .nullable(),
});

export type ToolOverrideInput = z.infer<typeof ToolOverrideInputSchema>;

// Tipo do status visual aplicado a uma system tool a partir do override.
//   none         — sem override
//   disabled     — apenas is_disabled=true (sem customizacao de campos)
//   customized   — description e/ou parameters_schema customizados, mas tool ativa
//   both         — disabled E customizado (caso raro mas valido)
export type OverrideStatus = 'none' | 'disabled' | 'customized' | 'both';

export function computeOverrideStatus(
  override: ToolOverride | undefined,
): OverrideStatus {
  if (!override) return 'none';
  const customized =
    override.description_override !== null ||
    override.parameters_schema_override !== null;
  if (override.is_disabled && customized) return 'both';
  if (override.is_disabled) return 'disabled';
  if (customized) return 'customized';
  return 'none';
}

// Helper visual para mapear status → classes Tailwind (seguindo design tokens).
export function overrideStatusBadgeClasses(status: OverrideStatus): string {
  switch (status) {
    case 'disabled':
      return 'bg-destructive/15 text-destructive border border-destructive/30';
    case 'customized':
      return 'bg-warning/15 text-warning border border-warning/30';
    case 'both':
      return 'bg-primary/15 text-primary-accessible border border-primary/30';
    case 'none':
    default:
      return 'bg-muted text-muted-foreground border border-border/40';
  }
}

export function overrideStatusLabel(status: OverrideStatus): string {
  switch (status) {
    case 'disabled':
      return 'desativada';
    case 'customized':
      return 'customizada';
    case 'both':
      return 'desativada + custom';
    case 'none':
    default:
      return 'padrão';
  }
}

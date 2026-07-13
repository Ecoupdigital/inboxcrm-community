import { z } from 'zod';

/**
 * Fase 75-05: export/import de custom tools (e agents) em JSON entre orgs do reseller.
 * Helper puro e testável — validação Zod + dedup por nome. Não faz I/O de DB.
 */

export const EXPORT_KIND_TOOLS = 'inbox-crm/custom-tools';
export const EXPORT_VERSION = '1.0.0';

export const customToolExportSchema = z.object({
  name: z.string().min(1),
  display_name: z.string().optional(),
  description: z.string().optional().default(''),
  category: z.string().optional().default('custom'),
  input_schema: z.unknown().optional(),
  code: z.string().optional(),
  http_config: z.unknown().optional(),
});
export type CustomToolExport = z.infer<typeof customToolExportSchema>;

export const toolsBundleSchema = z.object({
  kind: z.literal(EXPORT_KIND_TOOLS),
  version: z.string(),
  exported_at: z.string().optional(),
  tools: z.array(customToolExportSchema),
});
export type ToolsBundle = z.infer<typeof toolsBundleSchema>;

/** Monta o bundle JSON para export (sem ids/org — portável entre orgs). */
export function buildToolsBundle(tools: CustomToolExport[], stampISO?: string): ToolsBundle {
  return {
    kind: EXPORT_KIND_TOOLS,
    version: EXPORT_VERSION,
    exported_at: stampISO,
    tools: tools.map((t) => customToolExportSchema.parse(t)),
  };
}

export interface ParseToolsResult {
  ok: boolean;
  tools: CustomToolExport[];
  error?: string;
  skippedExisting: string[];
}

/**
 * Valida um JSON de import e remove tools cujo nome já existe na org (dedup por name).
 * Retorna erro honesto se o JSON não bate o schema.
 */
export function parseToolsImport(jsonText: string, existingNames: string[] = []): ParseToolsResult {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    return { ok: false, tools: [], error: 'JSON inválido', skippedExisting: [] };
  }
  const parsed = toolsBundleSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, tools: [], error: 'Formato de bundle inválido (kind/version/tools)', skippedExisting: [] };
  }
  const existing = new Set(existingNames);
  const skippedExisting: string[] = [];
  const tools = parsed.data.tools.filter((t) => {
    if (existing.has(t.name)) {
      skippedExisting.push(t.name);
      return false;
    }
    return true;
  });
  return { ok: true, tools, skippedExisting };
}

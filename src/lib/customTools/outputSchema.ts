/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
/**
 * outputSchema — utilities para validar e parsear o JSON Schema/template
 * de output das custom tools.
 *
 * Padrao alinhado com fase 48 (SystemToolForm.tsx superRefine):
 *   - parseOutputSchema: textarea -> objeto JSON, rejeita non-object/array/primitive
 *   - parseOutputTemplate: textarea opcional -> objeto/string/null
 *   - DEFAULT_OUTPUT_SCHEMA usado quando user abre tab Output pela primeira vez
 *
 * Introducido em fase 49-01. Consumido por OutputSchemaEditor + dialogs.
 */
import { z } from 'zod';
import type { CustomToolStep } from '@/hooks/useCustomTools';

export const OutputSchemaSchema = z
  .record(z.any())
  .refine(
    (s) => typeof s === 'object' && !Array.isArray(s),
    'output_schema deve ser objeto JSON',
  );

export const OutputSchemaInputSchema = z.object({
  output_schema_text: z.string().min(2, 'Schema obrigatorio (use {} para vazio)'),
  output_template_text: z.string().optional(),
});

export type OutputSchemaInput = z.infer<typeof OutputSchemaInputSchema>;

export interface ParsedOutputSchema {
  schema: Record<string, any>;
  template: any | null;
}

export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

export function parseOutputSchema(
  schemaText: string,
): ParseResult<Record<string, any>> {
  if (!schemaText || !schemaText.trim()) {
    return { ok: false, error: 'Schema vazio' };
  }
  try {
    const parsed = JSON.parse(schemaText);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { ok: false, error: 'Schema deve ser objeto JSON (nao array/primitivo)' };
    }
    if ('type' in parsed && parsed.type !== 'object') {
      return { ok: false, error: 'JSON Schema raiz deve ter type="object"' };
    }
    return { ok: true, value: parsed };
  } catch (e) {
    return { ok: false, error: 'JSON invalido: ' + (e as Error).message };
  }
}

export function parseOutputTemplate(
  templateText: string | undefined,
): ParseResult<any | null> {
  if (!templateText || !templateText.trim()) {
    return { ok: true, value: null };
  }
  try {
    const parsed = JSON.parse(templateText);
    return { ok: true, value: parsed };
  } catch (e) {
    return { ok: false, error: 'Template JSON invalido: ' + (e as Error).message };
  }
}

export const DEFAULT_OUTPUT_SCHEMA: Record<string, any> = {
  type: 'object',
  properties: {},
};

/**
 * Verifica se um output_schema e basicamente "vazio" (igual ao default).
 * Usado pra decidir se mostra badge "schema definido" ou nao.
 */
export function isDefaultOutputSchema(schema: Record<string, any> | null | undefined): boolean {
  if (!schema) return true;
  if (schema.type !== 'object') return false;
  const props = schema.properties;
  if (!props || typeof props !== 'object') return true;
  return Object.keys(props).length === 0;
}

/**
 * Gera um context mock pra preview do output_template, simulando o que o
 * executor produz em runtime. Mapeia cada step para `step_${id}_output` no
 * context, com payloads representativos do tipo do step.
 *
 * Introduzido em fase 49-02 para alimentar OutputMappingBuilder.
 */
export function generateMockContext(steps: CustomToolStep[]): Record<string, any> {
  const ctx: Record<string, any> = {};
  for (const step of steps) {
    ctx[`step_${step.id}_output`] = mockForStep(step);
  }
  return ctx;
}

function mockForStep(step: CustomToolStep): any {
  switch (step.type) {
    case 'http_request':
      // Runtime: custom-tool-executor retorna response.json() direto, sem wrapper.
      // Mock espelha esse shape — campos direto na raiz, não em `body`.
      return { example: 'http response body', data: [1, 2, 3], status: 'mock' };
    case 'transform':
      return { transformed: true, value: 'transformed result' };
    case 'condition':
      return { matched: true, branch: 'true' };
    case 'query_database':
      return { rows: [{ id: '1', name: 'example' }], rowCount: 1 };
    case 'insert_record':
    case 'update_record':
      return { id: 'mock-row-id', affected: 1 };
    case 'delete_record':
      return { affected: 1 };
    case 'validate':
      return { valid: true, errors: [] };
    case 'loop':
      return { iterations: 3, results: ['a', 'b', 'c'] };
    case 'send_message':
      return { message_id: 'mock-msg-id', delivered: true };
    case 'date_time':
      return { iso: '2026-05-13T12:00:00Z', timestamp: 1747137600000 };
    case 'math':
      return { result: 42 };
    case 'text':
      return { result: 'sample text output' };
    case 'generate':
      return { content: 'mock generated content' };
    default:
      return { result: `mock output for step ${step.label}` };
  }
}

/**
 * Lista plana de paths comuns disponiveis num step, pra UI de auto-complete
 * / click-to-copy. Retorna paths fully-qualified (`step_X_output.body.example`).
 */
export function listStepPaths(step: CustomToolStep): string[] {
  const mock = mockForStep(step);
  const prefix = `step_${step.id}_output`;
  const paths: string[] = [prefix];
  walkPaths(mock, prefix, paths, 0);
  return paths;
}

function walkPaths(value: any, prefix: string, out: string[], depth: number): void {
  // Limit walk depth pra evitar explodir lista com objetos profundos.
  if (depth >= 3) return;
  if (value === null || value === undefined) return;
  if (typeof value !== 'object') return;
  if (Array.isArray(value)) {
    // Arrays: expoe path do primeiro elemento se for objeto, sem indices.
    if (value.length > 0 && typeof value[0] === 'object') {
      walkPaths(value[0], `${prefix}[0]`, out, depth + 1);
    }
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    const next = `${prefix}.${key}`;
    out.push(next);
    walkPaths(child, next, out, depth + 1);
  }
}

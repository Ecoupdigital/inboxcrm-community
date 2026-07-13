/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
/**
 * Helpers para o TestToolDialog — extrair specs de input do JSON Schema da
 * tool e coercionar valores brutos (string vinda de inputs HTML) para o tipo
 * declarado no schema.
 *
 * Fase 50-03 (CTQ50-03) — Resolve BLOCKER UX-001 (botao "testar" dead-end).
 */

export interface InputFieldSpec {
  name: string;
  type: string;
  required: boolean;
  description?: string;
  default?: any;
}

/**
 * Extrai lista de inputs do input_schema da tool pra montar o form de teste.
 *
 * - Schema vazio ou sem `properties` retorna [].
 * - `required` (array no schema) marca quais sao obrigatorios.
 * - `type` default `'string'` quando omitido (consistente com JSON Schema).
 */
export function extractInputFields(
  schema: Record<string, any> | null | undefined,
): InputFieldSpec[] {
  if (!schema?.properties) return [];
  const required = new Set<string>(Array.isArray(schema.required) ? schema.required : []);
  return Object.entries(schema.properties).map(([name, prop]: [string, any]) => ({
    name,
    type: typeof prop?.type === 'string' ? prop.type : 'string',
    required: required.has(name),
    description: prop?.description,
    default: prop?.default,
  }));
}

/**
 * Converte valor bruto vindo do form (string ou boolean) para o tipo declarado
 * no JSON Schema. Usado antes de mandar pro custom-tool-executor.
 *
 * - String vazia => undefined (caller decide se omite ou nao).
 * - number/integer => Number(raw). NaN se invalido; deixa o executor reportar.
 * - boolean => `true` se string === 'true' OU se o proprio raw ja for boolean true.
 * - array/object => JSON.parse com fallback pra string crua (executor valida).
 * - default => string passa direto.
 */
export function coerceInputValue(raw: unknown, type: string): any {
  if (raw === '' || raw === null || raw === undefined) return undefined;

  switch (type) {
    case 'number':
    case 'integer': {
      const n = typeof raw === 'number' ? raw : Number(String(raw));
      return Number.isNaN(n) ? raw : n;
    }
    case 'boolean':
      if (typeof raw === 'boolean') return raw;
      return String(raw).toLowerCase() === 'true';
    case 'array':
    case 'object':
      if (typeof raw !== 'string') return raw;
      try {
        return JSON.parse(raw);
      } catch {
        // fallback: deixa string, executor pega como invalido e reporta schema error
        return raw;
      }
    default:
      return raw;
  }
}

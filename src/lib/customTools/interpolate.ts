/**
 * interpolate — espelho client-side da funcao `interpolateConfig` em
 * `supabase/functions/custom-tool-executor/index.ts` (linha 696).
 *
 * Usada pelo OutputMappingBuilder pra gerar preview do template substituindo
 * `{{step_X_output.field}}` por valores de um context mock. Importante manter
 * a logica em sincronia com o executor para garantir que o preview no editor
 * bate com o que sera retornado em runtime.
 *
 * Regras:
 *  - String que da match completo `^{{path}}$` -> retorna o valor cru (preserva tipo).
 *  - String com {{path}} no meio -> substituicao por String(value).
 *  - Path nao resolvido -> mantem o `{{...}}` literal.
 *  - Arrays e objetos sao percorridos recursivamente.
 *  - Numbers, booleans, null, undefined -> retornados como estao.
 *
 * Introduzido em fase 49-02.
 */

export function interpolateClient(template: unknown, context: Record<string, unknown>): unknown {
  if (template === null || template === undefined) return template;

  if (typeof template === 'string') {
    const fullMatch = template.match(/^\{\{([^}]+)\}\}$/);
    if (fullMatch) {
      const value = getNestedValue(context, fullMatch[1].trim());
      return value !== undefined ? value : template;
    }
    return template.replace(/\{\{([^}]+)\}\}/g, (match, path) => {
      const value = getNestedValue(context, String(path).trim());
      return value !== undefined ? String(value) : match;
    });
  }

  if (Array.isArray(template)) {
    return template.map((item) => interpolateClient(item, context));
  }

  if (typeof template === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(template as Record<string, unknown>)) {
      result[key] = interpolateClient(value, context);
    }
    return result;
  }

  return template;
}

export function getNestedValue(obj: unknown, path: string): unknown {
  if (!path) return undefined;
  return path.split('.').reduce<unknown>((current, key) => {
    if (current === null || current === undefined) return undefined;
    if (typeof current !== 'object') return undefined;
    return (current as Record<string, unknown>)[key];
  }, obj);
}

// Fase 100-02: extraído do executor (fonte única, Deno+browser). Comportamento IDÊNTICO ao legado.
// deno-lint-ignore-file no-explicit-any
export function getValueFromContext(path: string, context: any): any {
  if (!path) return null;
  const parts = path.split('.');
  let value: any = context;
  if (parts.length === 1 && value?.[parts[0]] === undefined && context?.variables) {
    const vv = context.variables[parts[0]];
    if (vv !== undefined) return vv;
  }
  for (const part of parts) {
    value = value?.[part];
    if (value === undefined) return null;
  }
  return value;
}

export interface InterpolateOptions {
  /** F4: não-resolvido vira '' (só no corpo enviado ao cliente) */
  blankUnresolved?: boolean;
}

export function interpolateTemplate(template: string, context: any, opts?: InterpolateOptions): string {
  if (!template) return '';
  const blank = opts?.blankUnresolved === true;
  return template.replace(/\{\{([^}]+)\}\}/g, (match, path) => {
    const value = getValueFromContext(String(path).trim(), context);
    if (value !== null && value !== undefined) return String(value);
    return blank ? '' : match; // legado: mantém literal quando NÃO é caminho de envio
  });
}

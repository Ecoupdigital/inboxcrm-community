/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
// =====================================================
// JSON SCHEMA VALIDATOR (Fase 49-03)
// Validacao runtime simples (sem Ajv) para output_schema de custom tools.
// Cobre os checks essenciais que a UI promete em 49-02:
//   - type check (object/array/string/number/boolean/null)
//   - required keys em objetos
//   - propriedades aninhadas (recursivo)
//   - itens de array (recursivo)
//
// Out of scope: oneOf/anyOf/allOf/format/pattern/enum (defer).
// =====================================================

export interface ValidationError {
  path: string;
  message: string;
}

export function validateAgainstSchema(
  value: unknown,
  schema: Record<string, any>,
  pathPrefix = ''
): ValidationError[] {
  const errors: ValidationError[] = [];

  if (!schema || typeof schema !== 'object') return errors;

  // type check
  if (schema.type) {
    const t = jsonType(value);
    if (t !== schema.type) {
      errors.push({
        path: pathPrefix || '$',
        message: `expected type ${schema.type}, got ${t}`,
      });
      return errors; // nao vale validar propriedades de tipo errado
    }
  }

  // required keys (objetos)
  if (
    Array.isArray(schema.required) &&
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value)
  ) {
    for (const key of schema.required) {
      if (!(key in (value as Record<string, unknown>))) {
        errors.push({
          path: pathPrefix ? `${pathPrefix}.${key}` : key,
          message: 'required field missing',
        });
      }
    }
  }

  // recurse properties
  if (
    schema.properties &&
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value)
  ) {
    for (const [key, subSchema] of Object.entries(schema.properties)) {
      if (key in (value as Record<string, unknown>)) {
        const subPath = pathPrefix ? `${pathPrefix}.${key}` : key;
        errors.push(
          ...validateAgainstSchema(
            (value as Record<string, unknown>)[key],
            subSchema as Record<string, any>,
            subPath
          )
        );
      }
    }
  }

  // array items
  if (schema.items && Array.isArray(value)) {
    value.forEach((item, idx) => {
      errors.push(
        ...validateAgainstSchema(
          item,
          schema.items as Record<string, any>,
          `${pathPrefix}[${idx}]`
        )
      );
    });
  }

  return errors;
}

function jsonType(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  return typeof v;
}

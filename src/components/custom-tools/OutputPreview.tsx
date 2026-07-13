/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
/**
 * OutputPreview — preview ao vivo do `output_template` aplicado em mock context.
 *
 * Reutilizavel:
 *  - Usado por OutputMappingBuilder (49-02) na coluna direita do editor.
 *  - Tambem util pra inspecionar tools existentes em outras telas (debugging,
 *    dialog de visualizacao read-only).
 *
 * Faz validacao "leve" client-side contra o schema (root type + required keys
 * + typeof simples por property). NAO usa Ajv — checks basicos sao suficientes
 * pra preview e mantem bundle leve. Backend (49-03) faz validacao real.
 *
 * Introduzido em fase 49-02.
 */
import { useMemo } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2 } from 'lucide-react';

import { CodeBlock } from '@/components/ui/code-block';
import { Badge } from '@/components/ui/badge';
import type { CustomToolStep } from '@/hooks/useCustomTools';
import { generateMockContext } from '@/lib/customTools/outputSchema';
import { interpolateClient } from '@/lib/customTools/interpolate';

export interface OutputPreviewProps {
  /** output_template parseado. NULL = legacy mode (stepResult cru). */
  template: any | null;
  /** Steps da tool — usados pra gerar mock context. */
  steps: CustomToolStep[];
  /** Opcional: valida preview contra schema e exibe warnings inline. */
  schema?: Record<string, any> | null;
  /** Opcional: erro de parse do template (mostrado em vez do preview). */
  templateError?: string | null;
}

type SchemaWarning = { path: string; message: string };

export function OutputPreview({ template, steps, schema, templateError }: OutputPreviewProps) {
  const mockContext = useMemo(() => generateMockContext(steps), [steps]);

  const interpolated = useMemo(() => {
    if (template === null || template === undefined) return null;
    try {
      return interpolateClient(template, mockContext);
    } catch (e) {
      return { __preview_error: (e as Error).message };
    }
  }, [template, mockContext]);

  const warnings = useMemo<SchemaWarning[]>(() => {
    if (!schema || template === null || template === undefined) return [];
    if (interpolated && typeof interpolated === 'object' && '__preview_error' in interpolated) {
      return [];
    }
    return validateClientSide(interpolated, schema, '');
  }, [interpolated, schema, template]);

  if (templateError) {
    return (
      <div className="rounded-md border border-destructive/50 bg-destructive/5 p-3">
        <div className="flex items-start gap-2 text-destructive">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
          <div className="space-y-1">
            <p className="text-xs font-medium">Template invalido</p>
            <p className="font-mono text-[11px] leading-relaxed">{templateError}</p>
          </div>
        </div>
      </div>
    );
  }

  if (template === null || template === undefined) {
    return (
      <div className="rounded-md border border-dashed bg-muted/30 p-3 text-xs text-muted-foreground">
        <p className="font-medium mb-1">Template vazio (modo legacy)</p>
        <p className="text-[11px]">
          Sem template definido, a tool retorna o resultado cru do ultimo step. Defina um JSON com
          placeholders <code className="font-mono">{`{{step_X_output.field}}`}</code> pra controlar
          o formato final.
        </p>
      </div>
    );
  }

  const previewCode = JSON.stringify(interpolated, null, 2);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground">Preview ao vivo</span>
        {schema && warnings.length === 0 ? (
          <Badge
            variant="outline"
            className="gap-1 border-emerald-500/50 text-emerald-700 dark:text-emerald-400"
          >
            <CheckCircle2 className="h-3 w-3" />
            Bate com schema
          </Badge>
        ) : null}
        {schema && warnings.length > 0 ? (
          <Badge
            variant="outline"
            className="gap-1 border-amber-500/50 text-amber-700 dark:text-amber-400"
          >
            <AlertTriangle className="h-3 w-3" />
            {warnings.length} aviso{warnings.length > 1 ? 's' : ''}
          </Badge>
        ) : null}
      </div>

      <CodeBlock code={previewCode} language="json" copy maxHeight={260} />

      {warnings.length > 0 ? (
        <ul className="space-y-1 rounded-md border border-amber-500/40 bg-amber-50/60 p-2 text-[11px] dark:bg-amber-950/30">
          {warnings.map((w, i) => (
            <li key={i} className="flex items-start gap-1.5 text-amber-800 dark:text-amber-300">
              <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" />
              <span className="font-mono">
                {w.path ? <strong>{w.path}: </strong> : null}
                {w.message}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/**
 * Validacao client-side leve. Cobre:
 *  - Root type bate (`object`, `array`, primitives via typeof)
 *  - Keys em `required[]` estao presentes
 *  - Cada property recursivamente: type bate via jsonTypeOf
 *
 * NAO cobre: oneOf/anyOf/allOf/format/pattern/enum/items recursivo (backend valida).
 */
function validateClientSide(
  value: any,
  schema: Record<string, any>,
  path: string,
): SchemaWarning[] {
  const out: SchemaWarning[] = [];
  if (!schema || typeof schema !== 'object') return out;

  if (schema.type) {
    const actual = jsonTypeOf(value);
    if (actual !== schema.type && !(schema.type === 'number' && actual === 'integer')) {
      out.push({
        path,
        message: `tipo esperado "${schema.type}", recebeu "${actual}"`,
      });
      // Continua para checar required mesmo assim — pode ajudar usuario a iterar.
    }
  }

  if (schema.type === 'object' && value && typeof value === 'object' && !Array.isArray(value)) {
    const required = Array.isArray(schema.required) ? schema.required : [];
    for (const key of required) {
      if (!(key in value)) {
        out.push({
          path: path ? `${path}.${key}` : key,
          message: 'campo obrigatorio faltando',
        });
      }
    }
    const properties = schema.properties && typeof schema.properties === 'object'
      ? schema.properties
      : {};
    for (const [propKey, propSchema] of Object.entries(properties)) {
      if (propKey in value) {
        out.push(
          ...validateClientSide(
            value[propKey],
            propSchema as Record<string, any>,
            path ? `${path}.${propKey}` : propKey,
          ),
        );
      }
    }
  }

  return out;
}

function jsonTypeOf(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : 'number';
  return typeof v;
}

/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
/**
 * OutputMappingBuilder — editor do `output_template` com lista lateral de
 * steps disponiveis e preview ao vivo. Layout em 3 colunas:
 *
 *   [ Steps + paths ]   [ Template editor ]   [ Preview ao vivo ]
 *
 * - Coluna esquerda: lista de steps com paths clicaveis (copia pro clipboard).
 * - Coluna meio: textarea monospace + botao "inserir path" + validacao live.
 * - Coluna direita: <OutputPreview> aplicando interpolateClient em mock context.
 *
 * Validacao usa parseOutputTemplate. Template invalido NAO propaga onChange
 * (mantem ultimo valor valido em formData) e UI mostra erro inline.
 *
 * Introduzido em fase 49-02. Schema editor (49-01) e renderizado acima deste
 * componente nos dialogs Create/Edit, com Separator entre eles.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Layers, ArrowRight } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { CustomToolStep } from '@/hooks/useCustomTools';
import { listStepPaths, parseOutputTemplate } from '@/lib/customTools/outputSchema';
import { OutputPreview } from './OutputPreview';

export interface OutputMappingBuilderProps {
  steps: CustomToolStep[];
  /** Valor atual do output_template. NULL = legacy mode (sem template). */
  value: any | null;
  onChange: (next: any | null) => void;
  /** Opcional: passa o schema atual pro preview validar contra. */
  schema?: Record<string, any> | null;
}

const PLACEHOLDER_TEMPLATE = `{
  "result": "{{step_1_output.body.example}}"
}`;

function stringifyTemplate(value: any | null): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return '';
  }
}

export function OutputMappingBuilder({ steps, value, onChange, schema }: OutputMappingBuilderProps) {
  const [text, setText] = useState<string>(() => stringifyTemplate(value));
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Resync quando value externo muda (ex: edit dialog carregou outra tool).
  useEffect(() => {
    const parsed = parseOutputTemplate(text);
    const matches = parsed.ok && JSON.stringify(parsed.value) === JSON.stringify(value ?? null);
    if (!matches) {
      setText(stringifyTemplate(value));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const parseResult = useMemo(() => parseOutputTemplate(text), [text]);

  const handleChange = useCallback(
    (next: string) => {
      setText(next);
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        const result = parseOutputTemplate(next);
        if (result.ok) {
          onChange(result.value ?? null);
        }
        // Se invalido: nao propaga onChange. UI ja mostra erro inline.
      }, 200);
    },
    [onChange],
  );

  const insertAtCursor = useCallback(
    (snippet: string) => {
      const ta = textareaRef.current;
      if (!ta) {
        handleChange(text + snippet);
        return;
      }
      const start = ta.selectionStart ?? text.length;
      const end = ta.selectionEnd ?? text.length;
      const next = text.slice(0, start) + snippet + text.slice(end);
      handleChange(next);
      // Reposiciona cursor depois do snippet inserido.
      requestAnimationFrame(() => {
        const pos = start + snippet.length;
        ta.focus();
        ta.setSelectionRange(pos, pos);
      });
    },
    [text, handleChange],
  );

  const copyPath = useCallback(async (path: string) => {
    const snippet = `{{${path}}}`;
    try {
      await navigator.clipboard.writeText(snippet);
      toast.success(`Copiado: ${snippet}`);
    } catch {
      toast.error('Falha ao copiar');
    }
  }, []);

  const pathsByStep = useMemo(() => {
    return steps.map((step) => ({ step, paths: listStepPaths(step) }));
  }, [steps]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <Label className="text-base">Output Mapping</Label>
          <p className="text-xs text-muted-foreground mt-0.5">
            Monte o JSON final que a tool retorna. Use{' '}
            <code className="font-mono text-[11px]">{`{{step_X_output.field}}`}</code> pra puxar
            valores dos steps.
          </p>
        </div>
        {parseResult.ok && text.trim() ? (
          <Badge
            variant="outline"
            className="gap-1 border-emerald-500/50 text-emerald-700 dark:text-emerald-400"
          >
            Template valido
          </Badge>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_2fr_1.5fr]">
        {/* Coluna esquerda: steps + paths */}
        <div className="rounded-md border bg-muted/20 p-2">
          <div className="flex items-center gap-1.5 px-1 pb-1.5 text-xs font-medium text-muted-foreground">
            <Layers className="h-3.5 w-3.5" />
            Steps disponiveis
          </div>
          <ScrollArea className="h-[320px]">
            {steps.length === 0 ? (
              <div className="px-1 py-2 text-[11px] text-muted-foreground leading-relaxed">
                Adicione steps na aba <strong>Steps</strong> primeiro. Voce ainda pode escrever
                paths literais no template (ex.{' '}
                <code className="font-mono">{`{{input.foo}}`}</code>).
              </div>
            ) : (
              <ul className="space-y-2">
                {pathsByStep.map(({ step, paths }) => (
                  <li key={step.id} className="rounded border bg-background p-1.5">
                    <div className="flex items-center gap-1.5 px-1 pb-1">
                      <Badge variant="secondary" className="text-[10px] px-1 py-0">
                        {step.type}
                      </Badge>
                      <span className="text-xs font-medium truncate" title={step.label}>
                        {step.label}
                      </span>
                    </div>
                    <ul className="space-y-0.5">
                      {paths.map((p) => (
                        <li key={p}>
                          <button
                            type="button"
                            onClick={() => copyPath(p)}
                            className="flex w-full items-center gap-1 rounded px-1 py-0.5 text-left font-mono text-[10px] text-muted-foreground hover:bg-muted hover:text-foreground"
                            title="Clique para copiar {{...}} pra area de transferencia"
                          >
                            <Copy className="h-2.5 w-2.5 shrink-0 opacity-50" />
                            <span className="truncate">{p}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </ScrollArea>
        </div>

        {/* Coluna meio: editor */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="output_template_text" className="text-xs">
              Template JSON
            </Label>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="gap-1 h-7 text-xs">
                  <ArrowRight className="h-3 w-3" />
                  Inserir path
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="max-h-72 overflow-y-auto">
                {steps.length === 0 ? (
                  <DropdownMenuItem disabled>Sem steps disponiveis</DropdownMenuItem>
                ) : (
                  pathsByStep.map(({ step, paths }, idx) => (
                    <div key={step.id}>
                      {idx > 0 ? <DropdownMenuSeparator /> : null}
                      <DropdownMenuLabel className="text-[10px] uppercase tracking-wide text-muted-foreground">
                        {step.label}
                      </DropdownMenuLabel>
                      {paths.map((p) => (
                        <DropdownMenuItem
                          key={p}
                          onSelect={() => insertAtCursor(`{{${p}}}`)}
                          className="font-mono text-[11px]"
                        >
                          {p}
                        </DropdownMenuItem>
                      ))}
                    </div>
                  ))
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <Textarea
            id="output_template_text"
            ref={textareaRef}
            value={text}
            onChange={(e) => handleChange(e.target.value)}
            rows={12}
            className="font-mono text-xs"
            spellCheck={false}
            placeholder={PLACEHOLDER_TEMPLATE}
          />
          {!parseResult.ok ? (
            <div className="rounded-md border border-destructive/50 bg-destructive/5 p-2 text-[11px] text-destructive">
              <span className="font-mono leading-relaxed">{parseResult.error}</span>
            </div>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              Vazio = modo legacy (retorna ultimo stepResult cru).
            </p>
          )}
        </div>

        {/* Coluna direita: preview */}
        <OutputPreview
          template={parseResult.ok ? parseResult.value : null}
          steps={steps}
          schema={schema}
          templateError={parseResult.ok ? null : parseResult.error}
        />
      </div>
    </div>
  );
}

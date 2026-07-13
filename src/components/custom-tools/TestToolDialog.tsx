/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
/**
 * TestToolDialog — Modal que executa uma custom tool ad-hoc via
 * `custom-tool-executor` Edge Function e mostra output formatado.
 *
 * Fase 50-03 (CTQ50-03) — Resolve BLOCKER UX-001 (botao testar dead-end).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  Play,
  RotateCcw,
  Loader2,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';

import type { CustomTool } from '@/hooks/useCustomTools';
import {
  useTestCustomTool,
  type TestToolResult,
  type TestToolStepExecuted,
} from '@/hooks/useTestCustomTool';
import {
  extractInputFields,
  coerceInputValue,
  type InputFieldSpec,
} from '@/lib/customTools/testTool';

interface TestToolDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tool: CustomTool;
}

export function TestToolDialog({ open, onOpenChange, tool }: TestToolDialogProps) {
  const fields = useMemo<InputFieldSpec[]>(
    () => extractInputFields(tool?.input_schema),
    [tool?.input_schema],
  );

  const hasSteps = (tool?.steps?.length ?? 0) > 0;

  // form state: { [fieldName]: string | boolean }
  const [formValues, setFormValues] = useState<Record<string, any>>({});
  const [dryRun, setDryRun] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<'result' | 'raw' | 'steps'>('result');

  const test = useTestCustomTool();
  const result: TestToolResult | undefined = test.data;
  const isLoading = test.isPending;
  const networkError = test.error;

  // Reset state quando o modal abre/fecha ou tool muda
  const lastToolIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!open) return;
    if (lastToolIdRef.current === tool?.id) return;
    lastToolIdRef.current = tool?.id ?? null;
    // popular com defaults do schema
    const initial: Record<string, any> = {};
    for (const f of fields) {
      if (f.default !== undefined) {
        initial[f.name] =
          typeof f.default === 'object' ? JSON.stringify(f.default, null, 2) : String(f.default);
      } else if (f.type === 'boolean') {
        initial[f.name] = false;
      } else {
        initial[f.name] = '';
      }
    }
    setFormValues(initial);
    setDryRun(false);
    setActiveTab('result');
    test.reset();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, tool?.id, fields]);

  // Quando fecha, limpa state
  useEffect(() => {
    if (!open) {
      lastToolIdRef.current = null;
    }
  }, [open]);

  const missingRequired = useMemo(() => {
    return fields
      .filter((f) => f.required)
      .filter((f) => {
        const v = formValues[f.name];
        if (f.type === 'boolean') return false; // boolean sempre tem valor
        return v === undefined || v === null || String(v).trim() === '';
      })
      .map((f) => f.name);
  }, [fields, formValues]);

  const canExecute = hasSteps && missingRequired.length === 0 && !isLoading;

  const handleFieldChange = (name: string, value: any) => {
    setFormValues((prev) => ({ ...prev, [name]: value }));
  };

  const handleExecute = () => {
    const args: Record<string, any> = {};
    for (const f of fields) {
      const raw = formValues[f.name];
      const coerced = coerceInputValue(raw, f.type);
      if (coerced !== undefined) {
        args[f.name] = coerced;
      }
    }
    test.mutate({ tool_name: tool.name, args, dry_run: dryRun });
  };

  const handleReset = () => {
    const cleared: Record<string, any> = {};
    for (const f of fields) {
      cleared[f.name] = f.type === 'boolean' ? false : '';
    }
    setFormValues(cleared);
    setDryRun(false);
    setActiveTab('result');
    test.reset();
  };

  const handleClose = (next: boolean) => {
    if (!next && isLoading) return; // nao fecha mid-flight
    onOpenChange(next);
  };

  return (
    <TooltipProvider delayDuration={200}>
      <Dialog open={open} onOpenChange={handleClose}>
        <DialogContent className="sm:max-w-4xl">
          <DialogHeader>
            <div className="flex items-center gap-2 flex-wrap">
              <DialogTitle className="text-base sm:text-lg">
                testar <span className="font-mono">{tool?.display_name}</span>
              </DialogTitle>
              {tool?.category && (
                <Badge variant="outline" className="text-[10px] uppercase">
                  {tool.category}
                </Badge>
              )}
            </div>
            <DialogDescription className="text-xs">
              execucao real contra <code className="font-mono text-[11px]">custom-tool-executor</code>.
              use <strong>dry run</strong> pra simular sem persistir no banco.
            </DialogDescription>
          </DialogHeader>

          {!hasSteps && (
            <Alert variant="destructive" className="my-2">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>tool sem steps configurados</AlertTitle>
              <AlertDescription>
                adicione pelo menos um step na aba <strong>steps</strong> do builder antes de testar.
              </AlertDescription>
            </Alert>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
            {/* ESQUERDA — INPUTS */}
            <section className="space-y-4 min-w-0">
              <div className="flex items-center justify-between gap-3 border-b border-border/50 pb-2">
                <h3 className="text-xs font-mono uppercase tracking-[0.1em] text-muted-foreground">
                  // inputs
                </h3>
                <label className="flex items-center gap-2 text-xs font-mono cursor-pointer">
                  <Switch
                    checked={dryRun}
                    onCheckedChange={setDryRun}
                    disabled={isLoading}
                    aria-label="alternar dry run"
                  />
                  <span className={dryRun ? 'text-primary' : 'text-muted-foreground'}>
                    dry_run
                  </span>
                </label>
              </div>

              {fields.length === 0 ? (
                <p className="text-xs text-muted-foreground font-mono py-4 text-center">
                  // esta tool nao declara inputs
                </p>
              ) : (
                <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
                  {fields.map((field) => (
                    <FieldInput
                      key={field.name}
                      field={field}
                      value={formValues[field.name]}
                      onChange={(v) => handleFieldChange(field.name, v)}
                      disabled={isLoading}
                    />
                  ))}
                </div>
              )}
            </section>

            {/* DIREITA — OUTPUT */}
            <section className="space-y-2 min-w-0">
              <div className="flex items-center justify-between gap-3 border-b border-border/50 pb-2">
                <h3 className="text-xs font-mono uppercase tracking-[0.1em] text-muted-foreground">
                  // output
                </h3>
                {result?.duration_ms !== undefined && (
                  <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
                    executado em {result.duration_ms}ms
                  </span>
                )}
              </div>

              {/* Loading */}
              {isLoading && (
                <div className="py-8 flex flex-col items-center justify-center gap-2 text-muted-foreground">
                  <Loader2 className="h-6 w-6 animate-spin" />
                  <p className="text-xs font-mono">// invocando custom-tool-executor...</p>
                </div>
              )}

              {/* Empty state */}
              {!isLoading && !result && !networkError && (
                <div className="py-8 text-center space-y-2">
                  <Play className="h-8 w-8 mx-auto text-muted-foreground/50" />
                  <p className="text-xs font-mono text-muted-foreground">
                    // configure inputs e clique <strong>executar</strong>
                  </p>
                </div>
              )}

              {/* Network error */}
              {!isLoading && networkError && (
                <Alert variant="destructive">
                  <XCircle className="h-4 w-4" />
                  <AlertTitle>falha de rede</AlertTitle>
                  <AlertDescription className="text-xs font-mono break-words">
                    {networkError.message}
                  </AlertDescription>
                </Alert>
              )}

              {/* Resultado */}
              {!isLoading && result && (
                <Tabs
                  value={activeTab}
                  onValueChange={(v) => setActiveTab(v as 'result' | 'raw' | 'steps')}
                >
                  <TabsList className="w-full justify-start overflow-x-auto sm:grid sm:grid-cols-3">
                    <TabsTrigger value="result" className="shrink-0">
                      result
                    </TabsTrigger>
                    <TabsTrigger value="raw" className="shrink-0">
                      raw
                    </TabsTrigger>
                    <TabsTrigger value="steps" className="shrink-0">
                      steps ({result.steps_executed?.length ?? 0})
                    </TabsTrigger>
                  </TabsList>

                  <TabsContent value="result" className="space-y-2 mt-3">
                    {result.success ? (
                      <Alert>
                        <CheckCircle2 className="h-4 w-4 text-success" />
                        <AlertTitle className="text-success">execucao bem-sucedida</AlertTitle>
                        <AlertDescription className="text-xs font-mono">
                          {dryRun ? 'dry run (nao persistiu no banco)' : 'execucao real registrada'}
                        </AlertDescription>
                      </Alert>
                    ) : (
                      <Alert variant="destructive">
                        <XCircle className="h-4 w-4" />
                        <AlertTitle>
                          {result.code ?? 'execucao falhou'}
                        </AlertTitle>
                        <AlertDescription className="text-xs font-mono break-words space-y-2">
                          <div>{result.error}</div>
                          {result.details && result.details.length > 0 && (
                            <ul className="list-disc ml-4 space-y-1">
                              {result.details.map((d, i) => (
                                <li key={i}>
                                  <code className="text-[11px]">{d.path}</code>: {d.message}
                                </li>
                              ))}
                            </ul>
                          )}
                        </AlertDescription>
                      </Alert>
                    )}

                    <JsonBlock label="output" value={result.result} />
                  </TabsContent>

                  <TabsContent value="raw" className="mt-3">
                    <JsonBlock label="full response" value={result} />
                  </TabsContent>

                  <TabsContent value="steps" className="mt-3 space-y-2">
                    {(result.steps_executed ?? []).length === 0 ? (
                      <p className="text-xs font-mono text-muted-foreground text-center py-4">
                        // nenhum step executado
                      </p>
                    ) : (
                      result.steps_executed!.map((step, idx) => (
                        <StepCard key={`${step.step_id}-${idx}`} step={step} index={idx} />
                      ))
                    )}
                  </TabsContent>
                </Tabs>
              )}
            </section>
          </div>

          <DialogFooter className="sticky bottom-0 -mx-4 -mb-4 sm:-mx-6 sm:-mb-6 flex flex-row items-center justify-between gap-2 border-t bg-background px-4 py-3 sm:px-6 sm:py-4">
            <Button
              variant="ghost"
              onClick={handleReset}
              disabled={isLoading}
              className="gap-2"
              aria-label="limpar form e resultado"
            >
              <RotateCcw className="h-4 w-4" />
              limpar
            </Button>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                onClick={() => handleClose(false)}
                disabled={isLoading}
              >
                cancelar
              </Button>
              <Tooltip>
                <TooltipTrigger asChild>
                  {/* span wrapper deixa o Tooltip funcionar em botao disabled */}
                  <span tabIndex={canExecute ? -1 : 0}>
                    <Button
                      onClick={handleExecute}
                      disabled={!canExecute}
                      className="gap-2"
                      aria-label="executar tool"
                    >
                      {isLoading ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Play className="h-4 w-4" />
                      )}
                      executar
                    </Button>
                  </span>
                </TooltipTrigger>
                {!canExecute && !isLoading && (
                  <TooltipContent>
                    {!hasSteps
                      ? 'adicione steps antes de testar'
                      : missingRequired.length > 0
                        ? `preencha campos obrigatorios: ${missingRequired.join(', ')}`
                        : ''}
                  </TooltipContent>
                )}
              </Tooltip>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </TooltipProvider>
  );
}

// ============================================================================
// FieldInput — renderiza Input / Textarea / Switch baseado no tipo do schema
// ============================================================================

interface FieldInputProps {
  field: InputFieldSpec;
  value: any;
  onChange: (v: any) => void;
  disabled: boolean;
}

function FieldInput({ field, value, onChange, disabled }: FieldInputProps) {
  const useTextarea = field.type === 'object' || field.type === 'array';
  const isBoolean = field.type === 'boolean';
  const inputId = `test-input-${field.name}`;

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2 flex-wrap">
        <Label htmlFor={inputId} className="text-xs font-mono">
          {field.name}
        </Label>
        <Badge variant="outline" className="text-[9px] uppercase font-mono">
          {field.type}
        </Badge>
        {field.required && (
          <Badge variant="destructive" className="text-[9px] uppercase">
            required
          </Badge>
        )}
      </div>
      {field.description && (
        <p className="text-[11px] text-muted-foreground">{field.description}</p>
      )}
      {isBoolean ? (
        <div className="flex items-center gap-2 py-1">
          <Switch
            id={inputId}
            checked={Boolean(value)}
            onCheckedChange={onChange}
            disabled={disabled}
          />
          <span className="text-xs font-mono text-muted-foreground">
            {value ? 'true' : 'false'}
          </span>
        </div>
      ) : useTextarea ? (
        <Textarea
          id={inputId}
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          placeholder={
            field.type === 'array' ? '[]  // JSON array' : '{}  // JSON object'
          }
          rows={3}
          className="font-mono text-xs"
        />
      ) : (
        <Input
          id={inputId}
          type={field.type === 'number' || field.type === 'integer' ? 'number' : 'text'}
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          placeholder={field.required ? 'obrigatorio' : 'opcional'}
          className="font-mono text-xs"
        />
      )}
    </div>
  );
}

// ============================================================================
// JsonBlock — preview JSON pretty
// ============================================================================

function JsonBlock({ label, value }: { label?: string; value: any }) {
  const json =
    value === undefined
      ? 'undefined'
      : (() => {
          try {
            return JSON.stringify(value, null, 2);
          } catch {
            return String(value);
          }
        })();

  return (
    <div className="space-y-1">
      {label && (
        <p className="text-[10px] font-mono uppercase tracking-[0.1em] text-muted-foreground">
          // {label}
        </p>
      )}
      <pre className="text-[11px] font-mono bg-muted/40 border border-border/50 rounded-md p-3 overflow-x-auto max-h-[280px] overflow-y-auto whitespace-pre-wrap break-words">
        {json}
      </pre>
    </div>
  );
}

// ============================================================================
// StepCard — accordion compacto pra cada step executado
// ============================================================================

function StepCard({ step, index }: { step: TestToolStepExecuted; index: number }) {
  const [expanded, setExpanded] = useState(false);
  const Icon = expanded ? ChevronDown : ChevronRight;
  const statusColor =
    step.status === 'success'
      ? 'text-success'
      : step.status === 'failed'
        ? 'text-destructive'
        : 'text-muted-foreground';

  return (
    <div className="border border-border/50 rounded-md bg-card/40">
      <button
        type="button"
        onClick={() => setExpanded((p) => !p)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 hover:bg-accent/40 transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Icon className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
          <span className="text-xs font-mono text-muted-foreground tabular-nums shrink-0">
            #{index + 1}
          </span>
          <span className="text-xs font-mono truncate">{step.step_id}</span>
          {step.type && (
            <Badge variant="outline" className="text-[9px] uppercase font-mono shrink-0">
              {step.type}
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className={`text-[10px] uppercase font-mono ${statusColor}`}>
            {step.status}
          </span>
          <span className="text-[10px] font-mono text-muted-foreground tabular-nums">
            {step.duration_ms}ms
          </span>
        </div>
      </button>
      {expanded && (
        <div className="px-3 pb-3 pt-1 space-y-2 border-t border-border/40">
          {step.error && (
            <Alert variant="destructive" className="py-2">
              <AlertDescription className="text-xs font-mono break-words">
                {step.error}
              </AlertDescription>
            </Alert>
          )}
          <JsonBlock label="output" value={step.output} />
        </div>
      )}
    </div>
  );
}

/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
/**
 * OutputSchemaEditor — editor de JSON Schema para o output das custom tools.
 *
 * Padrao alinhado com fase 48 (SystemToolForm.tsx):
 *  - Textarea monospace com validacao live via parseOutputSchema
 *  - Badge verde "JSON Schema valido" / banner vermelho com erro inline
 *  - Botao "Carregar exemplo" (dropdown placeholder ate 49-04 popular)
 *  - Copy-to-clipboard
 *  - Preview pretty-printed em <details>
 *
 * Debounce 200ms no onChange pra evitar parse a cada keystroke.
 *
 * Introduzido em fase 49-01. Mapping de steps -> template e adicionado em 49-02.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle, Copy, FileCode2, Sparkles } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  DEFAULT_OUTPUT_SCHEMA,
  isDefaultOutputSchema,
  parseOutputSchema,
} from '@/lib/customTools/outputSchema';
import {
  OUTPUT_EXAMPLES,
  type OutputExample,
} from '@/lib/customTools/exampleTemplates';

export interface OutputSchemaEditorProps {
  value: Record<string, any> | null;
  onChange: (next: Record<string, any> | null) => void;
  /**
   * Callback opcional que recebe um exemplo escolhido no dropdown
   * "Carregar exemplo". Quando o parent fornece, este editor delega
   * pra ele carregar SIMULTANEAMENTE schema + template (alinhando os
   * dois editores). Sem callback, apenas o schema e carregado.
   *
   * Introduzido em fase 49-04.
   */
  onLoadExample?: (example: OutputExample) => void;
  /**
   * Valor atual do output_template (so usado pra detectar se ja existe
   * conteudo nao-default que vai ser sobrescrito). Opcional.
   */
  currentTemplate?: any | null;
}

function stringifySafe(value: unknown): string {
  try {
    return JSON.stringify(value ?? DEFAULT_OUTPUT_SCHEMA, null, 2);
  } catch {
    return JSON.stringify(DEFAULT_OUTPUT_SCHEMA, null, 2);
  }
}

export function OutputSchemaEditor({
  value,
  onChange,
  onLoadExample,
  currentTemplate,
}: OutputSchemaEditorProps) {
  const [text, setText] = useState<string>(() => stringifySafe(value));
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pendingExample, setPendingExample] = useState<OutputExample | null>(null);

  // Sincroniza textarea se o `value` externo mudar (ex: edit dialog carregou nova tool).
  // Pra evitar override enquanto user digita, so resincroniza se text atual nao parseia
  // para o mesmo valor.
  useEffect(() => {
    const parsed = parseOutputSchema(text);
    const matchesValue =
      parsed.ok && JSON.stringify(parsed.value) === JSON.stringify(value ?? DEFAULT_OUTPUT_SCHEMA);
    if (!matchesValue) {
      setText(stringifySafe(value));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  // Limpa debounce no unmount.
  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const parseResult = useMemo(() => parseOutputSchema(text), [text]);

  const handleChange = useCallback(
    (nextText: string) => {
      setText(nextText);
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        const result = parseOutputSchema(nextText);
        if (result.ok) {
          onChange(result.value);
        }
        // Se invalido: NAO propaga pra cima. UI ja mostra erro inline.
      }, 200);
    },
    [onChange],
  );

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Schema copiado pra area de transferencia');
    } catch {
      toast.error('Falha ao copiar schema');
    }
  }, [text]);

  const handleFormat = useCallback(() => {
    const result = parseOutputSchema(text);
    if (!result.ok) {
      toast.error('Nao da pra formatar JSON invalido');
      return;
    }
    setText(JSON.stringify(result.value, null, 2));
  }, [text]);

  // Detecta se o estado atual ja tem schema ou template "nao-default" que
  // seria sobrescrito pelo exemplo. Usa AlertDialog pra confirmar.
  const hasContentToOverwrite = useMemo(() => {
    const schemaNonDefault = !isDefaultOutputSchema(value ?? null);
    const templateNonEmpty =
      currentTemplate !== null && currentTemplate !== undefined &&
      !(typeof currentTemplate === 'object' && Object.keys(currentTemplate).length === 0);
    return schemaNonDefault || templateNonEmpty;
  }, [value, currentTemplate]);

  const pickExample = useCallback(
    (example: OutputExample) => {
      if (hasContentToOverwrite) {
        setPendingExample(example);
        return;
      }
      applyExample(example);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hasContentToOverwrite],
  );

  const applyExample = useCallback(
    (example: OutputExample) => {
      // Atualiza textarea (cancela debounce pendente).
      if (debounceRef.current) clearTimeout(debounceRef.current);
      setText(JSON.stringify(example.schema, null, 2));
      if (onLoadExample) {
        // Parent gerencia ambos schema E template juntos.
        onLoadExample(example);
      } else {
        // Fallback: so atualiza schema (template fica ao usuario).
        onChange(example.schema);
        toast.message('Schema do exemplo carregado', {
          description: 'Template precisa ser configurado manualmente.',
        });
      }
    },
    [onChange, onLoadExample],
  );

  const confirmOverwrite = useCallback(() => {
    if (pendingExample) {
      applyExample(pendingExample);
      setPendingExample(null);
    }
  }, [pendingExample, applyExample]);

  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <Label htmlFor="output_schema_text" className="text-base">
          JSON Schema do Output
        </Label>
        <div className="flex flex-wrap items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                className="gap-1"
                data-testid="load-example-trigger"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Carregar exemplo
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-80">
              {OUTPUT_EXAMPLES.map((ex) => (
                <DropdownMenuItem
                  key={ex.id}
                  onSelect={() => pickExample(ex)}
                  className="flex flex-col items-start gap-0.5 py-2.5 cursor-pointer"
                  data-testid={`load-example-item-${ex.id}`}
                >
                  <div className="flex items-center gap-1.5">
                    <FileCode2 className="h-3 w-3 text-muted-foreground" />
                    <span className="font-medium text-sm">{ex.label}</span>
                  </div>
                  <span className="text-[11px] text-muted-foreground leading-snug">
                    {ex.description}
                  </span>
                  <span className="text-[10px] text-muted-foreground/70 leading-snug">
                    {ex.appliesWhen}
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="outline" size="sm" onClick={handleFormat} disabled={!parseResult.ok}>
            Formatar
          </Button>
          <Button variant="outline" size="sm" onClick={handleCopy} className="gap-1">
            <Copy className="h-3.5 w-3.5" />
            Copiar
          </Button>
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        Defina a estrutura JSON que essa tool sempre retornara. A IA usa isso para entender o
        formato do resultado.
      </p>

      <Textarea
        id="output_schema_text"
        value={text}
        onChange={(e) => handleChange(e.target.value)}
        rows={12}
        className="font-mono text-xs"
        spellCheck={false}
        placeholder={JSON.stringify(DEFAULT_OUTPUT_SCHEMA, null, 2)}
      />

      {parseResult.ok ? (
        <Badge variant="outline" className="gap-1 border-emerald-500/50 text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="h-3 w-3" />
          JSON Schema valido
        </Badge>
      ) : (
        <div className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/5 p-2 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
          <span className="font-mono text-xs leading-relaxed">{parseResult.error}</span>
        </div>
      )}

      {parseResult.ok && (
        <details className="rounded-md border bg-muted/30 p-2 text-xs">
          <summary className="cursor-pointer font-medium select-none">Preview pretty-printed</summary>
          <pre className="mt-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words">
            {JSON.stringify(parseResult.value, null, 2)}
          </pre>
        </details>
      )}

      <AlertDialog
        open={pendingExample !== null}
        onOpenChange={(open) => {
          if (!open) setPendingExample(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Sobrescrever schema e template?</AlertDialogTitle>
            <AlertDialogDescription>
              Voce ja configurou schema/template. Carregar o exemplo{' '}
              <strong>{pendingExample?.label}</strong> vai{' '}
              <strong>substituir os dois</strong> pelo conteudo do exemplo. Essa
              acao nao tem undo automatico — copie seu conteudo antes se quiser
              preservar.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="overwrite-cancel">Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmOverwrite}
              data-testid="overwrite-confirm"
            >
              Sobrescrever
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

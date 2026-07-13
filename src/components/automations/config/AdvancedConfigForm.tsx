/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { AlertTriangle } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { AutomationNode } from '@/types/automation';

interface AdvancedConfigFormProps {
  node: AutomationNode;
  onSave: (config: any) => Promise<void>;
  onClose: () => void;
}

// Schema para javascript — alinhado ao executor:
//   { code (max 10000), save_result_to?, timeout_ms (max 10000) }
const javascriptSchema = z.object({
  code: z
    .string()
    .min(1, 'Código é obrigatório')
    .max(10000, 'Código muito grande (máximo 10000 caracteres)'),
  save_result_to: z.string().optional(),
  timeout_ms: z.coerce
    .number()
    .int()
    .min(100, 'Timeout mínimo: 100ms')
    .max(10000, 'Timeout máximo: 10000ms (10s)')
    .default(5000),
  description: z.string().optional(),
});

const defaultJSCode = `// Acesse: input.variables, input.contact, input.deal, input.message
// Retorne via \`return\` ou atribua a \`result\`

const nome = input.contact?.name || "Visitante";
return { greeting: \`Olá, \${nome}!\` };`;

export function AdvancedConfigForm({ node, onSave, onClose }: AdvancedConfigFormProps) {
  const [isSaving, setIsSaving] = useState(false);

  const form = useForm({
    resolver: zodResolver(javascriptSchema),
    defaultValues: {
      code: ( node.config as { code?: string } )?.code ?? defaultJSCode,
      save_result_to: ( node.config as { save_result_to?: string } )?.save_result_to ?? 'js_result',
      timeout_ms: ( node.config as { timeout_ms?: number } )?.timeout_ms ?? 5000,
      description: ( node.config as { description?: string } )?.description ?? '',
    },
  });

  const handleSubmit = async (data: any) => {
    setIsSaving(true);
    try {
      // Preservar config existente
      await onSave({ ...node.config, ...data });
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  if (node.node_subtype !== 'javascript') {
    return (
      <div className="p-4 text-sm text-muted-foreground">
        Tipo avançado não suportado: {node.node_subtype}
      </div>
    );
  }

  const codeLen = ((form.watch('code') as string) || '').length;

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
        <Alert className="border-warning/50 bg-warning/10 [&>svg]:text-warning text-warning-foreground">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle className="text-warning">Nó JavaScript — código roda no runtime da Edge Function</AlertTitle>
          <AlertDescription>
            Requer permissão manual da org (<code className="text-xs">javascript_node_enabled</code>). Proteção por{' '}
            <strong>defesa em camadas</strong> (bloqueio de padrões perigosos: fetch/Deno/import()/globalThis, sombreamento
            de globais, timeout, limite de output) — <strong>NÃO é isolamento forte</strong>. Habilite só para código
            confiável da própria org. Limites: 10KB código, 10s exec, 100KB output. Não use para dados sensíveis.
          </AlertDescription>
        </Alert>

        <FormField
          control={form.control}
          name="code"
          render={({ field }) => (
            <FormItem>
              <FormLabel>
                Código JavaScript *{' '}
                <span className="text-xs text-muted-foreground font-mono ml-2">
                  ({codeLen}/10000)
                </span>
              </FormLabel>
              <FormControl>
                <Textarea
                  className="font-mono text-xs leading-relaxed"
                  rows={16}
                  spellCheck={false}
                  {...field}
                />
              </FormControl>
              <FormDescription>
                Globals seguros: <code>input.variables</code>, <code>input.contact</code>,{' '}
                <code>input.deal</code>, <code>input.message</code>. fetch/Deno/process/window/eval
                bloqueados por heurística — defesa em camadas, não isolamento forte.
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="grid grid-cols-2 gap-3">
          <FormField
            control={form.control}
            name="save_result_to"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Salvar Resultado Em</FormLabel>
                <FormControl>
                  <Input placeholder="js_result" {...field} />
                </FormControl>
                <FormDescription>Variável de contexto</FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="timeout_ms"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Timeout (ms)</FormLabel>
                <FormControl>
                  <Input
                    type="number"
                    min={100}
                    max={10000}
                    step={100}
                    {...field}
                    onChange={(e) => field.onChange(parseInt(e.target.value) || 5000)}
                  />
                </FormControl>
                <FormDescription>Máximo: 10000 (10s)</FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        <FormField
          control={form.control}
          name="description"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Descrição (Opcional)</FormLabel>
              <FormControl>
                <Textarea
                  placeholder="O que este script faz?"
                  rows={2}
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="flex gap-2 pt-2">
          <Button type="submit" disabled={isSaving} className="flex-1">
            {isSaving ? 'Salvando...' : 'Salvar'}
          </Button>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
        </div>
      </form>
    </Form>
  );
}

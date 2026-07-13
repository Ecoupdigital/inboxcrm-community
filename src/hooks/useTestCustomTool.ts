/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
/**
 * Hook de mutation que invoca a Edge Function `custom-tool-executor` direto
 * com a org atual e os args fornecidos pelo TestToolDialog.
 *
 * Fase 50-03 (CTQ50-03) — Resolve BLOCKER UX-001.
 *
 * Body shape esperado pelo executor (`supabase/functions/custom-tool-executor/index.ts`):
 *   { tool_name, org_id, arguments, dry_run }
 *
 * Response shape do executor (success path):
 *   {
 *     success: true,
 *     execution_id: string,
 *     result: any,                          // output final mapeado
 *     steps_executed: StepExecuted[],
 *     duration_ms: number,
 *   }
 *
 * Response shape (output validation falhou):
 *   {
 *     success: false,
 *     execution_id: string,
 *     error: string,
 *     code: 'OUTPUT_VALIDATION_FAILED',
 *     details: Array<{ path; message }>,
 *     steps_executed: StepExecuted[],
 *     duration_ms: number,
 *   }
 */
import { useMutation } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

export interface TestToolStepExecuted {
  step_id: string;
  type?: string;
  status: 'success' | 'failed' | 'skipped';
  output?: any;
  error?: string;
  duration_ms: number;
}

export interface TestToolResult {
  success: boolean;
  result?: any;
  error?: string;
  code?: string;
  details?: Array<{ path: string; message: string }>;
  steps_executed?: TestToolStepExecuted[];
  duration_ms?: number;
  execution_id?: string;
}

export interface TestToolInput {
  tool_name: string;
  args: Record<string, any>;
  dry_run: boolean;
}

export function useTestCustomTool() {
  const { currentOrganization } = useOrganizationContext();

  return useMutation<TestToolResult, Error, TestToolInput>({
    mutationFn: async ({ tool_name, args, dry_run }) => {
      if (!currentOrganization?.id) {
        throw new Error('Nenhuma organização selecionada');
      }
      const start = Date.now();
      const { data, error } = await supabase.functions.invoke('custom-tool-executor', {
        body: {
          tool_name,
          org_id: currentOrganization.id,
          arguments: args,
          dry_run,
        },
      });
      // supabase.functions.invoke so lanca em erro de rede / nao-2xx do edge.
      // Erros logicos (validation, schema fail) vem no body com success=false.
      if (error) {
        // Algumas falhas de schema retornam HTTP 400 com body JSON; o cliente
        // wrapa isso em `error.message` e nao expoe `error.context.body` aqui
        // sempre. Repassamos a mensagem; o caller mostra em alert vermelho.
        throw new Error(error.message ?? 'Falha ao invocar custom-tool-executor');
      }
      const parsed = (data ?? {}) as TestToolResult;
      return {
        ...parsed,
        duration_ms: parsed.duration_ms ?? Date.now() - start,
      };
    },
  });
}

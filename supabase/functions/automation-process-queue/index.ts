/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
// =====================================================
// AUTOMATION QUEUE PROCESSOR
// Processa execuções pendentes chamando automation-executor
// =====================================================

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { getCorsHeaders } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { requireCronSecret } from '../_shared/auth.ts';
import { errorResponse } from '../_shared/cors.ts';

serve(async (req) => {
  const corsH = getCorsHeaders(req.headers.get('origin'));

  // Handle CORS
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsH });
  }

  // Require CRON_SECRET (internal queue processor)
  const cronAuth = requireCronSecret(req);
  if (cronAuth.error || !cronAuth.supabaseAdmin) {
    // errorResponse espera a ORIGIN (string), nao o objeto de headers ja
    // computado — passar corsH gerava CORS errado na resposta 401 (TS2345).
    return errorResponse(cronAuth.error, 401, req.headers.get('origin'));
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, serviceRoleKey);

    console.log('🔄 Processing automation queue...');

    // Buscar execuções pendentes (limitado a 10 por vez)
    const { data: pendingExecutions, error: fetchError } = await supabase
      .from('automation_executions_crmecoup')
      .select('id, automation_id, trigger_data, context_data, started_at')
      .eq('status', 'pending')
      .order('started_at', { ascending: true })
      .limit(10);

    if (fetchError) {
      throw new Error(`Failed to fetch pending executions: ${fetchError.message}`);
    }

    if (!pendingExecutions || pendingExecutions.length === 0) {
      console.log('✅ No pending executions found');
      return new Response(
        JSON.stringify({ message: 'No pending executions', processed: 0 }),
        { headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    console.log(`📋 Found ${pendingExecutions.length} pending execution(s)`);

    const results = [];

    // Processar cada execução
    for (const execution of pendingExecutions) {
      console.log(`▶️  Processing execution ${execution.id} for automation ${execution.automation_id}`);

      try {
        // Atualizar status para running
        await supabase
          .from('automation_executions_crmecoup')
          .update({ status: 'running' })
          .eq('id', execution.id);

        // Chamar automation-executor
        const { data: executorResult, error: executorError } = await supabase.functions.invoke(
          'automation-executor',
          {
            body: {
              automation_id: execution.automation_id,
              trigger_data: execution.trigger_data,
              context: execution.context_data,
              execution_id: execution.id, // Passar ID da execução existente
            },
          }
        );

        if (executorError) {
          throw new Error(`Executor error: ${executorError.message}`);
        }

        console.log(`✅ Execution ${execution.id} completed successfully`);
        results.push({
          execution_id: execution.id,
          status: 'completed',
          result: executorResult,
        });
      } catch (error: any) {
        console.error(`❌ Execution ${execution.id} failed:`, error.message);

        // Marcar como failed
        await supabase
          .from('automation_executions_crmecoup')
          .update({
            status: 'failed',
            error_message: error.message,
            completed_at: new Date().toISOString(),
          })
          .eq('id', execution.id);

        results.push({
          execution_id: execution.id,
          status: 'failed',
          error: error.message,
        });
      }
    }

    const successCount = results.filter((r) => r.status === 'completed').length;
    const failedCount = results.filter((r) => r.status === 'failed').length;

    console.log(`✅ Queue processing complete: ${successCount} succeeded, ${failedCount} failed`);

    return new Response(
      JSON.stringify({
        message: 'Queue processing complete',
        processed: results.length,
        succeeded: successCount,
        failed: failedCount,
        results,
      }),
      {
        headers: { ...corsH, 'Content-Type': 'application/json' },
        status: 200,
      }
    );
  } catch (error: any) {
    console.error('❌ Queue processor error:', error);
    return new Response(
      JSON.stringify({ error: sanitizeError(error) }),
      {
        headers: { ...corsH, 'Content-Type': 'application/json' },
        status: 500,
      }
    );
  }
});

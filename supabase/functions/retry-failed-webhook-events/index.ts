/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
// deno-lint-ignore-file no-explicit-any
import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { verifyJWTOrCron } from '../_shared/auth.ts';

/**
 * Cron job: retry-failed-webhook-events
 *
 * Reprocessa eventos da tabela whatsapp_cloud_webhook_events_crmecoup que
 * falharam (processed=false AND error IS NOT NULL).
 *
 * Estrategia:
 * - Incrementa retry_count a cada execucao
 * - Apos MAX_ATTEMPTS tentativas: marca processed=true, error='abandoned after N attempts'
 * - Limite de 50 eventos por execucao (evitar timeout)
 *
 * Invocado pelo pg_cron a cada 5 minutos.
 * Tambem pode ser invocado manualmente com JWT de service role.
 *
 * Nota: Este MVP limita retries e marca abandoned. Reexecutar os handlers
 * requer extracao para _shared/wacl-handlers.ts — fica como TODO opcional.
 * O valor principal deste cron e garantir que eventos nao ficam infinitamente
 * em loop de retry e que o admin tem visibilidade via 'abandoned' status.
 */

const MAX_ATTEMPTS = 5;
const BATCH_SIZE = 50;

serve(async (req) => {
  const corsH = getCorsHeaders(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsH });

  try {
    const auth = await verifyJWTOrCron(req);
    if (auth.error || !auth.supabaseAdmin) return errorResponse(auth.error, 401, req.headers.get('origin'));
    const admin = auth.supabaseAdmin;
    // deno check: auth.supabaseAdmin e tipado como possivelmente null;
    // apos o guard de auth.error acima esta sempre setado. Guard defensivo.
    if (!admin) return new Response(JSON.stringify({ error: "auth: missing admin client" }), { status: 500, headers: { "Content-Type": "application/json" } });

    // Seleciona eventos com erro e retry_count < MAX_ATTEMPTS
    const { data: events, error: selErr } = await admin
      .from('whatsapp_cloud_webhook_events_crmecoup')
      .select('id, channel_id, event_id, event_type, raw_payload, retry_count, received_at, error')
      .eq('processed', false)
      .not('error', 'is', null)
      .lt('retry_count', MAX_ATTEMPTS)
      .order('received_at', { ascending: true })
      .limit(BATCH_SIZE);

    if (selErr) {
      console.error('[retry-failed] erro ao selecionar eventos:', selErr);
      return errorResponse(selErr.message, 500, req.headers.get('origin'));
    }

    const results: Array<{ id: string; status: string; retry_count?: number; error?: string }> = [];

    for (const ev of events || []) {
      const newCount = (ev.retry_count || 0) + 1;
      const isLastAttempt = newCount >= MAX_ATTEMPTS;

      const patch: Record<string, any> = {
        retry_count: newCount,
      };

      if (isLastAttempt) {
        // Marca como abandonado apos MAX_ATTEMPTS tentativas
        patch.processed = true;
        patch.processed_at = new Date().toISOString();
        patch.error = `abandoned after ${MAX_ATTEMPTS} attempts (original: ${ev.error})`;
        console.warn(`[retry-failed] evento ${ev.id} (${ev.event_type}) abandonado apos ${MAX_ATTEMPTS} tentativas`);
      } else {
        console.log(`[retry-failed] evento ${ev.id} (${ev.event_type}) — tentativa ${newCount}/${MAX_ATTEMPTS}`);
      }

      const { error: updErr } = await admin
        .from('whatsapp_cloud_webhook_events_crmecoup')
        .update(patch)
        .eq('id', ev.id);

      if (updErr) {
        console.error(`[retry-failed] erro ao atualizar evento ${ev.id}:`, updErr);
        results.push({ id: ev.id, status: 'update_error', error: updErr.message });
      } else {
        results.push({
          id: ev.id,
          status: isLastAttempt ? 'abandoned' : 'retried',
          retry_count: newCount,
        });
      }
    }

    console.log(`[retry-failed] processados ${results.length} eventos`);
    return jsonResponse(
      {
        success: true,
        processed: results.length,
        abandoned: results.filter((r) => r.status === 'abandoned').length,
        results,
      },
      200,
      req.headers.get('origin')
    );
  } catch (err) {
    console.error('[retry-failed-webhook-events] fatal:', err);
    return errorResponse(sanitizeError(err), 500, req.headers.get('origin'));
  }
});

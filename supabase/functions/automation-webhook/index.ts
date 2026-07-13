/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
// =====================================================
// AUTOMATION WEBHOOK - Recebe webhooks externos
// Endpoint: https://<project>.supabase.co/functions/v1/automation-webhook/:webhook_id
// =====================================================

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { getCorsHeaders } from '../_shared/cors.ts';
import { createRateLimiter, getClientIp, tooManyRequestsResponse } from '../_shared/rate-limiter.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';

// Rate limit: 30 requests per minute per IP (external webhook triggers)
const ipLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 30 });

serve(async (req) => {
  const corsH = getCorsHeaders(req.headers.get('origin'));

  // Handle CORS
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsH });
  }

  // Rate limiting by client IP
  const clientIp = getClientIp(req);
  const rateResult = ipLimiter.check(clientIp);
  if (!rateResult.allowed) {
    return tooManyRequestsResponse(rateResult, corsH);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, serviceRoleKey);

    // Extrair webhook_id da URL
    const url = new URL(req.url);
    const pathParts = url.pathname.split('/');
    const webhook_id = pathParts[pathParts.length - 1];

    if (!webhook_id || webhook_id === 'automation-webhook') {
      return new Response(
        JSON.stringify({ error: 'webhook_id is required in URL path' }),
        {
          headers: { ...corsH, 'Content-Type': 'application/json' },
          status: 400,
        }
      );
    }

    // Validate UUID format BEFORE hitting the database
    // Rejects malformed IDs with 400 instead of bubbling up a confusing 500 later
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!UUID_RE.test(webhook_id)) {
      console.warn(`automation-webhook: malformed webhook_id=${webhook_id}`);
      return new Response(
        JSON.stringify({ error: 'webhook_id must be UUID format' }),
        { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    console.log(`📥 Webhook received: ${webhook_id}`);

    // Authenticate webhook: check secret token
    // The secret is stored per-automation in the trigger node config
    const { data: triggerNode, error: triggerError } = await supabase
      .from('automation_nodes_crmecoup')
      .select('config, automation_id')
      .eq('config->>webhook_id', webhook_id)
      .eq('node_subtype', 'webhook')
      .single();

    if (triggerError || !triggerNode) {
      console.error('automation-webhook: No webhook trigger found for', webhook_id);
      return new Response(
        JSON.stringify({ error: 'Webhook not found' }),
        { status: 404, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    const webhookSecret = triggerNode.config?.webhook_secret;
    if (webhookSecret) {
      // Check X-Webhook-Secret header or Authorization Bearer
      const providedSecret =
        req.headers.get('x-webhook-secret') ||
        (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');

      if (!providedSecret) {
        console.error('automation-webhook: Missing secret for', webhook_id);
        return new Response(
          JSON.stringify({ error: 'Authentication required. Provide X-Webhook-Secret header.' }),
          { status: 401, headers: { ...corsH, 'Content-Type': 'application/json' } }
        );
      }

      // Constant-time comparison (manual, sem depender de crypto.subtle.timingSafeEqual
      // que e extensao nao-padrao do Deno e nao esta nos type defs)
      const encoder = new TextEncoder();
      const a = encoder.encode(webhookSecret);
      const b = encoder.encode(providedSecret);
      let mismatch = a.length === b.length ? 0 : 1;
      const cmpLen = Math.max(a.length, b.length);
      for (let i = 0; i < cmpLen; i++) {
        mismatch |= (a[i] ?? 0) ^ (b[i] ?? 0);
      }
      if (mismatch !== 0) {
        console.error('automation-webhook: Invalid secret for', webhook_id);
        return new Response(
          JSON.stringify({ error: 'Invalid webhook secret' }),
          { status: 403, headers: { ...corsH, 'Content-Type': 'application/json' } }
        );
      }

      console.log(`automation-webhook: Secret verified for ${webhook_id}`);
    }

    // Extrair payload
    let payload: any = {};
    try {
      payload = await req.json();
    } catch {
      // Se não for JSON, extrair query params
      const params = Object.fromEntries(url.searchParams.entries());
      payload = params;
    }

    console.log('Payload:', JSON.stringify(payload, null, 2));

    // Fase 84-05: modo teste ("escutar webhook" na UI). Automação INATIVA não
    // executa nada, mas o payload é capturado como execução de simulação
    // (is_simulation=true — fora das métricas) pra tela do trigger registrar as
    // variáveis a partir de uma chamada REAL. Retorna 200 (não 404): pro sistema
    // externo a entrega foi recebida; automação desligada é estado intencional.
    const { data: automationRow } = await supabase
      .from('automations_crmecoup')
      .select('id, org_id, is_active')
      .eq('id', triggerNode.automation_id)
      .maybeSingle();

    if (automationRow && !automationRow.is_active) {
      const nowIso = new Date().toISOString();
      const { error: captureError } = await supabase
        .from('automation_executions_crmecoup')
        .insert({
          automation_id: automationRow.id,
          org_id: automationRow.org_id,
          status: 'completed',
          is_simulation: true,
          trigger_data: { webhook_id, payload, timestamp: nowIso, test_capture: true },
          context_data: { webhook_payload: payload },
          total_nodes: 0,
          completed_nodes: 0,
          failed_nodes: 0,
          skipped_nodes: 0,
          started_at: nowIso,
          completed_at: nowIso,
          execution_log: [
            {
              level: 'info',
              message:
                'Captura de teste (automação inativa): payload registrado para configuração de variáveis do webhook',
            },
          ],
        });
      if (captureError) {
        console.error('automation-webhook: test capture insert failed', captureError);
      } else {
        console.log(`🧪 Test capture stored for inactive automation ${automationRow.id}`);
      }
      return new Response(
        JSON.stringify({
          success: true,
          executed: false,
          captured_for_test: !captureError,
          message: 'Automation inactive — payload captured for variable setup',
          automation_id: automationRow.id,
        }),
        { headers: { ...corsH, 'Content-Type': 'application/json' }, status: 200 }
      );
    }

    // Chamar função SQL para disparar automação
    const { data, error } = await supabase.rpc('trigger_automation_webhook', {
      p_webhook_id: webhook_id,
      p_payload: payload,
    });

    if (error) {
      console.error('❌ Error triggering automation:', error);
      return new Response(
        JSON.stringify({ error: sanitizeError(error) }),
        {
          headers: { ...corsH, 'Content-Type': 'application/json' },
          status: 500,
        }
      );
    }

    if (!data || !data.success) {
      return new Response(
        JSON.stringify({
          error: data?.error || 'No active automation found for this webhook',
        }),
        {
          headers: { ...corsH, 'Content-Type': 'application/json' },
          status: 404,
        }
      );
    }

    console.log(`✅ Automation triggered: ${data.automation_id}`);

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Webhook processed successfully',
        automation_id: data.automation_id,
      }),
      {
        headers: { ...corsH, 'Content-Type': 'application/json' },
        status: 200,
      }
    );
  } catch (error) {
    console.error('❌ Webhook error:', error);
    return new Response(
      JSON.stringify({ error: sanitizeError(error) }),
      {
        headers: { ...corsH, 'Content-Type': 'application/json' },
        status: 500,
      }
    );
  }
});

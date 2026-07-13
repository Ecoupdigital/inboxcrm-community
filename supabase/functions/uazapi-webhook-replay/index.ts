// Fase 70-05: uazapi-webhook-replay
// Reprocessa eventos failed da tabela uazapi_webhook_events_crmecoup.
// Auth: super-admin JWT ou CRON_SECRET/service_role (RV-005: acesso restrito por org para JWT comun).
// REGRA DE OURO: zero mensagem real — o dedup por provider_message_id ja garante idempotencia.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { verifyJWTOrCron } from '../_shared/auth.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// HMAC-SHA256 para assinar o re-envio ao webhook (igual ao helper do webhook principal)
async function hmacSha256Hex(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  // --- Auth: super-admin JWT, cron ou service_role ---
  // RV-005: verifyJWTOrCron aceita qualquer JWT autenticado; adicionamos gate
  // pos-auth para garantir que chamadas JWT sejam de super-admins apenas.
  // Caminhos cron/service_role seguem liberados (sem user.id para checar).
  const auth = await verifyJWTOrCron(req);
  if (auth.error || !auth.supabaseAdmin) {
    return new Response(JSON.stringify({ error: auth.error }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const supabaseAdmin = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false } },
  );

  // RV-005 [OWASP A01]: se autenticado via user JWT, exigir super-admin.
  // cron e service_role (source != 'jwt') sao liberados sem verificacao adicional.
  if (auth.source === 'jwt' && auth.user?.id) {
    const { data: superAdminRow } = await supabaseAdmin
      .from('super_admins_crmecoup')
      .select('id')
      .eq('user_id', auth.user.id)
      .eq('is_active', true)
      .maybeSingle();

    if (!superAdminRow) {
      return new Response(JSON.stringify({ error: 'Forbidden: super-admin access required' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
  }

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const { id, event_id, all_failed } = body;

  // Resolver quais eventos processar
  let events: Record<string, unknown>[] = [];

  if (id) {
    const { data, error } = await supabaseAdmin
      .from('uazapi_webhook_events_crmecoup')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (!data) {
      return new Response(JSON.stringify({ error: 'Event not found' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    events = [data];
  } else if (event_id) {
    const { data, error } = await supabaseAdmin
      .from('uazapi_webhook_events_crmecoup')
      .select('*')
      .eq('event_id', event_id)
      .maybeSingle();
    if (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (!data) {
      return new Response(JSON.stringify({ error: 'Event not found for event_id: ' + event_id }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    events = [data];
  } else if (all_failed) {
    // Reprocessar ate 50 eventos failed (mais antigos primeiro)
    const { data, error } = await supabaseAdmin
      .from('uazapi_webhook_events_crmecoup')
      .select('*')
      .eq('status', 'failed')
      .order('received_at', { ascending: true })
      .limit(50);
    if (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    events = data ?? [];
  } else {
    return new Response(
      JSON.stringify({ error: 'Provide id, event_id, or all_failed=true' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }

  if (events.length === 0) {
    return new Response(
      JSON.stringify({ replayed: 0, succeeded: 0, failed: 0, message: 'No events to replay' }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const webhookSecret = Deno.env.get('UAZAPI_WEBHOOK_SECRET');
  const webhookToken = Deno.env.get('UAZAPI_WEBHOOK_TOKEN');

  if (!webhookSecret && !webhookToken) {
    return new Response(
      JSON.stringify({ error: 'Server misconfigured: nem UAZAPI_WEBHOOK_SECRET nem UAZAPI_WEBHOOK_TOKEN configurados' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }

  let succeeded = 0;
  let failedCount = 0;

  for (const ev of events) {
    const rawBody = JSON.stringify(ev.raw_payload);
    console.log('[replay] reprocessando event id=', ev.id, 'event_id=', ev.event_id);

    try {
      // Construir headers de autenticacao para re-envio ao webhook
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        // Header interno para indicar que e um replay (auditoria)
        'x-webhook-replay': 'true',
        'x-replay-event-id': String(ev.id),
      };

      if (webhookSecret) {
        // HMAC assinado (modo seguro)
        const sig = await hmacSha256Hex(webhookSecret, rawBody);
        headers['x-uazapi-signature'] = sig;
      } else if (webhookToken) {
        // Fallback: legacy Bearer token
        headers['Authorization'] = `Bearer ${webhookToken}`;
      }

      // Chamar o webhook principal via HTTP (reusar todo o pipeline + dedup)
      const webhookUrl = `${supabaseUrl}/functions/v1/uazapi-webhook`;
      const response = await fetch(webhookUrl, {
        method: 'POST',
        headers,
        body: rawBody,
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Webhook retornou ${response.status}: ${errText}`);
      }

      // Marcar como processed
      await supabaseAdmin
        .from('uazapi_webhook_events_crmecoup')
        .update({
          status: 'processed',
          processed_at: new Date().toISOString(),
          attempts: (Number(ev.attempts) || 0) + 1,
          error_text: null,
        })
        .eq('id', ev.id);

      succeeded++;
      console.log('[replay] sucesso event id=', ev.id);
    } catch (err) {
      console.error('[replay] falhou event id=', ev.id, err);
      // Incrementar attempts, manter failed
      await supabaseAdmin
        .from('uazapi_webhook_events_crmecoup')
        .update({
          attempts: (Number(ev.attempts) || 0) + 1,
          error_text: err instanceof Error ? err.message : String(err),
        })
        .eq('id', ev.id);
      failedCount++;
    }
  }

  return new Response(
    JSON.stringify({
      replayed: events.length,
      succeeded,
      failed: failedCount,
    }),
    { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
  );
});

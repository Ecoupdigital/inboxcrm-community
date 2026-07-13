import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { getCorsHeaders } from '../_shared/cors.ts';
import { getUazToken } from '../_shared/uaz-channel.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';

Deno.serve(async (req) => {
  const corsH = getCorsHeaders(req.headers.get('origin'));

  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsH });
  }

  try {
    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: req.headers.get('Authorization')! } } }
    );

    const body = await req.json().catch(() => ({}));
    const { channel_id, message_id } = body as {
      channel_id?: string;
      message_id?: string;
    };

    if (!channel_id || !message_id) {
      return new Response(
        JSON.stringify({ error: 'Campos obrigatorios: channel_id, message_id' }),
        { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    const { data: msg, error: msgErr } = await supabaseClient
      .from('messages_crmecoup')
      .select('id, direction, provider_message_id')
      .eq('id', message_id)
      .maybeSingle();

    if (msgErr || !msg) {
      return new Response(
        JSON.stringify({ error: 'Mensagem nao encontrada' }),
        { status: 404, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    if (msg.direction !== 'out') {
      return new Response(
        JSON.stringify({ error: 'So e possivel apagar para todos mensagens proprias (direction=out). Para apagar localmente, use soft delete.' }),
        { status: 403, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    if (!msg.provider_message_id) {
      // Ainda nao enviada — apenas soft delete local
      await supabaseClient
        .from('messages_crmecoup')
        .update({ deleted_at: new Date().toISOString() })
        .eq('id', message_id);
      return new Response(
        JSON.stringify({ success: true, local_only: true }),
        { headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    const { data: channel, error: chErr } = await supabaseClient
      .from('channels_crmecoup')
      .select('config_json')
      .eq('id', channel_id)
      .eq('is_active', true)
      .single();

    if (chErr || !channel) {
      return new Response(
        JSON.stringify({ error: 'Canal nao encontrado' }),
        { status: 404, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    const { base_url } = channel.config_json as { base_url?: string };
    const token = await getUazToken(channel); // Fase 82-01: tolerante token_encrypted/legado
    if (!token || !base_url) {
      return new Response(
        JSON.stringify({ error: 'Canal sem credenciais' }),
        { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    const resp = await fetch(`${base_url}/message/delete`, {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        'token': token,
      },
      body: JSON.stringify({ id: msg.provider_message_id }),
    });

    const respText = await resp.text();
    let respData: unknown;
    try { respData = JSON.parse(respText); } catch { respData = respText; }

    if (!resp.ok) {
      console.error('UazAPI delete error:', { status: resp.status, respData });
      return new Response(
        JSON.stringify({ error: 'Falha ao apagar via UazAPI', status: resp.status, response: respData }),
        { status: 502, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    // Soft delete local
    await supabaseClient
      .from('messages_crmecoup')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', message_id);

    return new Response(
      JSON.stringify({ success: true, uazapi_response: respData }),
      { headers: { ...corsH, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Error in uazapi-delete:', error);
    return new Response(
      JSON.stringify({ error: sanitizeError(error) }),
      { status: 500, headers: { ...corsH, 'Content-Type': 'application/json' } }
    );
  }
});

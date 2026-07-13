import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { getCorsHeaders } from '../_shared/cors.ts';
import { getUazToken } from '../_shared/uaz-channel.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';

const EDIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutos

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
    const { channel_id, message_id, new_text } = body as {
      channel_id?: string;
      message_id?: string;
      new_text?: string;
    };

    if (!channel_id || !message_id || !new_text || new_text.trim() === '') {
      return new Response(
        JSON.stringify({ error: 'Campos obrigatorios: channel_id, message_id, new_text (nao vazio)' }),
        { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    // Buscar mensagem + validar ownership + prazo
    const { data: msg, error: msgErr } = await supabaseClient
      .from('messages_crmecoup')
      .select('id, body, direction, provider_message_id, created_at, edit_history')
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
        JSON.stringify({ error: 'So e possivel editar mensagens proprias (direction=out)' }),
        { status: 403, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    if (!msg.provider_message_id) {
      return new Response(
        JSON.stringify({ error: 'Mensagem ainda nao sincronizada com WhatsApp (sem provider_message_id)' }),
        { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    const ageMs = Date.now() - new Date(msg.created_at).getTime();
    if (ageMs > EDIT_WINDOW_MS) {
      return new Response(
        JSON.stringify({ error: `Mensagem fora do prazo de edicao (${Math.round(ageMs / 60000)}min > 15min)` }),
        { status: 403, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    if (new_text === msg.body) {
      return new Response(
        JSON.stringify({ error: 'Texto novo igual ao atual' }),
        { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    // Buscar canal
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

    const resp = await fetch(`${base_url}/message/edit`, {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        'token': token,
      },
      body: JSON.stringify({
        id: msg.provider_message_id,
        text: new_text,
      }),
    });

    const respText = await resp.text();
    let respData: unknown;
    try { respData = JSON.parse(respText); } catch { respData = respText; }

    if (!resp.ok) {
      console.error('UazAPI edit error:', { status: resp.status, respData });
      return new Response(
        JSON.stringify({ error: 'Falha ao editar via UazAPI', status: resp.status, response: respData }),
        { status: 502, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    // Atualizar localmente
    const history: Array<{ previous_body: string; edited_at: string }> =
      Array.isArray(msg.edit_history) ? msg.edit_history : [];
    const nextHistory = [...history, { previous_body: msg.body, edited_at: new Date().toISOString() }];

    await supabaseClient
      .from('messages_crmecoup')
      .update({
        body: new_text,
        edited_at: new Date().toISOString(),
        edit_history: nextHistory,
      })
      .eq('id', message_id);

    return new Response(
      JSON.stringify({ success: true, uazapi_response: respData }),
      { headers: { ...corsH, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Error in uazapi-edit:', error);
    return new Response(
      JSON.stringify({ error: sanitizeError(error) }),
      { status: 500, headers: { ...corsH, 'Content-Type': 'application/json' } }
    );
  }
});

/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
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
    const { channel_id, message_id, emoji } = body as {
      channel_id?: string;
      message_id?: string; // UUID local
      emoji?: string; // emoji unicode, ou "" para remover
    };

    if (!channel_id || !message_id || typeof emoji !== 'string') {
      return new Response(
        JSON.stringify({ error: 'Campos obrigatorios: channel_id, message_id, emoji (string, vazia para remover)' }),
        { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    // Buscar mensagem local + contato (para pegar phone e provider_message_id)
    const { data: msg, error: msgErr } = await supabaseClient
      .from('messages_crmecoup')
      .select('id, provider_message_id, org_id, conversation_id, reactions, conversations_crmecoup(contact_id, contacts_crmecoup(phone))')
      .eq('id', message_id)
      .maybeSingle();

    if (msgErr || !msg) {
      return new Response(
        JSON.stringify({ error: 'Mensagem nao encontrada', details: msgErr?.message }),
        { status: 404, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    if (!msg.provider_message_id) {
      return new Response(
        JSON.stringify({ error: 'Mensagem sem provider_message_id (ainda nao sincronizada com WhatsApp)' }),
        { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    // Extrair telefone do contato via nested select
    // Acesso defensivo porque o tipo do join e runtime
    // deno-lint-ignore no-explicit-any
    const conv: any = (msg as any).conversations_crmecoup;
    const phone: string | undefined = conv?.contacts_crmecoup?.phone;
    if (!phone) {
      return new Response(
        JSON.stringify({ error: 'Telefone do contato nao encontrado' }),
        { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    // Buscar canal para token/base_url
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

    // Normalizar phone para E.164 (mesma logica do uazapi-send)
    const cleanPhone = phone.replace(/@.*$/, '').replace(/\D/g, '');
    let e164 = cleanPhone;
    if (!/^\d{12,15}$/.test(e164) && /^\d{10,11}$/.test(e164)) {
      e164 = `55${e164}`;
    }

    // Chamar UazAPI
    const resp = await fetch(`${base_url}/message/react`, {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        'token': token,
      },
      body: JSON.stringify({
        number: e164,
        text: emoji,
        id: msg.provider_message_id,
      }),
    });

    const respText = await resp.text();
    let respData: unknown;
    try { respData = JSON.parse(respText); } catch { respData = respText; }

    if (!resp.ok) {
      console.error('UazAPI react error:', { status: resp.status, respData });
      return new Response(
        JSON.stringify({ error: 'Falha ao reagir via UazAPI', status: resp.status, response: respData }),
        { status: 502, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    // Atualizar reactions localmente (otimista — o webhook tambem vai atualizar)
    // Identificar o sender como o usuario logado (via auth)
    const { data: { user } } = await supabaseClient.auth.getUser();
    const senderId = user?.id || 'self';
    const senderName = user?.user_metadata?.name || user?.email || 'Eu';

    const current: Array<{ emoji: string; sender_id: string; sender_name?: string; timestamp: number }> =
      Array.isArray(msg.reactions) ? msg.reactions : [];
    const filtered = current.filter((r) => r.sender_id !== senderId);
    const nextReactions = emoji.trim() !== ''
      ? [...filtered, { emoji, sender_id: senderId, sender_name: senderName, timestamp: Date.now() }]
      : filtered;

    await supabaseClient
      .from('messages_crmecoup')
      .update({ reactions: nextReactions })
      .eq('id', message_id);

    return new Response(
      JSON.stringify({ success: true, reactions: nextReactions, uazapi_response: respData }),
      { headers: { ...corsH, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Error in uazapi-react:', error);
    return new Response(
      JSON.stringify({ error: sanitizeError(error) }),
      { status: 500, headers: { ...corsH, 'Content-Type': 'application/json' } }
    );
  }
});

/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { verifyJWTOrCron, checkOrgAccess } from '../_shared/auth.ts';
import { decryptApiKey } from '../_shared/crypto.ts';
import { checkRateLimitPg, rateLimitExceededResponse } from '../_shared/rate-limit-pg.ts';

interface SendBody {
  channel_id: string;
  conversation_id?: string;
  /** Id da mensagem local ja inserida pelo frontend. Se presente, edge faz UPDATE
   *  em vez de INSERT — evita duplicata visual. */
  message_id?: string;
  to: string; // E.164 sem +
  type: 'text' | 'image' | 'video' | 'audio' | 'document' | 'sticker' | 'template' | 'interactive' | 'location' | 'reaction';
  body?: string; // text only
  media_url?: string; // link publico (image/video/audio/document/sticker)
  media_id?: string; // alternativo (uploaded antes)
  caption?: string;
  filename?: string;
  template?: {
    name: string;
    language: string;
    components?: Array<Record<string, unknown>>;
  };
  interactive?: Record<string, unknown>;
  location?: { latitude: number; longitude: number; name?: string; address?: string };
  reaction?: { message_id: string; emoji: string };
  context?: { message_id: string };
  reply_to_id?: string;
}

const RETRY_DELAYS_MS = [1000, 2000, 4000];

function isE164(phone: string): boolean {
  return /^\d{10,15}$/.test(phone.replace(/\D/g, ''));
}

async function postWithRetry(
  url: string,
  headers: Record<string, string>,
  body: unknown
): Promise<Response> {
  let lastResp: Response | null = null;
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    if (resp.ok) return resp;
    if (![429, 500, 502, 503].includes(resp.status) || attempt === RETRY_DELAYS_MS.length) {
      return resp;
    }
    const delay = RETRY_DELAYS_MS[attempt];
    console.warn(`[wacl-send] retry ${attempt + 1} after ${delay}ms (status=${resp.status})`);
    await new Promise(r => setTimeout(r, delay));
    lastResp = resp;
  }
  return lastResp!;
}

serve(async (req) => {
  const corsH = getCorsHeaders(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsH });
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405, req.headers.get('origin'));

  try {
    // Auth
    const auth = await verifyJWTOrCron(req);
    if (auth.error || !auth.supabaseAdmin) return errorResponse(auth.error, 401, req.headers.get('origin'));
    const admin = auth.supabaseAdmin;
    // deno check: auth.supabaseAdmin e tipado como possivelmente null;
    // apos o guard de auth.error acima esta sempre setado. Guard defensivo.
    if (!admin) return new Response(JSON.stringify({ error: "auth: missing admin client" }), { status: 500, headers: { "Content-Type": "application/json" } });

    // Parse body
    let payload: SendBody;
    try {
      payload = await req.json() as SendBody;
    } catch {
      return errorResponse('Invalid JSON body', 400, req.headers.get('origin'));
    }

    // Validacoes basicas
    if (!payload.channel_id) return errorResponse('channel_id required', 400, req.headers.get('origin'));
    if (!payload.to) return errorResponse('to required', 400, req.headers.get('origin'));
    if (!payload.type) return errorResponse('type required', 400, req.headers.get('origin'));
    if (!isE164(payload.to)) return errorResponse('to must be E.164 format (digits only)', 400, req.headers.get('origin'));

    const to = payload.to.replace(/\D/g, '');

    // Lookup canal whatsapp_cloud ativo
    const { data: channel, error: chErr } = await admin
      .from('channels_crmecoup')
      .select('*')
      .eq('id', payload.channel_id)
      .eq('type', 'whatsapp_cloud')
      .eq('is_active', true)
      .maybeSingle();

    if (chErr || !channel) {
      return errorResponse(`Channel not found or inactive: ${payload.channel_id}`, 404, req.headers.get('origin'));
    }

    // Org access check (apenas para JWT user)
    if (auth.source === 'jwt' && auth.user) {
      const orgCheck = await checkOrgAccess(admin, auth.user.id, channel.org_id);
      if (orgCheck.error) return errorResponse(orgCheck.error, 403, req.headers.get('origin'));
    }

    // Rate limit: 80 msg/sec por canal
    const rl = await checkRateLimitPg(
      admin,
      channel.org_id,
      `whatsapp-cloud-send:${channel.id}`,
      { limit: 80, windowSeconds: 1, failOpen: true }
    );
    if (!rl.allowed) return rateLimitExceededResponse(rl, corsH);

    // Decrypt token Meta
    const cfg = channel.config_json as Record<string, string> || {};
    const tokenEnc = cfg?.access_token_encrypted;
    if (!tokenEnc) {
      return errorResponse('Channel missing access_token_encrypted in config_json', 500, req.headers.get('origin'));
    }
    const accessToken = await decryptApiKey(tokenEnc);

    const phoneNumberId = cfg.phone_number_id;
    if (!phoneNumberId) {
      return errorResponse('Channel missing phone_number_id in config_json', 500, req.headers.get('origin'));
    }

    // Resolver context.message_id via reply_to_id local
    let context: { message_id: string } | undefined = payload.context;
    if (!context && payload.reply_to_id) {
      const { data: replyMsg } = await admin
        .from('messages_crmecoup')
        .select('provider_message_id')
        .eq('id', payload.reply_to_id)
        .maybeSingle();
      if (replyMsg?.provider_message_id) {
        context = { message_id: replyMsg.provider_message_id };
      }
    }

    // Resolver conversation e contact
    let conversationId = payload.conversation_id;
    let contactId: string | null = null;

    if (!conversationId) {
      // findOrCreate contact por phone
      const { data: existingContact } = await admin
        .from('contacts_crmecoup')
        .select('id')
        .eq('org_id', channel.org_id)
        .eq('phone', to)
        .maybeSingle();

      let contact = existingContact;
      if (!contact) {
        const { data: created } = await admin
          .from('contacts_crmecoup')
          .insert({ org_id: channel.org_id, phone: to, name: `+${to}` })
          .select('id')
          .single();
        contact = created;
      }
      contactId = contact!.id;

      // findOrCreate conversation aberta
      const { data: existingConv } = await admin
        .from('conversations_crmecoup')
        .select('id, last_inbound_message_at')
        .eq('org_id', channel.org_id)
        .eq('channel_id', channel.id)
        .eq('contact_id', contactId)
        .neq('status', 'resolved')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (existingConv) {
        conversationId = existingConv.id;
      } else {
        const { data: newConv } = await admin
          .from('conversations_crmecoup')
          .insert({
            org_id: channel.org_id,
            channel_id: channel.id,
            contact_id: contactId,
            platform: 'whatsapp',
            status: 'open',
            last_message_at: new Date().toISOString(),
          })
          .select('id')
          .single();
        conversationId = newConv!.id;
      }
    } else {
      // Obter contact_id da conversa existente
      const { data: convo } = await admin
        .from('conversations_crmecoup')
        .select('contact_id')
        .eq('id', conversationId)
        .single();
      contactId = convo?.contact_id || null;
    }

    // Validar janela 24h Meta para tipos nao-template
    // Template e reaction nao estao restritos pela janela 24h
    if (payload.type !== 'template' && payload.type !== 'reaction') {
      const { data: convo } = await admin
        .from('conversations_crmecoup')
        .select('last_inbound_message_at')
        .eq('id', conversationId!)
        .single();

      const lastInbound = convo?.last_inbound_message_at
        ? new Date(convo.last_inbound_message_at).getTime()
        : 0;
      const ageHours = (Date.now() - lastInbound) / 3_600_000;

      if (lastInbound === 0 || ageHours > 24) {
        return errorResponse('OUT_OF_WINDOW_USE_TEMPLATE', 400, req.headers.get('origin'));
      }
    }

    // Persistir mensagem com status='queued' ANTES de chamar a Graph API.
    // Se frontend ja inseriu mensagem local (passou message_id), UPDATE em vez
    // de INSERT pra evitar duplicacao na UI.
    const messageBody = payload.type === 'reaction'
      ? `[reaction:${payload.reaction?.emoji || ''}]`
      : (payload.body
          || payload.caption
          || (payload.type === 'template' ? `[template:${payload.template?.name}]` : `[${payload.type}]`));
    const mediaTypeForMsg = ['image', 'video', 'audio', 'document', 'sticker'].includes(payload.type)
      ? payload.type
      : null;
    const metadataJson = {
      wacl_type: payload.type,
      reply_to_id: payload.reply_to_id || null,
    };

    let msgRow: { id: string } | null = null;
    let msgErr: { message?: string } | null = null;

    if (payload.message_id) {
      // Frontend ja criou — apenas atualiza metadata e status
      const { data, error } = await admin
        .from('messages_crmecoup')
        .update({
          status: 'queued',
          metadata_json: metadataJson,
        })
        .eq('id', payload.message_id)
        .eq('conversation_id', conversationId)
        .select('id')
        .single();
      msgRow = data;
      msgErr = error;
    } else {
      const { data, error } = await admin
        .from('messages_crmecoup')
        .insert({
          org_id: channel.org_id,
          conversation_id: conversationId,
          contact_id: contactId,
          direction: 'out',
          body: messageBody,
          media_url: payload.media_url || null,
          media_type: mediaTypeForMsg,
          status: 'queued',
          metadata_json: metadataJson,
        })
        .select('id')
        .single();
      msgRow = data;
      msgErr = error;
    }

    if (msgErr || !msgRow) {
      return errorResponse(
        `Failed to persist message: ${msgErr?.message || 'unknown'}`,
        500,
        req.headers.get('origin')
      );
    }

    const localMessageId = msgRow.id;

    // Construir payload Graph API
    const metaPayload: Record<string, unknown> = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: payload.type,
    };

    if (context) metaPayload.context = context;

    switch (payload.type) {
      case 'text': {
        if (!payload.body) {
          await admin.from('messages_crmecoup').update({ status: 'failed', error_json: { message: 'body required for text' } }).eq('id', localMessageId);
          return errorResponse('text type requires body', 400, req.headers.get('origin'));
        }
        metaPayload.text = { preview_url: false, body: payload.body };
        break;
      }
      case 'image':
      case 'video':
      case 'audio':
      case 'sticker': {
        const obj: Record<string, unknown> = {};
        if (payload.media_id) obj.id = payload.media_id;
        else if (payload.media_url) obj.link = payload.media_url;
        else {
          await admin.from('messages_crmecoup').update({ status: 'failed', error_json: { message: 'media_id or media_url required' } }).eq('id', localMessageId);
          return errorResponse(`${payload.type} requires media_id or media_url`, 400, req.headers.get('origin'));
        }
        if (payload.caption && payload.type !== 'audio' && payload.type !== 'sticker') {
          obj.caption = payload.caption;
        }
        metaPayload[payload.type] = obj;
        break;
      }
      case 'document': {
        const obj: Record<string, unknown> = {};
        if (payload.media_id) obj.id = payload.media_id;
        else if (payload.media_url) obj.link = payload.media_url;
        else {
          await admin.from('messages_crmecoup').update({ status: 'failed', error_json: { message: 'media_id or media_url required' } }).eq('id', localMessageId);
          return errorResponse('document requires media_id or media_url', 400, req.headers.get('origin'));
        }
        if (payload.caption) obj.caption = payload.caption;
        if (payload.filename) obj.filename = payload.filename;
        metaPayload.document = obj;
        break;
      }
      case 'template': {
        if (!payload.template?.name || !payload.template?.language) {
          await admin.from('messages_crmecoup').update({ status: 'failed', error_json: { message: 'template.name and template.language required' } }).eq('id', localMessageId);
          return errorResponse('template requires name and language', 400, req.headers.get('origin'));
        }
        metaPayload.template = {
          name: payload.template.name,
          language: { code: payload.template.language },
          components: payload.template.components || [],
        };
        break;
      }
      case 'interactive': {
        if (!payload.interactive) {
          await admin.from('messages_crmecoup').update({ status: 'failed', error_json: { message: 'interactive object required' } }).eq('id', localMessageId);
          return errorResponse('interactive requires interactive object', 400, req.headers.get('origin'));
        }
        metaPayload.interactive = payload.interactive;
        break;
      }
      case 'location': {
        if (!payload.location?.latitude || !payload.location?.longitude) {
          await admin.from('messages_crmecoup').update({ status: 'failed', error_json: { message: 'latitude and longitude required' } }).eq('id', localMessageId);
          return errorResponse('location requires latitude and longitude', 400, req.headers.get('origin'));
        }
        metaPayload.location = payload.location;
        break;
      }
      case 'reaction': {
        if (!payload.reaction?.message_id) {
          await admin.from('messages_crmecoup').update({
            status: 'failed',
            error_json: { message: 'reaction.message_id required' }
          }).eq('id', localMessageId);
          return errorResponse('reaction requires message_id (wamid)', 400, req.headers.get('origin'));
        }
        // emoji pode ser string vazia '' (remove a reacao). Meta aceita.
        if (typeof payload.reaction.emoji !== 'string') {
          await admin.from('messages_crmecoup').update({
            status: 'failed',
            error_json: { message: 'reaction.emoji must be string (use "" to remove)' }
          }).eq('id', localMessageId);
          return errorResponse('reaction.emoji required (string, "" to remove)', 400, req.headers.get('origin'));
        }
        metaPayload.reaction = {
          message_id: payload.reaction.message_id,
          emoji: payload.reaction.emoji,
        };
        break;
      }
      default: {
        await admin.from('messages_crmecoup').update({ status: 'failed', error_json: { message: `Unsupported type: ${(payload as SendBody).type}` } }).eq('id', localMessageId);
        return errorResponse(`Unsupported message type: ${(payload as SendBody).type}`, 400, req.headers.get('origin'));
      }
    }

    // Enviar para Graph API com retry
    const apiVersion = cfg.api_version || 'v25.0';
    const graphUrl = `https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`;
    const resp = await postWithRetry(
      graphUrl,
      { Authorization: `Bearer ${accessToken}` },
      metaPayload
    );

    const respText = await resp.text();
    let respJson: Record<string, unknown> | null = null;
    try { respJson = JSON.parse(respText); } catch { /* manter null */ }

    if (!resp.ok) {
      const errorPayload = (respJson as any)?.error || { code: resp.status, message: respText };
      await admin
        .from('messages_crmecoup')
        .update({ status: 'failed', error_json: errorPayload })
        .eq('id', localMessageId);
      console.error('[wacl-send] Meta Graph API error:', errorPayload);
      return errorResponse(
        `Meta API error: ${errorPayload.message || respText}`,
        resp.status >= 500 ? 502 : 400,
        req.headers.get('origin')
      );
    }

    // Sucesso: atualizar mensagem com wamid
    const wamid = (respJson as any)?.messages?.[0]?.id || null;
    await admin
      .from('messages_crmecoup')
      .update({ status: 'sent', provider_message_id: wamid })
      .eq('id', localMessageId);

    // Atualizar last_message_at da conversa
    await admin
      .from('conversations_crmecoup')
      .update({ last_message_at: new Date().toISOString() })
      .eq('id', conversationId!);

    console.log(`[wacl-send] sent ok: message_id=${localMessageId} wamid=${wamid}`);

    return jsonResponse(
      {
        success: true,
        message_id: localMessageId,
        wamid,
        status: 'sent',
      },
      200,
      req.headers.get('origin')
    );
  } catch (err) {
    console.error('[wacl-send] fatal:', err);
    return errorResponse(sanitizeError(err), 500, req.headers.get('origin'));
  }
});

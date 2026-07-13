/**
 * gupshup-template-send — Envio de message templates approved via Gupshup BSP.
 *
 * Path obrigatorio fora da janela 24h Meta. Diferenca vs gupshup-send:
 *  - Endpoint: POST https://api.gupshup.io/wa/api/v1/template/msg
 *  - Body form-urlencoded com:
 *      source=<phone>
 *      destination=<to>
 *      src.name=<app_name>
 *      template={"id":"<gupshup_template_id>","params":["v1","v2"]}
 *      message=<JSON media header opcional>
 *      postbackTexts=<JSON array opcional>
 *  - Valida que template existe em gupshup_templates_crmecoup com status='APPROVED'
 *  - Persiste mensagem em messages_crmecoup com metadata_json.template_used=<name>
 *    (coluna template_used dedicada nao existe — fallback metadata_json)
 *
 * Auth aceita: user JWT, service role JWT (interno), CRON_SECRET.
 * Rate-limit: 60 req/min/org (Postgres-backed).
 * Retry exponencial: 1s/2s/4s em 429/500/502/503.
 *
 * Fase 51-05 — GS-51-05
 */

import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { verifyJWTOrCron, checkOrgAccess } from '../_shared/auth.ts';
import { decryptApiKey } from '../_shared/crypto.ts';
import { checkRateLimitPg, rateLimitExceededResponse } from '../_shared/rate-limit-pg.ts';

// =====================================================
// TYPES
// =====================================================

interface MediaHeader {
  type: 'image' | 'video' | 'document' | 'location';
  url?: string;
  filename?: string;
  latitude?: number;
  longitude?: number;
  name?: string;
  address?: string;
}

interface PostbackText {
  index: number;
  text: string;
}

interface TemplateSendBody {
  channel_id: string;
  conversation_id?: string;
  /** Id da mensagem local ja inserida pelo frontend (UPDATE em vez de INSERT). */
  message_id?: string;
  to: string; // E.164 sem +
  template_id: string; // UUID local em gupshup_templates_crmecoup
  params?: string[];
  media?: MediaHeader;
  postback_texts?: PostbackText[];
}

interface GupshupResponse {
  status?: string;
  messageId?: string;
  message?: string;
}

const RETRY_DELAYS_MS = [1000, 2000, 4000];
const ENDPOINT = 'https://api.gupshup.io/wa/api/v1/template/msg';

function isE164(phone: string): boolean {
  return /^\d{10,15}$/.test(phone.replace(/\D/g, ''));
}

async function postFormWithRetry(
  apiKey: string,
  body: string,
  idempotencyKey?: string
): Promise<Response> {
  let lastResp: Response | null = null;
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    const headers: Record<string, string> = {
      apikey: apiKey,
      'Content-Type': 'application/x-www-form-urlencoded',
    };
    // 52-05 P1-5: idempotency header (Gupshup nao requer mas e inocuo + util pra debug)
    if (idempotencyKey) {
      headers['X-Idempotency-Key'] = idempotencyKey;
    }
    const resp = await fetch(ENDPOINT, {
      method: 'POST',
      headers,
      body,
    });
    if (resp.ok) return resp;
    if (![429, 500, 502, 503].includes(resp.status) || attempt === RETRY_DELAYS_MS.length) {
      return resp;
    }
    const delay = RETRY_DELAYS_MS[attempt];
    console.warn(`[gupshup-template-send] retry ${attempt + 1} after ${delay}ms (status=${resp.status})`);
    await new Promise((r) => setTimeout(r, delay));
    lastResp = resp;
  }
  return lastResp!;
}

function buildMediaMessage(media: MediaHeader): Record<string, unknown> | null {
  switch (media.type) {
    case 'image':
      if (!media.url) return null;
      return { type: 'image', originalUrl: media.url, previewUrl: media.url };
    case 'video':
      if (!media.url) return null;
      return { type: 'video', url: media.url };
    case 'document':
      if (!media.url) return null;
      return { type: 'file', url: media.url, filename: media.filename || 'document' };
    case 'location':
      if (typeof media.latitude !== 'number' || typeof media.longitude !== 'number') return null;
      return {
        type: 'location',
        latitude: media.latitude,
        longitude: media.longitude,
        name: media.name || '',
        address: media.address || '',
      };
    default:
      return null;
  }
}

serve(async (req) => {
  const origin = req.headers.get('origin');
  const corsH = getCorsHeaders(origin);
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsH });
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405, origin);

  try {
    // -------- Auth --------
    const auth = await verifyJWTOrCron(req);
    if (auth.error || !auth.supabaseAdmin) return errorResponse(auth.error, 401, origin);
    const admin = auth.supabaseAdmin;
    // deno check: auth.supabaseAdmin e tipado como possivelmente null;
    // apos o guard de auth.error acima esta sempre setado. Guard defensivo.
    if (!admin) return new Response(JSON.stringify({ error: "auth: missing admin client" }), { status: 500, headers: { "Content-Type": "application/json" } });

    // -------- Parse body --------
    let payload: TemplateSendBody;
    try {
      payload = (await req.json()) as TemplateSendBody;
    } catch {
      return errorResponse('Invalid JSON body', 400, origin);
    }

    // -------- Validacoes basicas --------
    if (!payload.channel_id) return errorResponse('channel_id required', 400, origin);
    if (!payload.to) return errorResponse('to required', 400, origin);
    if (!payload.template_id) return errorResponse('template_id required', 400, origin);
    if (!isE164(payload.to)) return errorResponse('to must be E.164 (digits only, 10-15)', 400, origin);

    const to = payload.to.replace(/\D/g, '');

    // -------- Lookup canal whatsapp_gupshup ativo --------
    const { data: channel, error: chErr } = await admin
      .from('channels_crmecoup')
      .select('id, org_id, config_json')
      .eq('id', payload.channel_id)
      .eq('type', 'whatsapp_gupshup')
      .eq('is_active', true)
      .maybeSingle();

    if (chErr || !channel) {
      return errorResponse(`Channel not found or inactive: ${payload.channel_id}`, 404, origin);
    }

    // -------- Org access (apenas para JWT user) --------
    if (auth.source === 'jwt' && auth.user) {
      const orgCheck = await checkOrgAccess(admin, auth.user.id, channel.org_id);
      if (orgCheck.error) return errorResponse(orgCheck.error, 403, origin);
    }

    // -------- Lookup template + valida APPROVED --------
    const { data: tmpl, error: tmplErr } = await admin
      .from('gupshup_templates_crmecoup')
      .select('id, gupshup_template_id, name, language, status, org_id, components_json')
      .eq('id', payload.template_id)
      .eq('channel_id', channel.id)
      .maybeSingle();

    if (tmplErr) {
      console.error('[gupshup-template-send] template lookup error:', tmplErr);
      return errorResponse('Template lookup failed', 500, origin);
    }
    if (!tmpl) {
      return errorResponse(`Template not found: ${payload.template_id}`, 404, origin);
    }
    if (tmpl.status !== 'APPROVED') {
      return jsonResponse(
        {
          error: 'Template not approved',
          code: 'TEMPLATE_NOT_APPROVED',
          template_status: tmpl.status,
        },
        400,
        origin
      );
    }

    // -------- Rate limit: 60 req/min/org --------
    const rl = await checkRateLimitPg(
      admin,
      channel.org_id,
      'gupshup-template-send',
      { limit: 60, windowSeconds: 60, failOpen: true }
    );
    if (!rl.allowed) return rateLimitExceededResponse(rl, corsH);

    // -------- Valida config_json + decrypt API key --------
    const cfg = (channel.config_json || {}) as Record<string, string>;
    const apiKeyEncrypted = cfg.api_key_encrypted;
    const appName = cfg.app_name;
    const source = cfg.phone_number;

    if (!apiKeyEncrypted) return errorResponse('Channel config missing api_key_encrypted', 400, origin);
    if (!appName) return errorResponse('Channel config missing app_name', 400, origin);
    if (!source) return errorResponse('Channel config missing phone_number (source)', 400, origin);

    let apiKey: string;
    try {
      apiKey = await decryptApiKey(apiKeyEncrypted);
    } catch (e) {
      console.error('[gupshup-template-send] decrypt failed:', e);
      return errorResponse('Failed to decrypt channel api_key', 500, origin);
    }

    // -------- Resolver conversation + contact (se conversation_id ausente) --------
    let conversationId = payload.conversation_id;
    let contactId: string | null = null;

    if (!conversationId) {
      const { data: existingContact } = await admin
        .from('contacts_crmecoup')
        .select('id')
        .eq('org_id', channel.org_id)
        .eq('phone', to)
        .maybeSingle();

      let contact = existingContact;
      if (!contact) {
        const { data: created, error: createErr } = await admin
          .from('contacts_crmecoup')
          .insert({ org_id: channel.org_id, phone: to, name: `+${to}` })
          .select('id')
          .single();
        if (createErr || !created) {
          return errorResponse(`Failed to create contact: ${createErr?.message || 'unknown'}`, 500, origin);
        }
        contact = created;
      }
      contactId = contact!.id;

      const { data: existingConv } = await admin
        .from('conversations_crmecoup')
        .select('id')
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
        const { data: newConv, error: convErr } = await admin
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
        if (convErr || !newConv) {
          return errorResponse(`Failed to create conversation: ${convErr?.message || 'unknown'}`, 500, origin);
        }
        conversationId = newConv.id;
      }
    } else {
      const { data: convo } = await admin
        .from('conversations_crmecoup')
        .select('contact_id')
        .eq('id', conversationId)
        .single();
      contactId = convo?.contact_id || null;
    }

    // -------- Build form body --------
    const params = new URLSearchParams();
    params.set('source', source);
    params.set('destination', to);
    params.set('src.name', appName);
    params.set(
      'template',
      JSON.stringify({
        id: tmpl.gupshup_template_id,
        params: payload.params || [],
      })
    );

    if (payload.media) {
      const mediaMsg = buildMediaMessage(payload.media);
      if (mediaMsg) {
        params.set('message', JSON.stringify(mediaMsg));
      } else {
        return errorResponse('Invalid media header (missing url/coords)', 400, origin);
      }
    }

    if (payload.postback_texts && payload.postback_texts.length > 0) {
      params.set('postbackTexts', JSON.stringify(payload.postback_texts));
    }

    // -------- Persistir mensagem com status='queued' ANTES de chamar API --------
    // 52-05 P1-5: idempotency_key gerado ANTES do POST upstream pra rastrear race scenario
    // (DLR pode chegar antes da response do POST → match via metadata.idempotency_key)
    const idempotencyKey = crypto.randomUUID();
    // Corpo REAL renderizado (texto do template com {{N}} preenchidos pelos params).
    // Antes gravava só "[Template: nome]" e o atendente não via a mensagem no Inbox.
    let messageBody = `[Template: ${tmpl.name}]`;
    const rawBody = (tmpl.components_json as Record<string, unknown> | null)?.['data'];
    if (typeof rawBody === 'string' && rawBody.length > 0) {
      messageBody = rawBody.replace(
        /\{\{(\d+)\}\}/g,
        (_m, n) => payload.params?.[Number(n) - 1] ?? `{{${n}}}`
      );
    }
    const metadataJson = {
      provider: 'gupshup',
      // Fase 88: envio via automação/serviço (não-JWT) marca automation_sent — sem a
      // marca, o trigger de handover trata como mensagem de HUMANO e pausa a IA da
      // conversa (o Kaio para de responder o lead). Atendente via Inbox (JWT) segue
      // sem a marca: aí o handover pra humano é o comportamento certo.
      ...(auth.source !== 'jwt' ? { automation_sent: true } : {}),
      idempotency_key: idempotencyKey,
      template_used: tmpl.name,
      template_id: tmpl.id,
      template_language: tmpl.language,
      template_params: payload.params || [],
      postback_texts: payload.postback_texts || null,
      has_media_header: Boolean(payload.media),
    };

    let msgRow: { id: string } | null = null;
    let msgErr: unknown = null;

    if (payload.message_id) {
      const { data, error } = await admin
        .from('messages_crmecoup')
        .update({ status: 'queued', metadata_json: metadataJson })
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
        `Failed to persist message: ${(msgErr as { message?: string } | null)?.message || 'unknown'}`,
        500,
        origin
      );
    }

    const localMessageId = msgRow.id;

    // -------- POST Gupshup template endpoint --------
    const resp = await postFormWithRetry(apiKey, params.toString(), idempotencyKey);
    const respText = await resp.text();
    let respJson: GupshupResponse = {};
    try {
      respJson = JSON.parse(respText) as GupshupResponse;
    } catch {
      // Gupshup nem sempre retorna JSON valido em erro
    }

    if (!resp.ok) {
      const errorPayload = {
        provider: 'gupshup',
        status: resp.status,
        message: respJson.message || respText,
      };
      await admin
        .from('messages_crmecoup')
        .update({ status: 'failed', error_json: errorPayload })
        .eq('id', localMessageId);
      console.error('[gupshup-template-send] upstream error:', errorPayload);
      return jsonResponse(
        {
          error: respJson.message || respText,
          code: 'GUPSHUP_ERROR',
          provider_status: resp.status,
        },
        resp.status >= 500 ? 502 : 400,
        origin
      );
    }

    // -------- Sucesso: atualizar provider_message_id + status='sent' --------
    const providerMessageId = respJson.messageId || null;
    await admin
      .from('messages_crmecoup')
      .update({
        status: 'sent',
        provider_message_id: providerMessageId,
      })
      .eq('id', localMessageId);

    // Atualizar last_message_at da conversa
    await admin
      .from('conversations_crmecoup')
      .update({ last_message_at: new Date().toISOString() })
      .eq('id', conversationId!);

    console.log(
      `[gupshup-template-send] sent ok: message_id=${localMessageId} provider_id=${providerMessageId} template=${tmpl.name}`
    );

    return jsonResponse(
      {
        success: true,
        message_id: localMessageId,
        provider_message_id: providerMessageId,
        status: respJson.status || 'submitted',
        template_used: tmpl.name,
      },
      200,
      origin
    );
  } catch (err) {
    console.error('[gupshup-template-send] fatal:', err);
    return errorResponse(sanitizeError(err), 500, req.headers.get('origin'));
  }
});

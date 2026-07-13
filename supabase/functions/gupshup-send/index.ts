/**
 * gupshup-send — Envio de mensagens session via Gupshup API v1.
 *
 * Mirror estrutural de whatsapp-cloud-send mas:
 *  - Endpoint: POST https://api.gupshup.io/wa/api/v1/msg
 *  - Auth: header apikey (NAO Bearer)
 *  - Content-Type: application/x-www-form-urlencoded (NAO JSON)
 *  - Body: channel=whatsapp&source=<phone>&destination=<to>&src.name=<app>&message=<JSON>
 *  - Response: { status: 'submitted', messageId: '<uuid>' }
 *
 * Auth aceita: user JWT, service role JWT (interno), CRON_SECRET.
 * Rate-limit: 60 req/min/org (Postgres-backed).
 * Retry exponencial: 1s/2s/4s em 429/500/502/503.
 *
 * Fase 51-02 — GS-51-02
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

type GupshupMessageType =
  | 'text'
  | 'image'
  | 'video'
  | 'audio'
  | 'document'
  | 'sticker'
  | 'location'
  | 'quick_reply'
  | 'list';

interface QuickReplyOption {
  type: 'text';
  title: string;
}

interface QuickReplyContent {
  type: 'text';
  text: string;
  header?: string;
  caption?: string;
}

interface ListItemOption {
  type: string;
  title: string;
  description?: string;
  postbackText?: string;
}

interface ListItem {
  title: string;
  subtitle?: string;
  options: ListItemOption[];
}

interface GlobalButton {
  type: string;
  title: string;
}

interface SendBody {
  channel_id: string;
  conversation_id?: string;
  /** Id da mensagem local ja inserida pelo frontend. Se presente, edge UPDATE. */
  message_id?: string;
  to: string; // E.164 sem +
  type: GupshupMessageType;
  body?: string;
  media_url?: string;
  preview_url?: string;
  caption?: string;
  filename?: string;
  /** OPT-8: marca audio como voice note (PTT). Default false = file audio. */
  is_voice?: boolean;
  /** OPT-2: pula HEAD pre-check da URL (use so se URL e Storage Supabase signed). */
  skip_media_precheck?: boolean;
  location?: {
    latitude: number;
    longitude: number;
    name?: string;
    address?: string;
  };
  quick_reply?: {
    content: QuickReplyContent;
    options: QuickReplyOption[];
  };
  list?: {
    title: string;
    body: string;
    msgid: string;
    globalButtons: GlobalButton[];
    items: ListItem[];
  };
  context?: { message_id: string };
}

// =====================================================
// CONSTANTS
// =====================================================

const RETRY_DELAYS_MS = [1000, 2000, 4000];
const GUPSHUP_ENDPOINT = 'https://api.gupshup.io/wa/api/v1/msg';
const VALID_TYPES: GupshupMessageType[] = [
  'text', 'image', 'video', 'audio', 'document',
  'sticker', 'location', 'quick_reply', 'list',
];

// =====================================================
// HELPERS
// =====================================================

function isE164(phone: string): boolean {
  return /^\d{10,15}$/.test(phone.replace(/\D/g, ''));
}

// ============================================================
// MEDIA OPTIMIZATIONS (Fase 53-hotpatch)
// ============================================================

// Meta WhatsApp limits oficiais (bytes)
// Ref: https://developers.facebook.com/docs/whatsapp/cloud-api/reference/media
const META_MEDIA_LIMITS: Record<string, number> = {
  image: 5 * 1024 * 1024,         // 5 MB
  video: 16 * 1024 * 1024,        // 16 MB
  audio: 16 * 1024 * 1024,        // 16 MB
  document: 100 * 1024 * 1024,    // 100 MB
  sticker: 500 * 1024,            // 500 KB (animated 100 KB ideal)
};

// MIME types aceitos por Meta por tipo
const META_MEDIA_MIMES: Record<string, string[]> = {
  image: ['image/jpeg', 'image/png'],
  video: ['video/mp4', 'video/3gpp'],
  audio: ['audio/aac', 'audio/mp4', 'audio/mpeg', 'audio/amr', 'audio/ogg', 'audio/opus'],
  document: [
    'text/plain', 'application/pdf', 'application/vnd.ms-powerpoint',
    'application/msword', 'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ],
  sticker: ['image/webp'],
};

const CAPTION_MAX_LEN = 1024; // Meta limit por caption
const FILENAME_MAX_LEN = 240; // Meta limit filename

/**
 * Extrai filename limpo de URL — fallback inteligente quando user nao passou filename.
 * Ex: https://cdn.com/path/to/file.pdf?x=1 → "file.pdf"
 */
function deriveFilenameFromUrl(url: string, fallback = 'document'): string {
  try {
    const u = new URL(url);
    const last = u.pathname.split('/').pop() || '';
    const decoded = decodeURIComponent(last);
    const clean = decoded.replace(/[^\w.-]/g, '_').slice(0, FILENAME_MAX_LEN);
    return clean || fallback;
  } catch {
    return fallback;
  }
}

/**
 * Trunca caption respeitando limite Meta (preserva word boundary se possivel).
 */
function clampCaption(caption: string | undefined): string {
  if (!caption) return '';
  if (caption.length <= CAPTION_MAX_LEN) return caption;
  const truncated = caption.slice(0, CAPTION_MAX_LEN - 1);
  // tenta cortar no ultimo espaco pra nao quebrar palavra
  const lastSpace = truncated.lastIndexOf(' ');
  return lastSpace > CAPTION_MAX_LEN * 0.7
    ? truncated.slice(0, lastSpace) + '…'
    : truncated + '…';
}

/**
 * Pre-check da URL via HEAD: valida HTTP 200, Content-Type aceito, size <= limite Meta.
 * Retorna { ok: true, contentType, contentLength } ou { ok: false, reason }.
 *
 * Otimizacao: rejeitar ANTES de gastar request Gupshup quando media obviamente quebrada.
 */
async function precheckMediaUrl(
  url: string,
  mediaType: string,
): Promise<
  | { ok: true; contentType: string | null; contentLength: number | null }
  | { ok: false; reason: string; status?: number }
> {
  let resp: Response;
  try {
    resp = await fetch(url, {
      method: 'HEAD',
      redirect: 'follow',
      signal: AbortSignal.timeout(8000), // 8s timeout
    });
  } catch (err) {
    return { ok: false, reason: `HEAD failed: ${(err as Error).message}` };
  }

  if (!resp.ok) {
    return { ok: false, reason: `HEAD non-2xx: ${resp.status}`, status: resp.status };
  }

  const contentType = (resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const contentLength = parseInt(resp.headers.get('content-length') || '0', 10) || null;

  // Validate MIME bate com tipo declarado (best effort — alguns CDNs nao retornam ctype).
  // Fallback: se servidor retorna application/octet-stream (comum em S3/GCS sem config),
  // checa extensao da URL pra inferir tipo. Gupshup faz validacao real upstream.
  const allowedMimes = META_MEDIA_MIMES[mediaType];
  const isGenericBinary = contentType === 'application/octet-stream' || contentType === '';
  if (contentType && !isGenericBinary && allowedMimes && !allowedMimes.includes(contentType)) {
    return {
      ok: false,
      reason: `MIME type "${contentType}" nao aceito por Meta para ${mediaType}. Aceitos: ${allowedMimes.join(', ')}`,
    };
  }
  if (isGenericBinary) {
    // Fallback: extensao URL
    const extMap: Record<string, string[]> = {
      image: ['.jpg', '.jpeg', '.png'],
      video: ['.mp4', '.3gp', '.3gpp'],
      audio: ['.aac', '.m4a', '.mp3', '.amr', '.ogg', '.opus'],
      document: ['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt'],
      sticker: ['.webp'],
    };
    const exts = extMap[mediaType] || [];
    const urlLower = url.toLowerCase().split('?')[0];
    const matched = exts.some((ext) => urlLower.endsWith(ext));
    if (!matched && exts.length > 0) {
      return {
        ok: false,
        reason: `Content-Type generico (${contentType || 'vazio'}) e extensao URL nao bate com ${mediaType}. Aceitos: ${exts.join(', ')}`,
      };
    }
    console.log(`[gupshup-send] OPT-2 fallback: octet-stream + extensao ok pra ${mediaType}`);
  }

  // Validate size <= limite Meta
  const sizeLimit = META_MEDIA_LIMITS[mediaType];
  if (sizeLimit && contentLength && contentLength > sizeLimit) {
    const mb = (sizeLimit / 1024 / 1024).toFixed(1);
    return {
      ok: false,
      reason: `Arquivo ${(contentLength / 1024 / 1024).toFixed(1)}MB excede limite Meta de ${mb}MB para ${mediaType}`,
    };
  }

  return { ok: true, contentType, contentLength };
}

/**
 * Build Gupshup `message` JSON object based on payload type.
 * Returns null if payload is malformed for the given type.
 */
function buildMessageJson(payload: SendBody): Record<string, unknown> | null {
  switch (payload.type) {
    case 'text':
      if (!payload.body) return null;
      return { type: 'text', text: payload.body };

    case 'image':
      if (!payload.media_url) return null;
      return {
        type: 'image',
        originalUrl: payload.media_url,
        previewUrl: payload.preview_url || payload.media_url,
        // OPT-7: caption clamp ≤1024
        caption: clampCaption(payload.caption),
      };

    case 'video':
      if (!payload.media_url) return null;
      return {
        type: 'video',
        url: payload.media_url,
        caption: clampCaption(payload.caption),
      };

    case 'audio':
      if (!payload.media_url) return null;
      // OPT-8: voice flag (PTT) — Gupshup aceita "voice" pra audio gravado WhatsApp-style
      return payload.is_voice
        ? { type: 'audio', url: payload.media_url, isVoice: true }
        : { type: 'audio', url: payload.media_url };

    case 'document':
      if (!payload.media_url) return null;
      return {
        type: 'file',
        url: payload.media_url,
        // OPT-5: filename auto-derived da URL se nao fornecido
        filename: payload.filename || deriveFilenameFromUrl(payload.media_url, 'document'),
        // OPT-7: document tambem aceita caption ate 1024
        ...(payload.caption ? { caption: clampCaption(payload.caption) } : {}),
      };

    case 'sticker':
      if (!payload.media_url) return null;
      // Sticker nao aceita caption — sempre omit
      return { type: 'sticker', url: payload.media_url };

    case 'location':
      if (!payload.location) return null;
      if (typeof payload.location.latitude !== 'number') return null;
      if (typeof payload.location.longitude !== 'number') return null;
      return {
        type: 'location',
        latitude: payload.location.latitude,
        longitude: payload.location.longitude,
        name: payload.location.name || '',
        address: payload.location.address || '',
      };

    case 'quick_reply': {
      if (!payload.quick_reply) return null;
      if (!payload.quick_reply.content || !payload.quick_reply.options) return null;
      // Gupshup quick_reply: max 3 options
      if (payload.quick_reply.options.length === 0) return null;
      if (payload.quick_reply.options.length > 3) return null;
      return {
        type: 'quick_reply',
        content: payload.quick_reply.content,
        options: payload.quick_reply.options,
      };
    }

    case 'list': {
      if (!payload.list) return null;
      if (!payload.list.items || payload.list.items.length === 0) return null;
      // Gupshup list: max 10 items aggregate across sections
      const totalOptions = payload.list.items.reduce(
        (acc, it) => acc + (it.options?.length || 0),
        0
      );
      if (totalOptions > 10) return null;
      return {
        type: 'list',
        title: payload.list.title,
        body: payload.list.body,
        msgid: payload.list.msgid,
        globalButtons: payload.list.globalButtons,
        items: payload.list.items,
      };
    }

    default:
      return null;
  }
}

/**
 * POST form-urlencoded com retry exponencial em 429/5xx.
 *
 * 53-04: Aceita `idempotencyKey` opcional (mirror exato de gupshup-template-send).
 * Quando presente, envia como header `X-Idempotency-Key` em todas as tentativas.
 * Gupshup nao requer mas e inocuo + util pra debug/correlation com logs upstream.
 */
async function postFormWithRetry(
  apiKey: string,
  formBody: string,
  idempotencyKey?: string,
): Promise<Response> {
  let lastResp: Response | null = null;
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    const headers: Record<string, string> = {
      'apikey': apiKey,
      'Content-Type': 'application/x-www-form-urlencoded',
    };
    if (idempotencyKey) {
      headers['X-Idempotency-Key'] = idempotencyKey;
    }
    // OPT-9: timeout upstream 30s evita request pendente eterno bloqueando edge fn
    let resp: Response;
    try {
      resp = await fetch(GUPSHUP_ENDPOINT, {
        method: 'POST',
        headers,
        body: formBody,
        signal: AbortSignal.timeout(30_000),
      });
    } catch (err) {
      const msg = (err as Error).message;
      // Timeout/network: retry como 503 (transient)
      console.warn(`[gupshup-send] fetch error attempt ${attempt + 1}: ${msg}`);
      if (attempt === RETRY_DELAYS_MS.length) {
        throw new Error(`Gupshup upstream unreachable: ${msg}`);
      }
      await new Promise(r => setTimeout(r, RETRY_DELAYS_MS[attempt]));
      continue;
    }
    if (resp.ok) return resp;
    // OPT-10: 422 (Media upload error) e categoria definitiva — NAO retry
    if (![429, 500, 502, 503].includes(resp.status) || attempt === RETRY_DELAYS_MS.length) {
      return resp;
    }
    const delay = RETRY_DELAYS_MS[attempt];
    console.warn(`[gupshup-send] retry ${attempt + 1} after ${delay}ms (status=${resp.status})`);
    await new Promise(r => setTimeout(r, delay));
    lastResp = resp;
  }
  return lastResp!;
}

/**
 * Detecta erros de janela 24h Gupshup.
 * Codes conhecidos: 1002 (template required), mensagens contendo "outside" + "window".
 */
function isOutOfWindowError(respJson: Record<string, unknown>, respText: string): boolean {
  const msg = (respJson?.message as string) || respText || '';
  if (/1002/.test(msg)) return true;
  if (/outside.*window|24[\s-]?hour|template.*required/i.test(msg)) return true;
  return false;
}

// =====================================================
// HANDLER
// =====================================================

serve(async (req) => {
  const origin = req.headers.get('origin');
  const corsH = getCorsHeaders(origin);

  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsH });
  }
  if (req.method !== 'POST') {
    return errorResponse('Method not allowed', 405, origin);
  }

  try {
    // -------- Auth (JWT / service role / cron) --------
    const auth = await verifyJWTOrCron(req);
    if (auth.error || !auth.supabaseAdmin) return errorResponse(auth.error, 401, origin);
    const admin = auth.supabaseAdmin;
    // deno check: auth.supabaseAdmin e tipado como possivelmente null;
    // apos o guard de auth.error acima esta sempre setado. Guard defensivo.
    if (!admin) return new Response(JSON.stringify({ error: "auth: missing admin client" }), { status: 500, headers: { "Content-Type": "application/json" } });

    // -------- Parse body --------
    let payload: SendBody;
    try {
      payload = await req.json() as SendBody;
    } catch {
      return errorResponse('Invalid JSON body', 400, origin);
    }

    // -------- Validacoes basicas --------
    if (!payload.channel_id) {
      return errorResponse('channel_id required', 400, origin);
    }
    if (!payload.to) {
      return errorResponse('to required', 400, origin);
    }
    if (!payload.type) {
      return errorResponse('type required', 400, origin);
    }
    if (!VALID_TYPES.includes(payload.type)) {
      return errorResponse(
        `Invalid type: ${payload.type}. Must be one of: ${VALID_TYPES.join(', ')}`,
        400,
        origin
      );
    }
    if (!isE164(payload.to)) {
      return errorResponse('to must be E.164 format (digits only, 10-15 chars)', 400, origin);
    }

    const to = payload.to.replace(/\D/g, '');

    // -------- Lookup canal whatsapp_gupshup ativo --------
    const { data: channel, error: chErr } = await admin
      .from('channels_crmecoup')
      .select('*')
      .eq('id', payload.channel_id)
      .eq('type', 'whatsapp_gupshup')
      .eq('is_active', true)
      .maybeSingle();

    if (chErr || !channel) {
      return errorResponse('Channel not found or inactive', 404, origin);
    }

    // -------- Org access check (apenas JWT user) --------
    if (auth.source === 'jwt' && auth.user) {
      const orgCheck = await checkOrgAccess(admin, auth.user.id, channel.org_id);
      if (orgCheck.error) {
        return errorResponse(orgCheck.error, 403, origin);
      }
    }

    // -------- Rate limit: 60 req/min/org --------
    const rl = await checkRateLimitPg(
      admin,
      channel.org_id,
      'gupshup-send',
      { limit: 60, windowSeconds: 60, failOpen: true }
    );
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl, corsH);
    }

    // -------- Decrypt API key + valida config_json --------
    const cfg = (channel.config_json || {}) as Record<string, string>;
    const apiKeyEncrypted = cfg.api_key_encrypted;
    const appName = cfg.app_name;
    const source = cfg.phone_number;

    if (!apiKeyEncrypted) {
      return errorResponse('Channel config missing api_key_encrypted', 400, origin);
    }
    if (!appName) {
      return errorResponse('Channel config missing app_name', 400, origin);
    }
    if (!source) {
      return errorResponse('Channel config missing phone_number (source)', 400, origin);
    }

    let apiKey: string;
    try {
      apiKey = await decryptApiKey(apiKeyEncrypted);
    } catch (e) {
      console.error('[gupshup-send] decrypt failed:', e);
      return errorResponse('Failed to decrypt channel api_key', 500, origin);
    }

    // Fase 53-04: idempotency_key consistency com gupshup-template-send.
    // Gerado ANTES do POST pra ser usado em (1) header upstream X-Idempotency-Key
    // (debug/correlation com logs Gupshup), (2) metadata_json local (audit).
    // Sem fallback DLR-side (Approach B Fase 53-02: Gupshup nao ecoa header em DLR
    // payload, idempotency_key serve apenas pra debug/correlation upstream + audit local).
    const idempotencyKey = crypto.randomUUID();

    // -------- OPT-1/2/3/4/6: HEAD pre-check media URLs ANTES de gastar request Gupshup --------
    // Valida HTTP 200, Content-Type bate com tipo declarado, size <= limite Meta.
    // Sticker: extra check pra extensao .webp (Meta exige).
    const mediaTypes = ['image', 'video', 'audio', 'document', 'sticker'];
    if (mediaTypes.includes(payload.type) && payload.media_url && !payload.skip_media_precheck) {
      // OPT-6: sticker WEBP-only enforcement (Meta exige image/webp)
      if (payload.type === 'sticker') {
        const looksWebp = /\.webp(\?|$)/i.test(payload.media_url);
        if (!looksWebp) {
          return errorResponse(
            'Sticker exige formato WEBP (.webp). Use outro tipo (image) se nao for sticker.',
            400,
            origin,
          );
        }
      }
      const precheck = await precheckMediaUrl(payload.media_url, payload.type);
      if (!precheck.ok) {
        console.warn(`[gupshup-send] media precheck failed: ${precheck.reason}`);
        return errorResponse(
          `Media URL invalida: ${precheck.reason}`,
          400,
          origin,
        );
      }
      console.log(
        `[gupshup-send] ✅ media precheck ok type=${payload.type} ctype=${precheck.contentType} size=${precheck.contentLength}`,
      );
    }

    // -------- Build Gupshup message JSON --------
    const messageJson = buildMessageJson(payload);
    if (!messageJson) {
      return errorResponse(`Invalid payload for type=${payload.type}`, 400, origin);
    }

    // -------- Form-urlencoded body --------
    const params = new URLSearchParams();
    params.set('channel', 'whatsapp');
    params.set('source', source);
    params.set('destination', to);
    params.set('src.name', appName);
    params.set('message', JSON.stringify(messageJson));

    // -------- POST com retry --------
    const resp = await postFormWithRetry(apiKey, params.toString(), idempotencyKey);
    const respText = await resp.text();
    let respJson: { status?: string; messageId?: string; message?: string; [k: string]: unknown } = {};
    try {
      respJson = JSON.parse(respText);
    } catch {
      // Gupshup as vezes retorna texto puro em erro
    }

    if (!resp.ok) {
      console.error('[gupshup-send] upstream error', resp.status, respText);
      const code = isOutOfWindowError(respJson, respText)
        ? 'OUT_OF_WINDOW_USE_TEMPLATE'
        : 'GUPSHUP_ERROR';

      // Marca mensagem local como failed se foi passada
      if (payload.message_id) {
        await admin
          .from('messages_crmecoup')
          .update({
            status: 'failed',
            error_json: { code, message: respJson.message || respText, status: resp.status },
          })
          .eq('id', payload.message_id)
          .eq('org_id', channel.org_id);
      }

      return jsonResponse(
        {
          error: respJson.message || respText || 'Gupshup API error',
          code,
          status: resp.status,
        },
        resp.status >= 500 ? 502 : 400,
        origin
      );
    }

    const providerMessageId = respJson.messageId || null;

    // -------- INSERT or UPDATE messages_crmecoup --------
    let localMessageId: string | null = null;

    if (payload.message_id) {
      // 52-05 P1-6: Frontend ja inseriu — UPDATE preservando media fields + body + metadata.
      // SELECT existente ANTES pra fallback de valores nao providos no payload atual.
      const { data: existing } = await admin
        .from('messages_crmecoup')
        .select('body, media_url, media_type, metadata_json')
        .eq('id', payload.message_id)
        .eq('org_id', channel.org_id)
        .maybeSingle();

      const messageBodyForUpdate = payload.body
        || payload.caption
        || existing?.body
        || (payload.type === 'location' ? '[location]' : `[${payload.type}]`);
      const mediaTypeForUpdate = ['image', 'video', 'audio', 'document', 'sticker'].includes(payload.type)
        ? payload.type
        : (existing?.media_type || null);
      const existingMetadata = (existing?.metadata_json || {}) as Record<string, unknown>;

      const { data: updated, error: upErr } = await admin
        .from('messages_crmecoup')
        .update({
          provider_message_id: providerMessageId,
          status: 'sent',
          body: messageBodyForUpdate,
          media_url: payload.media_url || (existing?.media_url ?? null),
          media_type: mediaTypeForUpdate,
          metadata_json: {
            ...existingMetadata,
            provider: 'gupshup',
            payload_type: payload.type,
            idempotency_key: idempotencyKey,
          },
        })
        .eq('id', payload.message_id)
        .eq('org_id', channel.org_id)
        .select('id')
        .maybeSingle();

      if (upErr) {
        console.warn('[gupshup-send] message update failed:', upErr);
      }
      localMessageId = updated?.id || payload.message_id;
    } else if (payload.conversation_id) {
      // INSERT nova mensagem out
      const messageBody = payload.body
        || payload.caption
        || (payload.type === 'location' ? '[location]' : `[${payload.type}]`);
      const mediaTypeForMsg = ['image', 'video', 'audio', 'document', 'sticker'].includes(payload.type)
        ? payload.type
        : null;

      const { data: inserted, error: insErr } = await admin
        .from('messages_crmecoup')
        .insert({
          org_id: channel.org_id,
          conversation_id: payload.conversation_id,
          direction: 'out',
          body: messageBody,
          media_url: payload.media_url || null,
          media_type: mediaTypeForMsg,
          provider_message_id: providerMessageId,
          status: 'sent',
          metadata_json: {
            provider: 'gupshup',
            payload_type: payload.type,
            idempotency_key: idempotencyKey,
          },
        })
        .select('id')
        .maybeSingle();

      if (insErr) {
        console.error('[gupshup-send] message insert failed:', insErr);
      }
      localMessageId = inserted?.id || null;
    }

    // -------- Atualizar last_message_at da conversation --------
    if (payload.conversation_id) {
      await admin
        .from('conversations_crmecoup')
        .update({ last_message_at: new Date().toISOString() })
        .eq('id', payload.conversation_id)
        .eq('org_id', channel.org_id);
    }

    console.log(
      `[gupshup-send] sent ok: local_id=${localMessageId} provider_id=${providerMessageId}`
    );

    return jsonResponse(
      {
        ok: true,
        success: true,
        message_id: localMessageId,
        provider_message_id: providerMessageId,
        status: respJson.status || 'submitted',
      },
      200,
      origin
    );
  } catch (err) {
    console.error('[gupshup-send] fatal:', err);
    return errorResponse(sanitizeError(err), 500, req.headers.get('origin'));
  }
});

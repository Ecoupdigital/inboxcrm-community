/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (Meta Graph API); ver convencao do projeto */
/**
 * whatsapp-cloud-template-media — Upload de mídia para templates WhatsApp Cloud.
 *
 * purpose='example' (fluxo de CRIAÇÃO de template): Resumable Upload API em 2 passos
 *   (POST /{META_WA_APP_ID}/uploads → POST /upload:{session} com Authorization: OAuth)
 *   devolve um `handle` que entra em example.header_handle na criação/edição do template.
 * purpose='send' (fluxo de ENVIO de template aprovado): POST /{phone_number_id}/media
 *   devolve um `media_id` reutilizável por 30 dias, usado no header do envio.
 *
 * São dois uploads DIFERENTES — o handle do Resumable Upload NÃO serve para envio, e o
 * media_id do /media NÃO serve para criação de template (ver research/f96-upload.md).
 *
 * M-03 (PLANNING-AUDIT): tamanho do arquivo é validado ANTES de qualquer chamada à Meta,
 * com erro honesto por tipo e HTTP 413 quando excede o limite. Os limites abaixo (5/16/16MB)
 * são um teto PRÁTICO por causa do corpo da requisição desta edge function (o arquivo inteiro
 * é lido em memória via arrayBuffer antes do upload) — mais conservador que o limite oficial
 * da Meta para documentos no envio (100MB), que não tentamos suportar aqui.
 *
 * Fase 96 — templates canal oficial (núcleo + carousel).
 */

import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { verifyJWTOrCron, checkOrgAccess } from '../_shared/auth.ts';
import { decryptApiKey } from '../_shared/crypto.ts';
import { checkRateLimitPg, rateLimitExceededResponse } from '../_shared/rate-limit-pg.ts';

const GRAPH_VERSION = 'v25.0';

// Teto prático (edge runtime): documento cai de 100MB (limite oficial Meta) para 16MB aqui
// porque o arquivo inteiro é materializado em memória (arrayBuffer) antes de qualquer POST.
const MB = 1024 * 1024;

// purpose='example': MIMEs aceitos pela Resumable Upload API (f96-upload.md §1, verbatim).
const EXAMPLE_MIME_LIMITS: Record<string, number> = {
  'image/jpeg': 5 * MB,
  'image/jpg': 5 * MB,
  'image/png': 5 * MB,
  'video/mp4': 16 * MB,
  'application/pdf': 16 * MB,
};

// purpose='send': MIMEs aceitos por /{phone_number_id}/media, espelhando
// src/lib/whatsapp-cloud-validation.ts (META_MIME_WHITELIST) — teto de tamanho reduzido
// pro mesmo motivo do example (documento oficial seria 100MB).
const SEND_MIME_LIMITS: Record<string, number> = {
  'image/jpeg': 5 * MB,
  'image/png': 5 * MB,
  'video/mp4': 16 * MB,
  'video/3gpp': 16 * MB,
  'application/pdf': 16 * MB,
  'application/vnd.ms-powerpoint': 16 * MB,
  'application/msword': 16 * MB,
  'application/vnd.ms-excel': 16 * MB,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 16 * MB,
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 16 * MB,
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 16 * MB,
  'text/plain': 16 * MB,
};

function validateFile(purpose: 'example' | 'send', file: File): { error: string; status: number } | null {
  const limits = purpose === 'example' ? EXAMPLE_MIME_LIMITS : SEND_MIME_LIMITS;
  const limitBytes = limits[file.type];

  if (limitBytes === undefined) {
    return { error: `Tipo de arquivo não aceito (${file.type || 'desconhecido'})`, status: 400 };
  }
  if (file.size > limitBytes) {
    const limitMB = Math.round(limitBytes / MB);
    const fileMB = (file.size / MB).toFixed(1);
    // M-03: 413 (Payload Too Large) honesto, mensagem com limite real por tipo — validado
    // ANTES de qualquer chamada à Meta.
    return { error: `Arquivo excede o limite de ${limitMB}MB para ${file.type} (tamanho atual: ${fileMB}MB)`, status: 413 };
  }
  return null;
}

serve(async (req) => {
  const origin = req.headers.get('origin');
  const corsH = getCorsHeaders(origin);
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsH });
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405, origin);

  const contentType = req.headers.get('content-type') || '';
  if (!contentType.includes('multipart/form-data')) {
    return jsonResponse({ error: 'Envie multipart/form-data com channel_id, purpose e file', code: 'VALIDATION' }, 400, origin);
  }

  try {
    // -------- Auth --------
    const auth = await verifyJWTOrCron(req);
    if (auth.error || !auth.supabaseAdmin) return errorResponse(auth.error, 401, origin);
    const admin = auth.supabaseAdmin;
    if (!admin) {
      return new Response(JSON.stringify({ error: 'auth: missing admin client' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // -------- Parse multipart --------
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return jsonResponse({ error: 'Envie multipart/form-data com channel_id, purpose e file', code: 'VALIDATION' }, 400, origin);
    }

    const channelId = form.get('channel_id');
    const purposeRaw = form.get('purpose');
    const file = form.get('file');

    if (typeof channelId !== 'string' || !channelId) {
      return jsonResponse({ error: 'channel_id required', code: 'VALIDATION' }, 400, origin);
    }
    if (purposeRaw !== 'example' && purposeRaw !== 'send') {
      return jsonResponse({ error: "purpose deve ser 'example' ou 'send'", code: 'VALIDATION' }, 400, origin);
    }
    const purpose: 'example' | 'send' = purposeRaw;
    if (!(file instanceof File) || file.size === 0) {
      return jsonResponse({ error: 'file required (arquivo vazio ou ausente)', code: 'VALIDATION' }, 400, origin);
    }

    // -------- Lookup canal whatsapp_cloud ativo --------
    const { data: channel, error: chErr } = await admin
      .from('channels_crmecoup')
      .select('id, org_id, config_json')
      .eq('id', channelId)
      .eq('type', 'whatsapp_cloud')
      .eq('is_active', true)
      .maybeSingle();

    if (chErr || !channel) {
      return errorResponse(`Channel not found or inactive: ${channelId}`, 404, origin);
    }

    // -------- Org access — role só exigido para purpose='example' (fluxo de criação) --------
    if (auth.source === 'jwt' && auth.user) {
      const orgCheck = await checkOrgAccess(admin, auth.user.id, channel.org_id);
      if (orgCheck.error) return errorResponse(orgCheck.error, 403, origin);
      if (purpose === 'example' && !['owner', 'admin'].includes(orgCheck.membership?.role ?? '')) {
        return errorResponse('Só owner/admin pode gerenciar templates', 403, origin);
      }
    }

    // -------- Rate limit --------
    const rl = await checkRateLimitPg(
      admin,
      channel.org_id,
      `whatsapp-cloud-template-media:${channel.id}`,
      { limit: 20, windowSeconds: 60, failOpen: true }
    );
    if (!rl.allowed) return rateLimitExceededResponse(rl, corsH);

    // -------- MIME/tamanho (M-03: ANTES de qualquer upload) --------
    const fileError = validateFile(purpose, file);
    if (fileError) {
      return jsonResponse({ error: fileError.error, code: 'VALIDATION' }, fileError.status, origin);
    }

    // -------- Decrypt token --------
    const cfg = (channel.config_json || {}) as Record<string, any>;
    if (!cfg.access_token_encrypted) {
      return errorResponse('Channel missing access_token_encrypted in config_json', 500, origin);
    }
    let accessToken: string;
    try {
      accessToken = await decryptApiKey(cfg.access_token_encrypted);
    } catch (e) {
      console.error('[wacl-template-media] decrypt failed:', e);
      return errorResponse('Failed to decrypt channel access_token', 500, origin);
    }

    // ==========================================================================
    // purpose='example' — Resumable Upload API (2 passos)
    // ==========================================================================
    if (purpose === 'example') {
      const appId = Deno.env.get('META_WA_APP_ID');
      if (!appId) return errorResponse('META_WA_APP_ID não configurado nos secrets do Supabase', 500, origin);

      // Passo 1: criar sessão de upload (usa o APP_ID, não o WABA).
      const sessUrl = `https://graph.facebook.com/${GRAPH_VERSION}/${appId}/uploads?file_name=${encodeURIComponent(file.name)}&file_length=${file.size}&file_type=${encodeURIComponent(file.type)}&access_token=${encodeURIComponent(accessToken)}`;
      const sessResp = await fetch(sessUrl, { method: 'POST' });
      const sessText = await sessResp.text();
      let sessJson: any = null;
      try { sessJson = JSON.parse(sessText); } catch { /* manter null */ }

      if (!sessResp.ok) {
        console.error('[wacl-template-media] upload session Meta error:', sessResp.status, sessText.slice(0, 300));
        const msg = sessJson?.error?.error_user_msg || sessJson?.error?.message || sessText.slice(0, 500);
        return jsonResponse({
          error: `Meta recusou: ${msg}`,
          code: 'META_ERROR',
          provider_raw: sessJson ?? sessText.slice(0, 1000),
          hint: 'A Meta pode recusar o token business do canal no app META_WA_APP_ID; confira se o canal foi conectado pelo Embedded Signup deste app',
        }, sessResp.status >= 500 ? 502 : 400, origin);
      }

      const sessionId = sessJson?.id; // "upload:<id>", usar como veio
      if (!sessionId) {
        return jsonResponse({ error: 'Meta não retornou id de sessão de upload', code: 'META_ERROR', provider_raw: sessJson }, 502, origin);
      }

      // Passo 2: subir o binário. Authorization: OAuth (NAO Bearer, doc verbatim).
      const bytes = new Uint8Array(await file.arrayBuffer());
      const upResp = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${sessionId}`, {
        method: 'POST',
        headers: { Authorization: `OAuth ${accessToken}`, file_offset: '0' },
        body: bytes,
      });
      const upText = await upResp.text();
      let upJson: any = null;
      try { upJson = JSON.parse(upText); } catch { /* manter null */ }

      if (!upResp.ok || !upJson?.h) {
        console.error('[wacl-template-media] upload binário Meta error:', upResp.status, upText.slice(0, 300));
        const msg = upJson?.error?.error_user_msg || upJson?.error?.message || (upJson?.h ? undefined : 'Meta não retornou handle (h)') || upText.slice(0, 500);
        return jsonResponse({
          error: `Meta recusou: ${msg}`,
          code: 'META_ERROR',
          provider_raw: upJson ?? upText.slice(0, 1000),
        }, upResp.status >= 500 ? 502 : 400, origin);
      }

      // Handle tem TTL não documentado; o frontend gera imediatamente antes do create/edit
      // (não estocamos aqui).
      return jsonResponse({ success: true, purpose: 'example', handle: upJson.h }, 200, origin);
    }

    // ==========================================================================
    // purpose='send' — POST /{phone_number_id}/media
    // ==========================================================================
    const phoneNumberId = cfg.phone_number_id;
    if (!phoneNumberId) {
      return errorResponse('Channel missing phone_number_id in config_json', 500, origin);
    }

    const fd = new FormData();
    fd.append('messaging_product', 'whatsapp');
    fd.append('file', new Blob([await file.arrayBuffer()], { type: file.type }), file.name);

    // NAO setar Content-Type manualmente — o fetch gera o boundary do multipart.
    const resp = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${phoneNumberId}/media`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: fd,
    });
    const respText = await resp.text();
    let respJson: any = null;
    try { respJson = JSON.parse(respText); } catch { /* manter null */ }

    if (!resp.ok || !respJson?.id) {
      console.error('[wacl-template-media] /media Meta error:', resp.status, respText.slice(0, 300));
      const msg = respJson?.error?.error_user_msg || respJson?.error?.message || (respJson?.id ? undefined : 'Meta não retornou media id') || respText.slice(0, 500);
      return jsonResponse({
        error: `Meta recusou: ${msg}`,
        code: 'META_ERROR',
        provider_raw: respJson ?? respText.slice(0, 1000),
      }, resp.status >= 500 ? 502 : 400, origin);
    }

    // media_id dura 30 dias, reutilizável em vários envios.
    return jsonResponse({ success: true, purpose: 'send', media_id: respJson.id }, 200, origin);
  } catch (err) {
    console.error('[wacl-template-media] fatal:', err);
    return errorResponse(sanitizeError(err), 500, req.headers.get('origin'));
  }
});

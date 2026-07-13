/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
/**
 * whatsapp-cloud-media-fetch — Fase 31 Plano 05
 *
 * Baixa media do Meta Graph API para mensagens WhatsApp Cloud e salva no Storage.
 *
 * Body: { channel_id, message_id (wamid), media_id, mime_type? }
 * Auth: verifyJWTOrCron (chamada interna do webhook ou cron ou manual)
 *
 * Fluxo:
 *   1. Lookup canal whatsapp_cloud + decrypt access_token
 *   2. GET graph.facebook.com/v25.0/{media_id} -> { url, mime_type, file_size }
 *   3. GET <url> com Bearer -> binary
 *   4. Valida <= 100MB
 *   5. Upload bucket media-files: path media/whatsapp_cloud/{type}/{wamid}.{ext}
 *   6. UPDATE messages_crmecoup.media_url + reset flags
 *   Em falha: SET media_download_failed=true, next_retry_at=NOW+5min, attempts++
 *   Falha permanente (>100MB, 404): next_retry_at=null (sem retry)
 */

// deno-lint-ignore-file no-explicit-any
import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { verifyJWTOrCron, checkOrgAccess } from '../_shared/auth.ts';
import { decryptApiKey } from '../_shared/crypto.ts';

interface FetchBody {
  channel_id: string;
  message_id: string;   // wamid — usado para lookup em messages_crmecoup.provider_message_id
  media_id: string;
  mime_type?: string;
}

const MAX_BYTES = 100 * 1024 * 1024; // 100MB — limite Meta
const GRAPH_VERSION = 'v25.0';

/**
 * Mapa MIME type -> extensao de arquivo.
 * Cobre todos os tipos suportados pela WhatsApp Cloud API.
 */
const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/3gpp': '3gp',
  'audio/mpeg': 'mp3',
  'audio/ogg': 'ogg',
  'audio/aac': 'aac',
  'audio/mp4': 'm4a',
  'audio/amr': 'amr',
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'text/plain': 'txt',
};

function extFromMime(mime: string | undefined): string {
  if (!mime) return 'bin';
  const base = mime.split(';')[0].trim();
  return MIME_TO_EXT[base] || base.split('/')[1] || 'bin';
}

serve(async (req) => {
  const origin = req.headers.get('origin');
  const corsH = getCorsHeaders(origin);

  if (req.method === 'OPTIONS') return new Response(null, { headers: corsH });
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405, origin);

  try {
    const auth = await verifyJWTOrCron(req);
    if (auth.error || !auth.supabaseAdmin) return errorResponse(auth.error, 401, origin);
    const admin = auth.supabaseAdmin;
    // deno check: auth.supabaseAdmin e tipado como possivelmente null;
    // apos o guard de auth.error acima esta sempre setado. Guard defensivo.
    if (!admin) return new Response(JSON.stringify({ error: "auth: missing admin client" }), { status: 500, headers: { "Content-Type": "application/json" } });

    let body: FetchBody;
    try {
      body = await req.json() as FetchBody;
    } catch {
      return errorResponse('Invalid JSON body', 400, origin);
    }

    if (!body.channel_id || !body.message_id || !body.media_id) {
      return errorResponse('channel_id, message_id and media_id required', 400, origin);
    }

    // 1. Lookup canal + decrypt access_token
    const { data: channel, error: chanErr } = await admin
      .from('channels_crmecoup')
      .select('id, org_id, config_json, type')
      .eq('id', body.channel_id)
      .eq('type', 'whatsapp_cloud')
      .maybeSingle();

    if (chanErr) {
      console.error('[wacl-media-fetch] channel lookup error:', chanErr);
      return errorResponse('Channel lookup failed', 500, origin);
    }
    if (!channel) return errorResponse('Channel not found or not whatsapp_cloud', 404, origin);

    // SEC (IDOR cross-org): verifyJWTOrCron aceita QUALQUER JWT autenticado. Sem este gate,
    // um user de outra org passaria channel_id alheio → a função decifraria o access_token
    // daquela org e baixaria a mídia com a credencial/quota Meta dela (e o binário cairia no
    // bucket media-files com URL pública). Caller JWT precisa ser membro da org do canal.
    // Callers internos (webhook/cron/service_role, source != 'jwt') seguem liberados.
    // MEN-4: mesma resposta 404 do canal-inexistente (não 403) — senão um caller cross-org
    // distingue "channel_id existe em outra org" (403) de "não existe" (404) = oráculo de
    // existência. Uniformizar fecha o oráculo (sem vazar token/dado de qualquer forma).
    if (auth.source === 'jwt' && auth.user) {
      const access = await checkOrgAccess(admin, auth.user.id, channel.org_id);
      if (access.error) return errorResponse('Channel not found or not whatsapp_cloud', 404, origin);
    }

    const cfg = channel.config_json as any;
    if (!cfg?.access_token_encrypted || !cfg?.phone_number_id) {
      console.error('[wacl-media-fetch] channel missing access_token_encrypted or phone_number_id');
      return errorResponse('Channel config incomplete', 500, origin);
    }

    let accessToken: string;
    try {
      accessToken = await decryptApiKey(cfg.access_token_encrypted);
    } catch (err) {
      console.error('[wacl-media-fetch] token decrypt failed:', err);
      return errorResponse('Failed to decrypt channel token', 500, origin);
    }

    // Helper: marcar falha na mensagem
    async function markFailed(localMsgId: string | null, reason: string, permanent = false) {
      if (!localMsgId) return;
      const { data: existing } = await admin
        .from('messages_crmecoup')
        .select('media_download_attempts')
        .eq('id', localMsgId)
        .single();
      const attempts = ((existing?.media_download_attempts as number) || 0) + 1;
      await admin
        .from('messages_crmecoup')
        .update({
          media_download_failed: true,
          media_download_attempts: attempts,
          media_download_next_retry_at: permanent ? null : new Date(Date.now() + 5 * 60_000).toISOString(),
          error_json: { media_error: reason, permanent, timestamp: new Date().toISOString() },
        })
        .eq('id', localMsgId);
    }

    // Lookup mensagem local via wamid
    const { data: msg } = await admin
      .from('messages_crmecoup')
      .select('id, media_type, media_download_attempts')
      .eq('provider_message_id', body.message_id)
      .eq('org_id', channel.org_id)
      .maybeSingle();

    if (!msg) {
      // Mensagem ainda nao gravada (race condition — webhook pode ter chegado antes do insert)
      console.warn('[wacl-media-fetch] message not found for wamid:', body.message_id, '— deferring');
      return jsonResponse({ success: false, reason: 'message_not_found', retry: true }, 200, origin);
    }

    // Verificar limite de tentativas (max 5)
    const currentAttempts = (msg.media_download_attempts as number) || 0;
    if (currentAttempts >= 5) {
      await markFailed(msg.id, 'max_attempts_reached', true);
      return jsonResponse({ success: false, reason: 'max_attempts_reached' }, 200, origin);
    }

    const localMessageId = msg.id;

    // 2. GET media URL via Graph API
    const metaUrl = `https://graph.facebook.com/${GRAPH_VERSION}/${body.media_id}?phone_number_id=${cfg.phone_number_id}`;
    console.log('[wacl-media-fetch] fetching media info:', metaUrl.replace(/phone_number_id=\d+/, 'phone_number_id=***'));

    let metaJson: { url: string; mime_type: string; sha256?: string; file_size?: number };
    try {
      const metaResp = await fetch(metaUrl, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      if (!metaResp.ok) {
        const t = await metaResp.text();
        console.error('[wacl-media-fetch] meta URL lookup failed:', metaResp.status, t.slice(0, 200));
        // 404 = media expirou (Meta guarda 30 dias) — marcar permanente
        const permanent = metaResp.status === 404;
        await markFailed(localMessageId, `meta_url_lookup_failed:${metaResp.status}`, permanent);
        return jsonResponse({ success: false, reason: `meta_lookup_${metaResp.status}` }, 200, origin);
      }

      metaJson = await metaResp.json();
    } catch (err) {
      console.error('[wacl-media-fetch] network error on meta lookup:', err);
      await markFailed(localMessageId, `network_error:${String(err).slice(0, 100)}`);
      return jsonResponse({ success: false, reason: 'network_error' }, 200, origin);
    }

    // Validacao de tamanho pre-download (se file_size disponivel)
    if (metaJson.file_size && metaJson.file_size > MAX_BYTES) {
      console.warn('[wacl-media-fetch] file_size exceeds 100MB:', metaJson.file_size);
      await markFailed(localMessageId, `file_too_large:${metaJson.file_size}`, true);
      return jsonResponse({ success: false, reason: 'file_too_large' }, 200, origin);
    }

    // 3. Download binario com Bearer token
    console.log('[wacl-media-fetch] downloading binary from CDN...');
    let arrayBuf: ArrayBuffer;
    try {
      const binResp = await fetch(metaJson.url, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      if (!binResp.ok) {
        const t = await binResp.text();
        console.error('[wacl-media-fetch] binary download failed:', binResp.status, t.slice(0, 200));
        await markFailed(localMessageId, `binary_download_failed:${binResp.status}`);
        return jsonResponse({ success: false, reason: `download_${binResp.status}` }, 200, origin);
      }

      arrayBuf = await binResp.arrayBuffer();
    } catch (err) {
      console.error('[wacl-media-fetch] network error on binary download:', err);
      await markFailed(localMessageId, `binary_network_error:${String(err).slice(0, 100)}`);
      return jsonResponse({ success: false, reason: 'binary_network_error' }, 200, origin);
    }

    // Validacao de tamanho pos-download (garante que a resposta real nao excede limite)
    if (arrayBuf.byteLength > MAX_BYTES) {
      console.warn('[wacl-media-fetch] downloaded size exceeds 100MB:', arrayBuf.byteLength);
      await markFailed(localMessageId, `file_too_large_post_download:${arrayBuf.byteLength}`, true);
      return jsonResponse({ success: false, reason: 'file_too_large' }, 200, origin);
    }

    // 4. Upload para bucket media-files
    const mimeType = body.mime_type || metaJson.mime_type || 'application/octet-stream';
    const ext = extFromMime(mimeType);
    const mediaType = (msg.media_type as string) || 'document';
    const storagePath = `media/whatsapp_cloud/${mediaType}/${body.message_id}.${ext}`;

    console.log('[wacl-media-fetch] uploading to storage:', storagePath, `(${arrayBuf.byteLength} bytes)`);

    const { error: upErr } = await admin.storage.from('media-files').upload(storagePath, arrayBuf, {
      contentType: mimeType,
      upsert: true,
    });

    if (upErr) {
      console.error('[wacl-media-fetch] storage upload failed:', upErr);
      await markFailed(localMessageId, `storage_upload_failed:${upErr.message}`);
      return jsonResponse({ success: false, reason: upErr.message }, 200, origin);
    }

    const { data: pub } = admin.storage.from('media-files').getPublicUrl(storagePath);

    // 5. Atualizar mensagem com media_url e limpar flags de falha
    const { error: updErr } = await admin
      .from('messages_crmecoup')
      .update({
        media_url: pub.publicUrl,
        media_download_failed: false,
        media_download_attempts: currentAttempts + 1,
        media_download_next_retry_at: null,
        error_json: null,
      })
      .eq('id', localMessageId);

    if (updErr) {
      console.error('[wacl-media-fetch] message update error:', updErr);
      // Nao falha — media foi baixada e salva; tentativa de update falhou mas e recuperavel
    }

    console.log('[wacl-media-fetch] success:', localMessageId, '->', pub.publicUrl.slice(0, 80));

    return jsonResponse({
      success: true,
      message_id: localMessageId,
      media_url: pub.publicUrl,
      mime_type: mimeType,
      file_size: arrayBuf.byteLength,
      storage_path: storagePath,
    }, 200, origin);

  } catch (err) {
    console.error('[wacl-media-fetch] fatal error:', err);
    return errorResponse(sanitizeError(err), 500, origin);
  }
});

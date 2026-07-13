/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
/**
 * retry-media-download — cron job (a cada 5 minutos via pg_cron)
 *
 * Fase 68-02: fix critico — canal resolvido via conversation.channel_id (nao org arbitrario),
 * Fila A agora marca attempts/failed em todo branch de falha UazAPI,
 * mensagens > 48h marcadas failed permanente (midia UazAPI expira).
 *
 * Estrategia (duas filas):
 *   Fila A: mensagens sem media_url e sem tentativas (nunca tentadas) — logica original
 *   Fila B: mensagens com media_download_failed=true e next_retry_at <= NOW() — retry agendado
 *
 * Canal whatsapp (UazAPI): download via base_url/message/download (base64)
 * Canal whatsapp_cloud:    dispatch para edge function whatsapp-cloud-media-fetch
 *
 * Limites:
 *   MAX_ATTEMPTS = 5: apos 5 tentativas, vira failed permanente (media_download_next_retry_at=null)
 *   MAX_AGE_HOURS = 48: mensagens mais velhas que 48h sao marcadas failed permanente direto
 *   BACKOFF_MS = 30min entre tentativas
 *
 * Called by pg_cron every 5 minutes OR manually via POST.
 */

// deno-lint-ignore-file no-explicit-any
import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0'
import { verifyJWTOrCron } from '../_shared/auth.ts'
import { getUazToken } from '../_shared/uaz-channel.ts'
import { handleCors, jsonResponse, errorResponse } from '../_shared/cors.ts'

const BATCH_SIZE = 10;
const MAX_AGE_HOURS = 48; // Midia UazAPI expira em ~48h
const MAX_ATTEMPTS = 5;   // Apos 5 tentativas, falha permanente
const BACKOFF_MS = 30 * 60 * 1000; // 30 minutos entre tentativas

/** Marca a mensagem como failed na Fila A: incrementa attempts, seta next_retry_at ou falha permanente */
async function markAttemptFailed(supabaseAdmin: any, msgId: string, currentAttempts: number, reason: string): Promise<void> {
  const newAttempts = (currentAttempts ?? 0) + 1;
  const permanent = newAttempts >= MAX_ATTEMPTS;
  await supabaseAdmin.from('messages_crmecoup').update({
    media_download_attempts: newAttempts,
    media_download_failed: permanent,
    media_download_next_retry_at: permanent ? null : new Date(Date.now() + BACKOFF_MS).toISOString(),
    ...(permanent ? { error_json: { reason, permanent: true, attempts: newAttempts, ts: new Date().toISOString() } } : {}),
  }).eq('id', msgId);
  if (permanent) {
    console.warn(`[retry-media] msg ${msgId} marked permanent failed after ${newAttempts} attempts. reason=${reason}`);
  }
}

serve(async (req) => {
  const corsResp = handleCors(req);
  if (corsResp) return corsResp;
  const origin = req.headers.get('origin');

  const auth = await verifyJWTOrCron(req);
  if (auth.error || !auth.supabaseAdmin) return errorResponse(auth.error, 401, origin);

  const supabaseAdmin = auth.supabaseAdmin;
  // deno check: auth.supabaseAdmin e tipado como possivelmente null;
  // apos o guard de auth.error acima esta sempre setado. Guard defensivo.
  if (!supabaseAdmin) return new Response(JSON.stringify({ error: "auth: missing admin client" }), { status: 500, headers: { "Content-Type": "application/json" } });

  try {
    const cutoff = new Date(Date.now() - MAX_AGE_HOURS * 60 * 60 * 1000).toISOString();
    const now = new Date().toISOString();

    // Passo 0: marcar backlog > 48h como failed permanente (midia expirada, irrecuperavel)
    const { count: expiredCount } = await supabaseAdmin
      .from('messages_crmecoup')
      .update({
        media_download_failed: true,
        media_download_next_retry_at: null,
        error_json: { reason: 'media_expired_48h', permanent: true, ts: new Date().toISOString() },
      }, { count: 'exact' })
      .not('media_type', 'is', null)
      .neq('media_type', '')
      .eq('direction', 'in')
      .or('media_url.is.null,media_url.eq.')
      .or('media_download_failed.is.null,media_download_failed.eq.false')
      .lt('created_at', cutoff);

    if (expiredCount && expiredCount > 0) {
      console.log(`🗑️ Marked ${expiredCount} expired messages (>48h) as permanent failed`);
    }

    // Fila A: nunca tentadas (media_url null, media_download_failed null/false, dentro de 48h)
    const { data: freshMessages, error: freshError } = await supabaseAdmin
      .from('messages_crmecoup')
      .select('id, media_type, provider_message_id, conversation_id, org_id, created_at, metadata_json, media_download_attempts')
      .not('media_type', 'is', null)
      .neq('media_type', '')
      .eq('direction', 'in')
      .or('media_url.is.null,media_url.eq.')
      .or('media_download_failed.is.null,media_download_failed.eq.false')
      .gte('created_at', cutoff)
      .order('created_at', { ascending: false })
      .limit(BATCH_SIZE);

    if (freshError) {
      console.error('❌ Error fetching fresh messages:', freshError);
      return errorResponse(freshError.message, 500, origin);
    }

    // Fila B: marcadas como failed mas com next_retry_at <= NOW (retry agendado)
    const { data: retryMessages, error: retryError } = await supabaseAdmin
      .from('messages_crmecoup')
      .select('id, media_type, provider_message_id, conversation_id, org_id, created_at, metadata_json, media_download_attempts')
      .not('media_type', 'is', null)
      .neq('media_type', '')
      .eq('direction', 'in')
      .eq('media_download_failed', true)
      .not('media_download_next_retry_at', 'is', null)
      .lte('media_download_next_retry_at', now)
      .gte('created_at', cutoff)
      .order('media_download_next_retry_at', { ascending: true })
      .limit(BATCH_SIZE);

    if (retryError) {
      console.error('❌ Error fetching retry messages:', retryError);
      // Nao falha todo o cron por causa da fila B
    }

    // Dedup por id (caso uma mensagem apareca nas duas filas)
    const seenIds = new Set<string>();
    const messages: typeof freshMessages = [];
    for (const m of [...(freshMessages || []), ...(retryMessages || [])]) {
      if (!seenIds.has(m.id)) {
        seenIds.add(m.id);
        messages.push(m);
      }
    }

    if (!messages || messages.length === 0) {
      return jsonResponse({ success: true, processed: 0, expired_marked: expiredCount ?? 0, message: 'No messages with missing media' }, 200, origin);
    }

    console.log(`📥 Found ${messages.length} messages with missing media, processing...`);

    const results: Array<{ id: string; status: string; channel_type?: string; error?: string }> = [];

    for (const msg of messages) {
      const currentAttempts = (msg.media_download_attempts as number) ?? 0;

      try {
        // ---- Fase 68-02: resolver canal via conversation.channel_id (nao org arbitrario) ----
        const { data: conv } = await supabaseAdmin
          .from('conversations_crmecoup')
          .select('channel_id, channels_crmecoup(id, type, config_json, is_active)')
          .eq('id', msg.conversation_id)
          .maybeSingle();

        let channel = (conv as any)?.channels_crmecoup ?? null;

        // Fallback: buscar qualquer canal whatsapp da org (compatibilidade com mensagens antigas sem conversation_id)
        if (!channel && msg.org_id) {
          console.warn(`[retry-media] msg ${msg.id}: no channel via conversation, falling back to org lookup`);
          const { data: fallbackChannel } = await supabaseAdmin
            .from('channels_crmecoup')
            .select('id, type, config_json, is_active')
            .eq('org_id', msg.org_id)
            .in('type', ['whatsapp', 'whatsapp_cloud'])
            .limit(1)
            .maybeSingle();
          channel = fallbackChannel;
        }

        if (!channel) {
          results.push({ id: msg.id, status: 'skipped', error: 'No channel found' });
          await markAttemptFailed(supabaseAdmin, msg.id, currentAttempts, 'no_channel_found');
          continue;
        }

        // Pular canal inativo
        if (channel.is_active === false) {
          results.push({ id: msg.id, status: 'skipped', channel_type: channel.type, error: 'Channel inactive' });
          await markAttemptFailed(supabaseAdmin, msg.id, currentAttempts, 'channel_inactive');
          continue;
        }

        // ---- Despacha por tipo de canal ----

        if (channel.type === 'whatsapp_cloud') {
          // Canal WhatsApp Cloud API (Meta) — delegar para whatsapp-cloud-media-fetch
          const meta = msg.metadata_json as any;
          const mediaId = meta?.media_id;

          if (!mediaId) {
            console.warn('[retry-media] whatsapp_cloud message has no media_id in metadata_json:', msg.id);
            // Marcar falha permanente — sem media_id nao tem como recuperar
            await supabaseAdmin
              .from('messages_crmecoup')
              .update({
                media_download_failed: true,
                media_download_next_retry_at: null,
                error_json: { reason: 'no_media_id_in_metadata', permanent: true, timestamp: new Date().toISOString() },
              })
              .eq('id', msg.id);
            results.push({ id: msg.id, status: 'failed_permanent', channel_type: 'whatsapp_cloud', error: 'no_media_id' });
            continue;
          }

          console.log(`📡 Dispatching whatsapp_cloud media fetch for ${msg.id} (media_id: ${mediaId})`);

          const { error: invokeErr } = await supabaseAdmin.functions.invoke('whatsapp-cloud-media-fetch', {
            body: {
              channel_id: channel.id,
              message_id: msg.provider_message_id, // wamid
              media_id: mediaId,
              mime_type: meta?.mime_type,
            },
          });

          if (invokeErr) {
            console.error('[retry-media] invoke whatsapp-cloud-media-fetch error:', invokeErr);
            await markAttemptFailed(supabaseAdmin, msg.id, currentAttempts, `wacl_invoke_error: ${invokeErr.message}`);
            results.push({ id: msg.id, status: 'failed', channel_type: 'whatsapp_cloud', error: invokeErr.message });
          } else {
            results.push({ id: msg.id, status: 'dispatched', channel_type: 'whatsapp_cloud' });
          }
          continue;
        }

        // ---- Canal whatsapp (UazAPI) ----

        if (channel.type === 'whatsapp') {
          // Fase 82-03: presenca de credencial tolerante (token plaintext OU token_encrypted
          // cifrado). Sem isto, pos-purge do plaintext o retry de midia pararia silenciosamente.
          const hasCred = channel?.config_json?.token || channel?.config_json?.token_encrypted;
          if (!hasCred || !channel?.config_json?.base_url) {
            await markAttemptFailed(supabaseAdmin, msg.id, currentAttempts, 'no_channel_config_token');
            results.push({ id: msg.id, status: 'skipped', channel_type: 'whatsapp', error: 'No channel config' });
            continue;
          }

          const { base_url } = channel.config_json;
          const token = await getUazToken(channel); // Fase 82-01: tolerante token_encrypted/legado

          // Extrair ID limpo da mensagem (remove prefixo 'instance:')
          let cleanMessageId = msg.provider_message_id;
          if (cleanMessageId?.includes(':')) {
            cleanMessageId = cleanMessageId.split(':')[1];
          }

          if (!cleanMessageId) {
            await markAttemptFailed(supabaseAdmin, msg.id, currentAttempts, 'no_provider_message_id');
            results.push({ id: msg.id, status: 'skipped', channel_type: 'whatsapp', error: 'No provider_message_id' });
            continue;
          }

          console.log(`📡 Retrying UazAPI download for ${msg.id} (${msg.media_type}), attempt=${currentAttempts + 1}/${MAX_ATTEMPTS}...`);

          let response: Response;
          try {
            response = await fetch(`${base_url}/message/download`, {
              method: 'POST',
              headers: {
                'Accept': 'application/json',
                'Content-Type': 'application/json',
                'token': token,
              },
              body: JSON.stringify({
                id: cleanMessageId,
                return_base64: true,
                generate_mp3: false,
                return_link: false,
                transcribe: false,
              }),
            });
          } catch (fetchErr) {
            const errMsg = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
            await markAttemptFailed(supabaseAdmin, msg.id, currentAttempts, `fetch_error: ${errMsg}`);
            results.push({ id: msg.id, status: 'failed', channel_type: 'whatsapp', error: errMsg });
            continue;
          }

          if (!response.ok) {
            const errText = await response.text();
            const errMsg = `${response.status}: ${errText.slice(0, 100)}`;
            await markAttemptFailed(supabaseAdmin, msg.id, currentAttempts, `http_error: ${errMsg}`);
            results.push({ id: msg.id, status: 'failed', channel_type: 'whatsapp', error: errMsg });
            continue;
          }

          const result = await response.json();

          // Extrair dados da media (base64 ou URL direta)
          const mediaData = result.data || result.base64 || result.base64Data || result.media || result.file;
          const directUrl = result.fileURL || result.url || result.mediaUrl || result.downloadUrl || result.link;

          let mediaUrl: string | null = null;

          if (mediaData && typeof mediaData === 'string' && mediaData.length > 100) {
            // Upload base64 para Supabase Storage
            const mimeMap: Record<string, string> = {
              image: 'image/jpeg',
              video: 'video/mp4',
              audio: 'audio/ogg',
              document: 'application/pdf',
              sticker: 'image/webp',
            };
            const mimetype = result.mimetype || mimeMap[msg.media_type] || 'application/octet-stream';
            const ext = mimetype.split('/')[1]?.split(';')[0] || 'bin';
            const fileName = `retry-${msg.id}.${ext}`;

            // Decodifica base64
            const binaryStr = atob(mediaData);
            const bytes = new Uint8Array(binaryStr.length);
            for (let i = 0; i < binaryStr.length; i++) {
              bytes[i] = binaryStr.charCodeAt(i);
            }

            const { error: uploadError } = await supabaseAdmin.storage
              .from('media-files')
              .upload(fileName, bytes, {
                contentType: mimetype,
                upsert: true,
              });

            if (uploadError) {
              await markAttemptFailed(supabaseAdmin, msg.id, currentAttempts, `upload_error: ${uploadError.message}`);
              results.push({ id: msg.id, status: 'failed', channel_type: 'whatsapp', error: `Upload: ${uploadError.message}` });
              continue;
            }

            const { data: urlData } = supabaseAdmin.storage
              .from('media-files')
              .getPublicUrl(fileName);

            mediaUrl = urlData.publicUrl;
          } else if (directUrl) {
            mediaUrl = directUrl;
          }

          if (!mediaUrl) {
            await markAttemptFailed(supabaseAdmin, msg.id, currentAttempts, 'no_media_data_in_response');
            results.push({ id: msg.id, status: 'failed', channel_type: 'whatsapp', error: 'No media data in response' });
            continue;
          }

          // Atualizar mensagem com media_url (sucesso: reset attempts e failed)
          const { error: updateError } = await supabaseAdmin
            .from('messages_crmecoup')
            .update({
              media_url: mediaUrl,
              media_download_failed: false,
              media_download_next_retry_at: null,
              media_download_attempts: currentAttempts + 1,
            })
            .eq('id', msg.id);

          if (updateError) {
            await markAttemptFailed(supabaseAdmin, msg.id, currentAttempts, `db_update_error: ${updateError.message}`);
            results.push({ id: msg.id, status: 'failed', channel_type: 'whatsapp', error: `Update: ${updateError.message}` });
            continue;
          }

          console.log(`✅ Recovered media for ${msg.id}: ${mediaUrl.slice(0, 80)}...`);
          results.push({ id: msg.id, status: 'recovered', channel_type: 'whatsapp' });
          continue;
        }

        // Canal desconhecido
        await markAttemptFailed(supabaseAdmin, msg.id, currentAttempts, `unknown_channel_type: ${channel.type}`);
        results.push({ id: msg.id, status: 'skipped', error: `Unknown channel type: ${channel.type}` });

      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        await markAttemptFailed(supabaseAdmin, msg.id, currentAttempts, `exception: ${errMsg}`).catch(() => {});
        results.push({ id: msg.id, status: 'failed', error: errMsg });
      }
    }

    const recovered = results.filter(r => r.status === 'recovered').length;
    const dispatched = results.filter(r => r.status === 'dispatched').length;
    const failed = results.filter(r => r.status === 'failed' || r.status === 'failed_permanent').length;
    const skipped = results.filter(r => r.status === 'skipped').length;

    console.log(`📊 Retry results: ${recovered} recovered, ${dispatched} dispatched (wacl), ${failed} failed, ${skipped} skipped, ${expiredCount ?? 0} expired_marked`);

    return jsonResponse({
      success: true,
      processed: messages.length,
      recovered,
      dispatched,
      failed,
      skipped,
      expired_marked: expiredCount ?? 0,
      results,
    }, 200, origin);

  } catch (err) {
    console.error('❌ retry-media-download error:', err);
    return errorResponse(err instanceof Error ? err.message : 'Internal error', 500, origin);
  }
})

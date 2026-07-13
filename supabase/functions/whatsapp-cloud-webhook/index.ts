/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
// supabase/functions/whatsapp-cloud-webhook/index.ts
// deno-lint-ignore-file no-explicit-any
//
// Webhook receptor para WhatsApp Cloud API (Meta).
// Handlers reais implementados em 31-02b (substituem stubs de 31-02).

import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { getCorsHeaders } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { createRateLimiter, getClientIp, tooManyRequestsResponse } from '../_shared/rate-limiter.ts';
import { tryAutoAssignNewConversation, sendTransitionMessage } from '../_shared/auto-assign.ts';
import { findOrCreateContact, findOrCreateConversation, normalizePhoneNumberBR } from '../_shared/conversation-helpers.ts';
// Fase 104-06a: fonte única de telefone pro opt-out (contatos novos são gravados na forma
// corrigida; normalizePhoneNumberBR fica SÓ nos formatos de conversation_key wacl_*).
import { normalizePhoneNumber, getPhoneVariations } from '../_shared/phone.ts';
import { decryptApiKey } from '../_shared/crypto.ts';

// Rate limit: 240 req/min por IP (Meta pode burstar eventos)
const ipLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 240 });

/**
 * Calcula HMAC-SHA256 hex de rawBody com a chave dada.
 */
async function computeHmacHex(secret: string, rawBody: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const buf = await crypto.subtle.sign('HMAC', key, enc.encode(rawBody));
  return Array.from(new Uint8Array(buf))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Constant-time hex compare. */
function constantTimeEqHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Valida X-Hub-Signature-256.
 *
 * Webhook do Meta assina o body com o app_secret do app dono do webhook.
 * Quando canal foi conectado via Embedded Signup (nosso app), valida com
 * META_APP_SECRET env. Quando canal foi conectado manualmente com app_secret
 * do user, valida com app_secret_encrypted salvo no config_json do canal.
 *
 * Estrategia: parse minimo do body pra extrair waba_id, lookup canal,
 * tentar primeiro com app_secret do canal (se houver), fallback pro env.
 *
 * Fail-closed: rejeita se nenhum secret bate.
 */
async function verifyMetaSignature(
  rawBody: string,
  signatureHeader: string | null,
  admin: any,
): Promise<boolean> {
  if (!signatureHeader) {
    console.error('[wacl-webhook] Missing X-Hub-Signature-256 header');
    return false;
  }
  const match = signatureHeader.match(/^sha256=([a-f0-9]+)$/);
  if (!match) {
    console.error('[wacl-webhook] Invalid X-Hub-Signature-256 format:', signatureHeader);
    return false;
  }
  const expectedHex = match[1];

  // Coleta secrets candidatos: app_secret_encrypted do(s) canal(is) cujo
  // waba_id bate com o payload + META_APP_SECRET env.
  const secrets: string[] = [];

  try {
    const parsed = JSON.parse(rawBody) as { entry?: Array<{ id?: string }> };
    const wabaId = parsed?.entry?.[0]?.id;
    if (wabaId) {
      const { data: channels } = await admin
        .from('channels_crmecoup')
        .select('config_json')
        .eq('type', 'whatsapp_cloud')
        .filter('config_json->>waba_id', 'eq', wabaId);
      for (const c of channels ?? []) {
        const enc = (c.config_json as { app_secret_encrypted?: string })?.app_secret_encrypted;
        if (enc) {
          try {
            secrets.push(await decryptApiKey(enc));
          } catch (e) {
            console.warn('[wacl-webhook] failed to decrypt app_secret for channel:', e instanceof Error ? e.message : String(e));
          }
        }
      }
    }
  } catch (e) {
    console.warn('[wacl-webhook] failed to parse body for waba lookup (continuing with env secret):', e instanceof Error ? e.message : String(e));
  }

  const envSecret = Deno.env.get('META_APP_SECRET');
  if (envSecret) secrets.push(envSecret);

  // App Meta dedicado ao WhatsApp coexistência (fase 95, D1/D2). O caminho
  // per-canal (app_secret_encrypted via waba_id) já cobre canais conectados;
  // este candidato global cobre eventos que chegam antes do canal existir.
  const waEnvSecret = Deno.env.get('META_WA_APP_SECRET');
  if (waEnvSecret) secrets.push(waEnvSecret);

  if (secrets.length === 0) {
    console.error('SECURITY: no app secret available (neither channel nor env) — rejecting');
    return false;
  }

  for (const secret of secrets) {
    const actualHex = await computeHmacHex(secret, rawBody);
    if (constantTimeEqHex(actualHex, expectedHex)) return true;
  }

  console.error(`[wacl-webhook] HMAC signature mismatch — rejecting webhook (tried ${secrets.length} secret(s))`);
  return false;
}

/**
 * Busca canal pelo phone_number_id (campo em config_json).
 * Decisao H: sem fallback — sem match, retorna null.
 */
async function findChannelByPhoneNumberId(admin: any, phoneNumberId: string): Promise<any> {
  if (!phoneNumberId) return null;
  const { data } = await admin
    .from('channels_crmecoup')
    .select('*')
    .eq('type', 'whatsapp_cloud')
    .eq('is_active', true)
    .filter('config_json->>phone_number_id', 'eq', phoneNumberId)
    .limit(1)
    .maybeSingle();
  return data;
}

/**
 * Busca canal pelo waba_id (fallback para eventos sem phone_number_id,
 * ex: message_template_status_update, phone_quality_update).
 */
async function findChannelByWabaId(admin: any, wabaId: string): Promise<any> {
  if (!wabaId) return null;
  const { data } = await admin
    .from('channels_crmecoup')
    .select('*')
    .eq('type', 'whatsapp_cloud')
    .filter('config_json->>waba_id', 'eq', wabaId)
    .limit(1)
    .maybeSingle();
  return data;
}

/**
 * Persiste evento em whatsapp_cloud_webhook_events_crmecoup.
 * UNIQUE(channel_id, event_id, event_type) garante idempotencia:
 * se o evento ja foi recebido, retorna { duplicate: true }.
 */
async function persistEvent(
  admin: any,
  channelId: string,
  eventId: string,
  eventType: string,
  payload: unknown
): Promise<{ duplicate: boolean; recordId: string | null }> {
  const { data, error } = await admin
    .from('whatsapp_cloud_webhook_events_crmecoup')
    .insert({ channel_id: channelId, event_id: eventId, event_type: eventType, raw_payload: payload })
    .select('id')
    .maybeSingle();
  if (error) {
    // 23505 = unique_violation (evento duplicado — idempotencia)
    if ((error as any).code === '23505') {
      console.log('[wacl-webhook] duplicate event, skipping:', eventId, eventType);
      return { duplicate: true, recordId: null };
    }
    console.error('[wacl-webhook] persistEvent error:', error);
    return { duplicate: false, recordId: null };
  }
  return { duplicate: false, recordId: data?.id ?? null };
}

/**
 * Marca evento como processado (ou falhou) na tabela de eventos.
 */
async function markEventProcessed(admin: any, eventRecordId: string | null, errorMsg?: string): Promise<void> {
  if (!eventRecordId) return;
  await admin
    .from('whatsapp_cloud_webhook_events_crmecoup')
    .update({
      processed: !errorMsg,
      processed_at: new Date().toISOString(),
      error: errorMsg ?? null,
      retry_count: errorMsg ? 1 : 0,
    })
    .eq('id', eventRecordId);
}

// ---------------------------------------------------------------------------
// handleOutsideHoursAutoReply
// Replicado de instagram-webhook: envia resposta automatica fora do horario
// comercial, uma vez por dia por conversa.
// ---------------------------------------------------------------------------

async function handleOutsideHoursAutoReply(
  admin: any,
  orgId: string,
  conversationId: string,
  channelId: string
): Promise<void> {
  try {
    const { data: org } = await admin
      .from('organizations_crmecoup')
      .select('business_hours_config')
      .eq('id', orgId)
      .single();
    const cfg = org?.business_hours_config as any;
    if (!cfg || cfg.outside_hours_action !== 'send_auto_message' || !cfg.outside_hours_message) return;

    const { data: within } = await admin.rpc('is_within_business_hours', { p_org_id: orgId });
    if (within === true) return;

    const tz = cfg.timezone || 'America/Sao_Paulo';
    const { data: conv } = await admin
      .from('conversations_crmecoup')
      .select('outside_hours_replied_at, contact_id')
      .eq('id', conversationId)
      .single();

    const todayLocal = new Date().toLocaleDateString('en-CA', { timeZone: tz });
    const lastRepliedLocal = conv?.outside_hours_replied_at
      ? new Date(conv.outside_hours_replied_at).toLocaleDateString('en-CA', { timeZone: tz })
      : null;
    if (lastRepliedLocal === todayLocal) return;

    const { data: contact } = await admin
      .from('contacts_crmecoup')
      .select('phone')
      .eq('id', conv?.contact_id)
      .single();
    if (!contact?.phone) return;

    const { error: sendErr } = await admin.functions.invoke('whatsapp-cloud-send', {
      body: {
        channel_id: channelId,
        to: contact.phone,
        type: 'text',
        body: cfg.outside_hours_message,
      },
    });
    if (sendErr) {
      console.error('[wacl outside-hours] send err:', sendErr);
      return;
    }
    await admin
      .from('conversations_crmecoup')
      .update({ outside_hours_replied_at: new Date().toISOString() })
      .eq('id', conversationId);
  } catch (e) {
    console.error('[wacl outside-hours] err:', e);
  }
}

// ---------------------------------------------------------------------------
// Handlers reais (substituem stubs de 31-02)
// ---------------------------------------------------------------------------

/**
 * Processa mensagem inbound (texto, imagem, audio, video, documento, sticker,
 * location, interactive, button, reaction, order, system).
 */
async function handleInboundMessage(
  admin: any,
  channel: any,
  msg: any,
  contacts: any[]
): Promise<void> {
  const from: string = msg.from;
  const wamid: string = msg.id;
  const tsMs = (parseInt(msg.timestamp) || Math.floor(Date.now() / 1000)) * 1000;
  const profileName: string | null = contacts?.[0]?.profile?.name || null;

  const { contact } = await findOrCreateContact(admin, channel.org_id, from, profileName);
  const { conversation, wasCreated: convCreated } = await findOrCreateConversation(
    admin,
    channel.org_id,
    channel.id,
    contact.id,
    `wacl_${normalizePhoneNumberBR(from)}_${channel.config_json?.phone_number_id || channel.id}`
  );

  const type: string = msg.type;
  let body = '';
  let mediaType: string | null = null;
  const mediaUrl: string | null = null;
  const metadata: Record<string, any> = { wacl_type: type };

  switch (type) {
    case 'text':
      body = msg.text?.body || '';
      break;

    case 'image':
    case 'video':
    case 'audio':
    case 'document':
    case 'sticker': {
      mediaType = type;
      const mediaObj = msg[type] || {};
      metadata.media_id = mediaObj.id;
      metadata.mime_type = mediaObj.mime_type;
      metadata.sha256 = mediaObj.sha256;
      if (type === 'document') metadata.filename = mediaObj.filename;
      body = mediaObj.caption || '';
      break;
    }

    case 'location':
      body = (`📍 ${msg.location?.name || ''} ${msg.location?.address || ''}`).trim() || '📍 Localizacao';
      metadata.location = msg.location;
      break;

    case 'interactive': {
      const inter = msg.interactive;
      if (inter?.type === 'button_reply') {
        body = `[botao] ${inter.button_reply?.title || inter.button_reply?.id || ''}`;
      } else if (inter?.type === 'list_reply') {
        body = `[lista] ${inter.list_reply?.title || inter.list_reply?.id || ''}`;
      } else {
        body = '[interactive]';
      }
      metadata.interactive = inter;
      break;
    }

    case 'button':
      body = `[botao] ${msg.button?.text || ''}`;
      metadata.button = msg.button;
      break;

    case 'reaction': {
      // NAO cria mensagem: atualiza array reactions na mensagem alvo
      const targetWamid: string | undefined = msg.reaction?.message_id;
      const emoji: string | undefined = msg.reaction?.emoji;
      if (targetWamid) {
        const { data: target } = await admin
          .from('messages_crmecoup')
          .select('id, metadata_json')
          .eq('provider_message_id', targetWamid)
          .eq('org_id', channel.org_id)
          .maybeSingle();
        if (target) {
          const meta = (target.metadata_json || {}) as any;
          const reactions = Array.isArray(meta.reactions) ? meta.reactions : [];
          if (emoji) {
            reactions.push({ from, emoji, timestamp: tsMs });
          } else {
            const idx = reactions.findIndex((r: any) => r.from === from);
            if (idx >= 0) reactions.splice(idx, 1);
          }
          await admin
            .from('messages_crmecoup')
            .update({ metadata_json: { ...meta, reactions } })
            .eq('id', target.id);
        }
      }
      return; // Reaction nao cria mensagem nova — saida antecipada
    }

    case 'order':
      body = '[pedido]';
      metadata.order = msg.order;
      break;

    case 'system':
      body = `[sistema] ${msg.system?.body || ''}`;
      metadata.system = msg.system;
      break;

    default:
      body = `[${type}]`;
      metadata.unknown = msg;
  }

  // Inserir mensagem
  const { error: msgErr } = await admin.from('messages_crmecoup').insert({
    org_id: channel.org_id,
    conversation_id: conversation.id,
    contact_id: contact.id,
    direction: 'in',
    body,
    media_url: mediaUrl,
    media_type: mediaType,
    provider_message_id: wamid,
    status: 'delivered',
    metadata_json: metadata,
    created_at: new Date(tsMs).toISOString(),
  });
  if (msgErr) throw msgErr;

  // Atualizar timestamp da conversa
  await admin
    .from('conversations_crmecoup')
    .update({ last_message_at: new Date(tsMs).toISOString() })
    .eq('id', conversation.id);

  // Disparar fetch de midia assincronamente (31-05 implementa a funcao)
  if (metadata.media_id && mediaType) {
    admin.functions.invoke('whatsapp-cloud-media-fetch', {
      body: {
        channel_id: channel.id,
        message_id: wamid,
        media_id: metadata.media_id,
        mime_type: metadata.mime_type,
      },
    }).catch((e: unknown) => console.warn('[wacl] media fetch invoke err:', e));
  }

  // Auto-reply fora de horario comercial (uma vez por dia por conversa)
  await handleOutsideHoursAutoReply(admin, channel.org_id, conversation.id, channel.id);

  // Auto-assign para conversas novas (sem IA)
  if (convCreated) {
    const assignedUserId = await tryAutoAssignNewConversation(
      admin,
      channel.org_id,
      conversation.id,
      'whatsapp_cloud',
      true
    );
    if (assignedUserId) {
      await sendTransitionMessage(admin, channel.org_id, conversation.id, 'whatsapp_cloud', assignedUserId);
    }
  }

  // --- Fase 100-03 (AI-01): ai_question resume (port fiel de uazapi-webhook:1207-1344) ---
  // Antes de disparar a automacao new_message normal, checa se existe execucao pausada
  // aguardando resposta deste contato. Se houver, retoma em vez de disparar nova.
  try {
    const { data: pending, error: pendingErr } = await admin
      .from('automation_executions_crmecoup')
      .select('id, automation_id, awaiting_answer_node_id, context_snapshot')
      .eq('awaiting_contact_id', contact.id)
      .eq('status', 'paused')
      .not('awaiting_answer_node_id', 'is', null)
      .order('paused_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (pendingErr) {
      console.warn('[wacl] ⚠️ ai_question lookup error (non-fatal):', pendingErr.message);
    }

    if (pending) {
      // Fase 104 (guard de conversa): pula o resume se o snapshot pausado pertence a
      // uma conversa diferente da inbound atual (contact pode ter >1 conversa/canal).
      // ai_question/wait_until_time nao gravam conversation no snapshot — guard so
      // dispara pro no conversation (unico que grava).
      const snapConvId = pending.context_snapshot?.conversation?.id;
      const inboundConvId = conversation?.id;
      if (snapConvId && inboundConvId && snapConvId !== inboundConvId) {
        console.log('[wacl] ⏭️ Resume guard: conversa do snapshot diverge da inbound, pulando resume:', {
          executionId: pending.id,
          snapConvId,
          inboundConvId,
        });
      } else {
      console.log('[wacl] 🔁 Found paused execution awaiting answer:', {
        executionId: pending.id,
        awaitingNodeId: pending.awaiting_answer_node_id,
      });

      // Buscar config do no pra saber extract_fields
      const { data: nodeRow } = await admin
        .from('automation_nodes_crmecoup')
        .select('config')
        .eq('id', pending.awaiting_answer_node_id)
        .single();

      const extractFields: string[] = Array.isArray(nodeRow?.config?.extract_fields)
        ? nodeRow.config.extract_fields
        : [];

      let extracted: Record<string, any> = { raw_answer: body };

      if (extractFields.length > 0 && body) {
        try {
          // Fase 68-03 AUTOMACOES-26: usar provider/modelo da config ativa da org
          // em vez de hardcodar 'openai'+'gpt-4o-mini'.
          const { data: aiCfg } = await admin
            .from('ai_configurations_crmecoup')
            .select('provider, model_name')
            .eq('org_id', channel.org_id)
            .eq('is_active', true)
            .limit(1)
            .maybeSingle();

          if (!aiCfg) {
            console.warn('[wacl] ⚠️ ai_question: nenhuma ai_configuration ativa para org', channel.org_id, '— usando fallback openai/gpt-4o-mini');
          }

          const aiProvider = aiCfg?.provider ?? 'openai';
          const aiModel = aiProvider === 'openai' ? 'gpt-4o-mini' : (aiCfg?.model_name ?? 'gpt-4o-mini');

          const prompt = `Da mensagem do usuário, extraia os seguintes campos como JSON: ${extractFields.join(', ')}.\nMensagem: "${body}"\nResponda APENAS com JSON válido.`;
          const { data: ai, error: aiErr } = await admin.functions.invoke('ai-chat-completion', {
            body: {
              org_id: channel.org_id,
              provider: aiProvider,
              model: aiModel,
              messages: [{ role: 'user', content: prompt }],
              max_tokens: 200,
              temperature: 0.1,
              response_format: { type: 'json_object' },
            },
          });
          if (aiErr) {
            console.warn('[wacl] ⚠️ ai-chat-completion error during extraction:', aiErr.message);
          } else {
            try {
              const raw = ai?.response ?? ai?.content ?? ai?.message ?? '{}';
              extracted = { ...extracted, ...JSON.parse(typeof raw === 'string' ? raw : JSON.stringify(raw)) };
            } catch (parseErr) {
              console.warn('[wacl] ⚠️ Failed to parse extraction JSON:', parseErr);
            }
          }
        } catch (extractErr) {
          console.warn('[wacl] ⚠️ Extraction step failed (non-fatal):', extractErr);
        }
      }

      // Restaurar context_snapshot e mesclar campos extraidos
      const ctx: any = pending.context_snapshot || {};
      ctx.variables = { ...(ctx.variables || {}), ...extracted };

      // Fase 28-01: claim atomico via UPDATE condicional.
      // So invoca o executor se ESTA chamada conseguiu virar
      // o status de paused → running. Se outra chamada (cron de
      // timeout, ou outro webhook concorrente) ja pegou, o
      // .eq('status', 'paused') filtra zero linhas e a gente
      // aborta sem disparar invoke duplicado.
      const { data: claimed, error: claimErr } = await admin
        .from('automation_executions_crmecoup')
        .update({
          status: 'running',
          awaiting_answer_node_id: null,
          awaiting_contact_id: null,
          resume_at: null,
        })
        .eq('id', pending.id)
        .eq('status', 'paused')
        .select('id')
        .maybeSingle();

      if (claimErr) {
        console.error('[wacl] ❌ Error claiming paused execution:', claimErr);
      } else if (!claimed) {
        console.log('[wacl] 🔒 Resume claim lost (another worker picked it):', pending.id);
      } else {
        // Fase 104: correlacao de clique — Cloud da metadata estruturada (button_reply/
        // list_reply); fallback pro tipo legado 'button' (sem id, so texto).
        const interactiveReply = metadata.interactive?.button_reply ?? metadata.interactive?.list_reply;
        // Fase 107-02c: clique em botão de TEMPLATE (tipo legado 'button') carrega o payload
        // que NÓS enviamos (btn_id via values.buttons do executor). Vira interactive_id pro
        // matchConversationButton casar por id (antes: id null, caía pra título/texto).
        const templateButtonPayload: string | null =
          metadata.button && typeof msg.button?.payload === 'string' && msg.button.payload ? msg.button.payload : null;
        const interactiveId: string | null = interactiveReply?.id ?? templateButtonPayload;
        const interactiveTitle: string | null = interactiveReply?.title ?? (metadata.button ? (msg.button?.text ?? null) : null);
        // Disparar executor com resume_from_node_id
        const { error: invokeErr } = await admin.functions.invoke('automation-executor', {
          body: {
            automation_id: pending.automation_id,
            execution_id: pending.id,
            org_id: channel.org_id,
            trigger_data: {
              resume_from_node_id: pending.awaiting_answer_node_id,
              answer_received: true,
              raw_answer: body,
              interactive_id: interactiveId,
              interactive_title: interactiveTitle,
            },
            context: ctx,
          },
        });

        if (invokeErr) {
          console.error('[wacl] ❌ Error invoking automation-executor for resume:', invokeErr);
        } else {
          console.log('[wacl] ✅ Automation execution resumed from ai_question:', pending.id);
        }
      }
      }
    }
  } catch (resumeErr) {
    // Nao quebra fluxo normal de mensagem se algo falhar no resume.
    console.error('[wacl] ⚠️ ai_question resume block failed (non-fatal):', resumeErr);
  }
  // --- fim ai_question resume (AI-01) ---

  // Disparar automation-executor assincronamente
  admin.functions.invoke('automation-executor', {
    body: {
      org_id: channel.org_id,
      trigger_type: 'new_message',
      trigger_data: {
        conversation_id: conversation.id,
        message_id: wamid,
        contact_id: contact.id,
        channel_id: channel.id,
        channel_type: 'whatsapp_cloud',
        body,
        media_type: mediaType,
      },
    },
  }).catch((e: unknown) => console.warn('[wacl] automation invoke err:', e));
}

/**
 * Extrai body/mídia de um message echo (coexistência). Espelha o switch de
 * tipos do handleInboundMessage, sem os tipos que não geram mensagem nova
 * (reaction/edit/revoke são tratados antes, no handleMessageEcho).
 */
function extractEchoContent(msg: any): { body: string; mediaType: string | null; metadata: Record<string, any> } {
  const type: string = msg.type;
  let body = '';
  let mediaType: string | null = null;
  const metadata: Record<string, any> = { wacl_type: type };

  switch (type) {
    case 'text':
      body = msg.text?.body || '';
      break;
    case 'image':
    case 'video':
    case 'audio':
    case 'document':
    case 'sticker': {
      mediaType = type;
      const mediaObj = msg[type] || {};
      metadata.media_id = mediaObj.id;
      metadata.mime_type = mediaObj.mime_type;
      metadata.sha256 = mediaObj.sha256;
      if (type === 'document') metadata.filename = mediaObj.filename;
      body = mediaObj.caption || '';
      break;
    }
    case 'location':
      body = (`📍 ${msg.location?.name || ''} ${msg.location?.address || ''}`).trim() || '📍 Localizacao';
      metadata.location = msg.location;
      break;
    case 'interactive': {
      const inter = msg.interactive;
      if (inter?.type === 'button_reply') {
        body = `[botao] ${inter.button_reply?.title || inter.button_reply?.id || ''}`;
      } else if (inter?.type === 'list_reply') {
        body = `[lista] ${inter.list_reply?.title || inter.list_reply?.id || ''}`;
      } else {
        body = '[interactive]';
      }
      metadata.interactive = inter;
      break;
    }
    case 'button':
      body = `[botao] ${msg.button?.text || ''}`;
      metadata.button = msg.button;
      break;
    case 'order':
      body = '[pedido]';
      metadata.order = msg.order;
      break;
    case 'system':
      body = `[sistema] ${msg.system?.body || ''}`;
      metadata.system = msg.system;
      break;
    default:
      body = `[${type}]`;
      metadata.unknown = msg;
  }
  return { body, mediaType, metadata };
}

/**
 * Processa echo de mensagem enviada pelo WhatsApp Business App do cliente
 * (coexistência, fase 95 D9). O cliente final está em msg.to (msg.from é o
 * número do negócio). Cria mensagem direction 'out' na MESMA conversa do
 * inbound. NÃO dispara automação, auto-reply nem auto-assign: echo é resposta
 * humana pelo celular (mesma semântica de pausa de IA da resposta manual do
 * painel, ou seja, mensagem out sem metadata_json.automation_sent).
 */
async function handleMessageEcho(admin: any, channel: any, msg: any): Promise<void> {
  const to: string = msg.to;
  const wamid: string = msg.id;
  const tsMs = (parseInt(msg.timestamp) || Math.floor(Date.now() / 1000)) * 1000;
  const type: string = msg.type;

  if (!to || !wamid) {
    console.warn('[wacl-webhook] echo sem to/wamid, ignorando:', { to, wamid, type });
    return;
  }

  // Tipos que não geram mensagem nova. edit/revoke: evento já persistido
  // pelo roteador; tratamento fino fica para fase futura. reaction do
  // negócio: fora de escopo desta fase.
  if (type === 'reaction' || type === 'edit' || type === 'revoke') {
    console.log(`[wacl-webhook] echo type=${type} persistido sem criar mensagem`);
    return;
  }

  // Dedupe por wamid: o whatsapp-cloud-send grava provider_message_id ao
  // enviar pelo painel/API; o echo do mesmo envio (ou redelivery do Meta)
  // não pode duplicar a mensagem.
  const { data: existing } = await admin
    .from('messages_crmecoup')
    .select('id')
    .eq('provider_message_id', wamid)
    .eq('org_id', channel.org_id)
    .maybeSingle();
  if (existing) {
    console.log('[wacl-webhook] echo wamid já existe como mensagem, skip:', wamid);
    return;
  }

  // MESMA conversation_key do inbound do mesmo cliente (inbound usa msg.from,
  // que é o cliente; aqui o cliente é msg.to). normalizePhoneNumberBR aplicado
  // ao mesmo shape de valor garante chave idêntica (gotcha 55-prepend: manter
  // consistência, não consertar aqui).
  const { contact } = await findOrCreateContact(admin, channel.org_id, to, null);
  const { conversation } = await findOrCreateConversation(
    admin,
    channel.org_id,
    channel.id,
    contact.id,
    `wacl_${normalizePhoneNumberBR(to)}_${channel.config_json?.phone_number_id || channel.id}`
  );

  const { body, mediaType, metadata } = extractEchoContent(msg);
  metadata.sent_via = 'coexistence_phone';

  const { error: msgErr } = await admin.from('messages_crmecoup').insert({
    org_id: channel.org_id,
    conversation_id: conversation.id,
    contact_id: contact.id,
    direction: 'out',
    body,
    media_url: null,
    media_type: mediaType,
    provider_message_id: wamid,
    status: 'sent',
    metadata_json: metadata,
    created_at: new Date(tsMs).toISOString(),
  });
  if (msgErr) throw msgErr;

  // Conversa "sobe" no inbox
  await admin
    .from('conversations_crmecoup')
    .update({ last_message_at: new Date(tsMs).toISOString() })
    .eq('id', conversation.id);

  // Mídia do echo baixa pelo mesmo caminho do inbound
  if (metadata.media_id && mediaType) {
    admin.functions.invoke('whatsapp-cloud-media-fetch', {
      body: {
        channel_id: channel.id,
        message_id: wamid,
        media_id: metadata.media_id,
        mime_type: metadata.mime_type,
      },
    }).catch((e: unknown) => console.warn('[wacl] media fetch invoke err (echo):', e));
  }

  // Deliberadamente SEM: handleOutsideHoursAutoReply (negócio responderia a
  // si mesmo), tryAutoAssignNewConversation (echo não tem auth.uid()),
  // automation-executor (IA responderia à mensagem do próprio vendedor,
  // mesmo bug do handover fantasma da Gupshup, PR #345).
}

/**
 * Processa status update de mensagem outbound (sent/delivered/read/failed).
 * Idempotente via wamid — status anterior pode ser qualquer valor.
 */
async function handleStatusUpdate(admin: any, channel: any, st: any): Promise<void> {
  const wamid: string = st.id;
  const status: string = st.status;
  const update: Record<string, any> = { status };

  if (st.pricing) {
    update.provider_pricing = {
      ...st.pricing,
      conversation_meta: st.conversation || null,
    };
  }
  if (st.errors) {
    update.error_json = { meta_errors: st.errors };
  }

  const { data: updated } = await admin
    .from('messages_crmecoup')
    .update(update)
    .eq('provider_message_id', wamid)
    .eq('org_id', channel.org_id)
    .select('id');
  if (!updated || updated.length === 0) {
    // Echo/out ainda não criado (ordem de entrega do Meta) ou mensagem
    // desconhecida: antes se perdia em silêncio (update de 0 rows).
    console.warn(`[wacl-webhook] status ${status} sem mensagem alvo (wamid=${wamid})`);
  }
}

/**
 * Processa atualizacao de status de template (APPROVED/REJECTED/DISABLED/PAUSED/FLAGGED).
 * Sincroniza whatsapp_cloud_templates_crmecoup via (channel_id, name, language).
 */
async function handleTemplateStatusUpdate(admin: any, channel: any, value: any): Promise<void> {
  const statusMap: Record<string, string> = {
    APPROVED: 'APPROVED', REJECTED: 'REJECTED', DISABLED: 'DISABLED',
    PAUSED: 'PAUSED', FLAGGED: 'PAUSED', PENDING: 'PENDING', REINSTATED: 'APPROVED',
  };
  const newStatus = statusMap[value.event] || value.event;

  // rejection_reason composto: reason (enum) + rejection_info humano da Meta (fase 96)
  const parts: string[] = [];
  if (value.reason && value.reason !== 'NONE') parts.push(String(value.reason));
  if (value.rejection_info?.reason) parts.push(String(value.rejection_info.reason));
  if (value.rejection_info?.recommendation) parts.push(`Recomendação: ${value.rejection_info.recommendation}`);
  const rejectionReason = newStatus === 'APPROVED' ? null : (parts.length ? parts.join(' | ') : null);

  const update: Record<string, any> = {
    status: newStatus,
    rejection_reason: rejectionReason,
    last_synced_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  // Recategorização (criação ou pós-aprovação) chega no próprio evento
  if (value.message_template_category) update.category = value.message_template_category;

  const doUpdate = (lang: string) => admin
    .from('whatsapp_cloud_templates_crmecoup')
    .update(update)
    .eq('channel_id', channel.id)
    .eq('name', value.message_template_name)
    .eq('language', lang)
    .select('id');

  let { data: updated } = await doUpdate(value.message_template_language);
  // Doc Meta às vezes manda "en-US"; a tabela guarda "en_US"
  if ((!updated || updated.length === 0) && String(value.message_template_language || '').includes('-')) {
    ({ data: updated } = await doUpdate(String(value.message_template_language).replace('-', '_')));
  }
  if (!updated || updated.length === 0) {
    // Criado fora do sistema e nunca sincronizado (payload não traz components).
    console.warn(`[wacl-webhook] template_status_update sem template local: ${value.message_template_name}/${value.message_template_language} event=${value.event}`);
  }
}

/**
 * Processa atualizacao de qualidade do numero de telefone.
 * Armazena quality_rating e messaging_limit_tier em config_json.
 */
async function handlePhoneQualityUpdate(admin: any, channel: any, value: any): Promise<void> {
  const updates: Record<string, any> = {};
  if (value.current_quality) updates.quality_rating = value.current_quality;
  if (value.current_limit) updates.messaging_limit_tier = value.current_limit;
  if (Object.keys(updates).length === 0) return;

  const newCfg = {
    ...channel.config_json,
    ...updates,
    last_quality_event_at: new Date().toISOString(),
  };
  await admin
    .from('channels_crmecoup')
    .update({ config_json: newCfg })
    .eq('id', channel.id);
}

/**
 * Processa preferencias do usuario (ex: opt-out/opt-in de marketing).
 * Atualiza contacts_crmecoup.attributes_json.optout_meta.
 */
async function handleUserPreferences(admin: any, channel: any, value: any): Promise<void> {
  for (const pref of value.user_preferences || []) {
    if (!pref.wa_id) continue;
    const optOut = pref.detail === 'opt_out';

    // Fase 104-06a: contatos novos são gravados na forma corrigida (sem 9º injetado,
    // internacional preservado), então o match exato pela forma legada deixaria de casar.
    // Busca tolerante: variações da forma corrigida + ponte legada (o que a normalização
    // antiga teria gravado). Opt-out aplica a TODOS os casados (duplicatas legadas inclusas).
    const normalized = normalizePhoneNumber(pref.wa_id);
    const legacy = normalizePhoneNumberBR(pref.wa_id);
    const lookup = [...new Set([
      ...getPhoneVariations(normalized),
      ...(legacy ? [legacy, legacy.substring(2)] : []),
    ])].filter(Boolean);

    const { data: contacts } = await admin
      .from('contacts_crmecoup')
      .select('id, attributes_json')
      .eq('org_id', channel.org_id)
      .in('phone', lookup);

    for (const contact of contacts || []) {
      const attrs = (contact.attributes_json || {}) as any;
      attrs.optout_meta = optOut;
      attrs.optout_meta_at = new Date().toISOString();

      await admin
        .from('contacts_crmecoup')
        .update({ attributes_json: attrs })
        .eq('id', contact.id);
    }
  }
}

// ---------------------------------------------------------------------------
// Servidor principal
// ---------------------------------------------------------------------------

serve(async (req: Request) => {
  const corsH = getCorsHeaders(req.headers.get('origin'));

  // CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsH });
  }

  // -------------------------------------------------------------------------
  // GET: Handshake de verificacao do webhook Meta
  // Meta envia: ?hub.mode=subscribe&hub.verify_token=<token>&hub.challenge=<nonce>
  // Lookup do verify_token em config_json de canais whatsapp_cloud (por canal, nao global)
  // -------------------------------------------------------------------------
  if (req.method === 'GET') {
    const url = new URL(req.url);
    const mode = url.searchParams.get('hub.mode');
    const token = url.searchParams.get('hub.verify_token');
    const challenge = url.searchParams.get('hub.challenge');

    if (mode !== 'subscribe' || !token || !challenge) {
      return new Response('Bad Request', { status: 400 });
    }

    // Fallback global: token configurado no painel Meta do app (registro inicial)
    const globalToken = Deno.env.get('META_WHATSAPP_GLOBAL_VERIFY_TOKEN');
    if (globalToken && token === globalToken) {
      console.log('[wacl-webhook] GET handshake OK (global token)');
      return new Response(challenge, {
        status: 200,
        headers: { 'Content-Type': 'text/plain' },
      });
    }

    const admin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      { auth: { persistSession: false } }
    );

    const { data: channels } = await admin
      .from('channels_crmecoup')
      .select('id')
      .eq('type', 'whatsapp_cloud')
      .filter('config_json->>webhook_verify_token', 'eq', token)
      .limit(1);

    if (channels && channels.length > 0) {
      console.log('[wacl-webhook] GET handshake OK (per-channel token)');
      return new Response(challenge, {
        status: 200,
        headers: { 'Content-Type': 'text/plain' },
      });
    }

    console.error('[wacl-webhook] GET handshake FAILED — token nao bate com canal nem global');
    return new Response('Forbidden', { status: 403 });
  }

  // Somente POST alem do GET
  if (req.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  // Rate limiting por IP
  const ip = getClientIp(req);
  const rl = ipLimiter.check(ip);
  if (!rl.allowed) {
    return tooManyRequestsResponse(rl, corsH);
  }

  // -------------------------------------------------------------------------
  // POST: Recebimento de eventos Meta
  // -------------------------------------------------------------------------
  try {
    // Ler body raw ANTES de qualquer parse (necessario para HMAC)
    const rawBody = await req.text();

    // Admin client e criado antes da verificacao porque verifyMetaSignature
    // precisa buscar app_secret do canal (quando conectado manualmente com
    // app proprio do user).
    const admin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      { auth: { persistSession: false } }
    );

    // Validar assinatura HMAC — rejeita 401 se invalida
    const sigOk = await verifyMetaSignature(rawBody, req.headers.get('x-hub-signature-256'), admin);
    if (!sigOk) {
      return new Response(
        JSON.stringify({ error: 'Invalid signature' }),
        { status: 401, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    const payload = JSON.parse(rawBody);

    // Filtro de objeto: so processa eventos WhatsApp Business Account
    if (payload.object !== 'whatsapp_business_account') {
      console.log('[wacl-webhook] object nao e whatsapp_business_account:', payload.object);
      return new Response('OK', { status: 200 });
    }

    // Iterar entry/changes (estrutura padrao Meta)
    for (const entry of payload.entry || []) {
      for (const change of entry.changes || []) {
        const field: string = change.field;
        const value: any = change.value || {};
        const phoneNumberId: string | undefined = value?.metadata?.phone_number_id;

        // Lookup canal pelo phone_number_id (principal) ou waba_id (fallback para template/quality)
        let channel: any = phoneNumberId
          ? await findChannelByPhoneNumberId(admin, phoneNumberId)
          : null;

        if (!channel && (field === 'message_template_status_update' || field === 'phone_quality_update' || field === 'phone_number_quality_update' || field === 'history' || field === 'smb_app_state_sync')) {
          channel = await findChannelByWabaId(admin, entry.id);
        }

        if (!channel) {
          console.warn('[wacl-webhook] nenhum canal encontrado para evento:', {
            phoneNumberId,
            wabaId: entry.id,
            field,
          });
          // Continua sem processar (nao falha — Meta requer 200)
          continue;
        }

        // Roteamento por field
        if (field === 'messages') {
          // Mensagens inbound
          for (const msg of value.messages || []) {
            const { duplicate, recordId } = await persistEvent(
              admin, channel.id, msg.id, 'message',
              { msg, contacts: value.contacts, metadata: value.metadata }
            );
            if (duplicate) continue;
            try {
              await handleInboundMessage(admin, channel, msg, value.contacts || []);
              await markEventProcessed(admin, recordId);
            } catch (e: any) {
              console.error('[wacl-webhook] handleInboundMessage error:', e);
              await markEventProcessed(admin, recordId, e?.message || String(e));
            }
          }

          // Status updates de mensagens outbound
          for (const st of value.statuses || []) {
            const eid = `${st.id}-${st.status}`;
            const { duplicate, recordId } = await persistEvent(
              admin, channel.id, eid, 'status', st
            );
            if (duplicate) continue;
            try {
              await handleStatusUpdate(admin, channel, st);
              await markEventProcessed(admin, recordId);
            } catch (e: any) {
              console.error('[wacl-webhook] handleStatusUpdate error:', e);
              await markEventProcessed(admin, recordId, e?.message || String(e));
            }
          }
        } else if (field === 'message_template_status_update') {
          const eid = `${value.message_template_id || 'tpl'}-${value.event}-${Date.now()}`;
          const { duplicate, recordId } = await persistEvent(
            admin, channel.id, eid, 'template_status', value
          );
          if (!duplicate) {
            try {
              await handleTemplateStatusUpdate(admin, channel, value);
              await markEventProcessed(admin, recordId);
            } catch (e: any) {
              console.error('[wacl-webhook] handleTemplateStatusUpdate error:', e);
              await markEventProcessed(admin, recordId, e?.message || String(e));
            }
          }
        } else if (field === 'phone_quality_update' || field === 'phone_number_quality_update') {
          const eid = `quality-${phoneNumberId || entry.id}-${Date.now()}`;
          const { duplicate, recordId } = await persistEvent(
            admin, channel.id, eid, 'phone_quality', value
          );
          if (!duplicate) {
            try {
              await handlePhoneQualityUpdate(admin, channel, value);
              await markEventProcessed(admin, recordId);
            } catch (e: any) {
              console.error('[wacl-webhook] handlePhoneQualityUpdate error:', e);
              await markEventProcessed(admin, recordId, e?.message || String(e));
            }
          }
        } else if (field === 'user_preferences') {
          const waId = value.user_preferences?.[0]?.wa_id || phoneNumberId || entry.id;
          const eid = `pref-${waId}-${Date.now()}`;
          const { duplicate, recordId } = await persistEvent(
            admin, channel.id, eid, 'user_preferences', value
          );
          if (!duplicate) {
            try {
              await handleUserPreferences(admin, channel, value);
              await markEventProcessed(admin, recordId);
            } catch (e: any) {
              console.error('[wacl-webhook] handleUserPreferences error:', e);
              await markEventProcessed(admin, recordId, e?.message || String(e));
            }
          }
        } else if (field === 'smb_message_echoes') {
          // Coexistência (fase 95): mensagens enviadas pelo WhatsApp Business App
          // do cliente. Array interno chama message_echoes (sem prefixo smb).
          for (const echo of value.message_echoes || []) {
            const { duplicate, recordId } = await persistEvent(
              admin, channel.id, echo.id, 'message_echo',
              { echo, metadata: value.metadata }
            );
            if (duplicate) continue;
            try {
              await handleMessageEcho(admin, channel, echo);
              await markEventProcessed(admin, recordId);
            } catch (e: any) {
              console.error('[wacl-webhook] handleMessageEcho error:', e);
              await markEventProcessed(admin, recordId, e?.message || String(e));
            }
          }
        } else if (field === 'history') {
          // Coexistência (fase 95, D8): persistência apenas. Import do histórico
          // de até 180 dias na inbox é fase futura. metadata.phase/chunk_order
          // identificam o chunk (idempotência em redelivery).
          const hMeta = value.history?.[0]?.metadata || {};
          const eid = `history-${entry.id}-${hMeta.phase ?? 'p'}-${hMeta.chunk_order ?? 'c'}`;
          const { duplicate, recordId } = await persistEvent(admin, channel.id, eid, 'history', value);
          if (!duplicate) {
            // processed=true: persistir É o tratamento desta fase
            await markEventProcessed(admin, recordId);
            console.log(`[wacl-webhook] history chunk persistido: phase=${hMeta.phase} chunk=${hMeta.chunk_order} progress=${hMeta.progress}`);
          }
        } else if (field === 'smb_app_state_sync') {
          // Coexistência (fase 95, D8): sync de contatos da agenda do celular.
          // Persistência apenas nesta fase.
          const eid = `smbsync-${entry.id}-${Date.now()}`;
          const { duplicate, recordId } = await persistEvent(admin, channel.id, eid, 'smb_app_state_sync', value);
          if (!duplicate) await markEventProcessed(admin, recordId);
        } else {
          // Field desconhecido: persistir pra debug (fase 95, D8). Antes era
          // descartado e eventos de coexistência ficavam invisíveis.
          console.log('[wacl-webhook] unhandled field:', field, 'wabaId:', entry.id);
          const eid = `${field || 'unknown'}-${entry.id}-${Date.now()}`;
          await persistEvent(admin, channel.id, eid, 'unknown_field', { field, value });
        }
      }
    }

    // SEMPRE retornar 200 (Meta retry policy)
    return new Response(
      JSON.stringify({ success: true }),
      { status: 200, headers: { ...corsH, 'Content-Type': 'application/json' } }
    );
  } catch (err: unknown) {
    // Fatal error — ainda retorna 200 para evitar retry loop Meta
    console.error('[wacl-webhook] fatal error:', err);
    return new Response(
      JSON.stringify({ error: sanitizeError(err) }),
      { status: 200, headers: { ...corsH, 'Content-Type': 'application/json' } }
    );
  }
});

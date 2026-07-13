/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { tryAutoAssignNewConversation, sendTransitionMessage } from '../_shared/auto-assign.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { ssrfSafeFetch } from '../_shared/validate-url.ts';
import { getUazToken, tokenSha256 } from '../_shared/uaz-channel.ts';
// Fase 104-06a: fonte única de telefone. As fns locais deste arquivo (PR #343) foram
// extraídas VERBATIM para _shared/phone.ts na Fase 104-05; aqui só resta o import.
import { normalizePhoneNumber, getPhoneVariations } from '../_shared/phone.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-uazapi-signature'
};

// ============================================================================
// SEC-010 (Fase 23 Plano 23-08): signature helpers
// ============================================================================
// HMAC-SHA256(UAZAPI_WEBHOOK_SECRET, raw_body) compared in constant-time
// against header X-UazAPI-Signature. Flag UAZAPI_SIGNATURE_REQUIRED controls
// strict mode (default false during transition period).
// ============================================================================

function timingSafeEqual(a: string, b: string): boolean {
  const aB = new TextEncoder().encode(a);
  const bB = new TextEncoder().encode(b);
  if (aB.length !== bB.length) return false;
  let diff = 0;
  for (let i = 0; i < aB.length; i++) diff |= aB[i] ^ bB[i];
  return diff === 0;
}

async function hmacSha256Hex(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// (Fase 104-06a) Utilitários de telefone BR viviam aqui (PR #343, fix do 55-cego e do
// 9º dígito). Movidos verbatim para ../_shared/phone.ts na Fase 104-05 — importados acima.

// ============================================================================
// Fase 70-05: computeEventId — gera um ID estavel para deduplicacao de eventos
// ============================================================================
function computeEventId(webhookData: any, rawPayload: any): string | null {
  // Preferir o ID do provider (mais estavel)
  const msgId =
    webhookData.message?.id ||
    webhookData.message?.messageid ||
    webhookData.messageid ||
    webhookData.messageId ||
    webhookData.id ||
    rawPayload.id ||
    null;
  if (msgId && typeof msgId === 'string' && msgId.length > 0) {
    return msgId;
  }
  return null; // sem ID estavel — permitir duplicatas (partial index WHERE NOT NULL)
}

/**
 * Lookup do canal correto a partir dos identificadores do webhook UazAPI.
 *
 * Estrategia: busca por `token` primeiro (mais confiavel), depois por `instance_name`.
 * Retorna o PRIMEIRO match. Se nada casar, rejeita (BUG-001 fix — anti
 * cross-org contamination).
 *
 * LIMITACAO CONHECIDA (instancia compartilhada entre orgs):
 * Desde a feature de reuso de instancia (uazapi-instance action=create),
 * multiplos registros em channels_crmecoup (de orgs diferentes) podem ter
 * o MESMO `token` UazAPI. Quando isso acontece, este lookup retorna sempre
 * o primeiro canal encontrado (ordem nao determinada). Mensagens recebidas
 * vao parar todas na primeira org encontrada, NAO em todas as orgs que
 * compartilham aquela instancia.
 *
 * Esse comportamento e aceito (uso pessoal multi-org do dono). Para
 * resolver corretamente: implementar fan-out (clonar a mensagem em todas
 * as orgs que compartilham o token) OU forcar token unico por org.
 *
 * @param supabaseClient client com service role
 * @param token token da instancia (preferido)
 * @param instanceName fallback se token nao casar
 * @returns canal encontrado ou null (webhook deve abortar)
 */
// PERF-04 (auditoria fatia2): busca SÓ os canais UazAPI ativos que casam token OU
// instance_name, filtrando no banco via JSONB (PostgREST `.filter`, mesmo padrão do
// gupshup-webhook) em vez de carregar TODOS e filtrar em JS. Retorna ARRAY deduplicado
// (preserva instância COMPARTILHADA: vários canais podem casar o mesmo token). A lógica
// de match nos chamadores fica intacta — só opera sobre um conjunto menor.
async function fetchMatchingUazapiChannels(supabaseClient: any, token?: string, instanceName?: string): Promise<any[]> {
  const byId = new Map<string, any>();
  if (token) {
    const { data, error } = await supabaseClient
      .from('channels_crmecoup')
      .select('*')
      .eq('provider', 'UazAPI')
      .eq('is_active', true)
      .filter('config_json->>token', 'eq', token);
    if (error) console.error('❌ Error filtering channels by token:', error);
    for (const c of (data || []) as any[]) byId.set(c.id, c);

    // Fase 82-03: tambem casa canais cifrados (sem token plaintext) por token_sha256.
    // Aditivo: enquanto o token plaintext existe, o match acima ja cobre; este pega
    // os canais nascidos cifrados (uazapi-instance) e os pos-purge do backfill.
    const tokenHash = await tokenSha256(token);
    const { data: dataH, error: errH } = await supabaseClient
      .from('channels_crmecoup')
      .select('*')
      .eq('provider', 'UazAPI')
      .eq('is_active', true)
      .filter('config_json->>token_sha256', 'eq', tokenHash);
    if (errH) console.error('❌ Error filtering channels by token_sha256:', errH);
    for (const c of (dataH || []) as any[]) byId.set(c.id, c);
  }
  if (instanceName) {
    const { data, error } = await supabaseClient
      .from('channels_crmecoup')
      .select('*')
      .eq('provider', 'UazAPI')
      .eq('is_active', true)
      .filter('config_json->>instance_name', 'eq', instanceName);
    if (error) console.error('❌ Error filtering channels by instance_name:', error);
    for (const c of (data || []) as any[]) byId.set(c.id, c);
  }
  return [...byId.values()];
}

async function findChannelByIdentifier(supabaseClient: any, token?: string, instanceName?: string) {
  try {
    console.log('🔍 Finding channel with identifiers:', { token: token ? '***' + token?.slice(-4) : 'N/A', instanceName });

    // PERF-04: filtra no banco (JSONB) em vez de full-scan + filtro em JS.
    const allChannels = await fetchMatchingUazapiChannels(supabaseClient, token, instanceName);

    if (!allChannels || allChannels.length === 0) {
      console.log('❌ No matching active UazAPI channels found');
      return null;
    }

    console.log(`📋 Found ${allChannels.length} active UazAPI channel(s), filtering...`);

    // Estratégia 1: Buscar por token (mais confiável)
    if (token) {
      const channelByToken = allChannels.find((channel: any) =>
        channel.config_json?.token === token
      );

      if (channelByToken) {
        console.log('✅ Found channel by token:', channelByToken.id, 'org:', channelByToken.org_id);
        return channelByToken;
      }

      // Estratégia 1b (Fase 82-03): token_sha256 — canais cifrados sem token plaintext.
      const tokenHash = await tokenSha256(token);
      const channelByHash = allChannels.find((channel: any) =>
        channel.config_json?.token_sha256 === tokenHash
      );
      if (channelByHash) {
        console.log('✅ Found channel by token_sha256:', channelByHash.id, 'org:', channelByHash.org_id);
        return channelByHash;
      }

      console.log('⚠️ No channel found by token/token_sha256, trying instance_name...');
    }

    // Estratégia 2: Buscar por instance_name
    if (instanceName) {
      const channelByInstance = allChannels.find((channel: any) =>
        channel.config_json?.instance_name === instanceName
      );

      if (channelByInstance) {
        console.log('✅ Found channel by instance_name:', channelByInstance.id, 'org:', channelByInstance.org_id);
        return channelByInstance;
      }

      console.log('⚠️ No channel found by instance_name...');
    }

    // BUG-001 fix: SEM fallback. Se o webhook chega sem token/instance_name que casa
    // com algum canal cadastrado, REJEITA. O comportamento antigo (pegar primeiro canal)
    // causava cross-org contamination — webhooks de uma instância desconhecida criavam
    // contatos em orgs que não são donas dela.
    console.error('❌ Nenhum canal casou por token/instance_name — webhook rejeitado.');
    console.error('   Token recebido:', token ? '***' + token.slice(-4) : 'N/A');
    console.error('   Instance name recebido:', instanceName || 'N/A');
    console.error('   Canais ativos no sistema:', allChannels.map((c: any) => ({
      id: c.id,
      org: c.org_id,
      token_suffix: c.config_json?.token?.slice(-4),
      instance_name: c.config_json?.instance_name,
    })));
    return null;
  } catch (error) {
    console.error('❌ Error finding channel:', error);
    return null;
  }
}

// ============================================================================
// Fase 70-06: findAllChannelsByIdentifier — retorna TODOS os canais que casam
// o token (ou instance_name como fallback). Reutiliza a mesma logica de
// findChannelByIdentifier mas retorna array em vez do primeiro match.
// Com flag OFF em todas as orgs secundarias, targetChannels = [primary] = identico ao atual.
// ============================================================================
async function findAllChannelsByIdentifier(supabaseClient: any, token?: string, instanceName?: string): Promise<Record<string, unknown>[]> {
  try {
    // PERF-04: mesmo filtro JSONB no banco (em vez de full-scan + filtro em JS).
    const allChannels = await fetchMatchingUazapiChannels(supabaseClient, token, instanceName);
    if (!allChannels || allChannels.length === 0) return [];

    // Estrategia 1: todos que casam por token
    if (token) {
      const byToken = (allChannels as any[]).filter((ch) => (ch.config_json as Record<string, unknown>)?.token === token);
      if (byToken.length > 0) return byToken;

      // Estrategia 1b (Fase 82-03): token_sha256 (canais cifrados sem token plaintext).
      const tokenHash = await tokenSha256(token);
      const byHash = (allChannels as any[]).filter((ch) => (ch.config_json as Record<string, unknown>)?.token_sha256 === tokenHash);
      if (byHash.length > 0) return byHash;
    }

    // Estrategia 2: todos que casam por instance_name
    if (instanceName) {
      const byInstance = (allChannels as any[]).filter((ch) => (ch.config_json as Record<string, unknown>)?.instance_name === instanceName);
      if (byInstance.length > 0) return byInstance;
    }

    return [];
  } catch (err) {
    console.error('[findAllChannels] erro (nao bloqueia):', err);
    return [];
  }
}

// Cache de flag por invocacao (evitar N RPC calls para N orgs no mesmo webhook)
async function isFanoutEnabled(supabaseClient: any, orgId: string, cache: Map<string, boolean>): Promise<boolean> {
  if (cache.has(orgId)) return cache.get(orgId)!;
  try {
    const { data } = await supabaseClient.rpc('org_feature_enabled', {
      p_org_id: orgId,
      p_key: 'inbox_fanout_shared_instance',
    });
    const enabled = data === true;
    cache.set(orgId, enabled);
    return enabled;
  } catch {
    return false; // fail-safe: OFF
  }
}

Deno.serve(async (req) => {
  // Handle CORS preflight requests
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      headers: corsHeaders
    });
  }

  // ==========================================================================
  // SEC-010 (Fase 23 Plano 23-08): Signature validation for UazAPI webhooks
  // ==========================================================================
  // Mode governed by env UAZAPI_SIGNATURE_REQUIRED (default 'false' during
  // transition). Secret: UAZAPI_WEBHOOK_SECRET (shared with UazAPI webhook config).
  // Header: X-UazAPI-Signature: <hex hmac_sha256(secret, raw_body)>
  // Legacy fallback: UAZAPI_WEBHOOK_TOKEN via Authorization Bearer / ?token=.
  // Body is read ONCE via req.text() (Deno stream can only be consumed once).
  // ==========================================================================
  const signatureRequired = (Deno.env.get('UAZAPI_SIGNATURE_REQUIRED') || 'false') === 'true';
  const webhookSecret = Deno.env.get('UAZAPI_WEBHOOK_SECRET');
  const legacyWebhookToken = Deno.env.get('UAZAPI_WEBHOOK_TOKEN');

  // Read body ONCE (needed for HMAC + downstream JSON parse)
  let rawBody = '';
  try {
    rawBody = await req.text();
  } catch (readErr) {
    console.error('⚠️ UazAPI Webhook failed to read body:', readErr);
    // Malformed request; fire-and-forget pattern wants 200 to prevent retry storm
    return new Response(JSON.stringify({ success: true, message: 'Invalid body ignored' }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  // Signature check (X-UazAPI-Signature)
  let signatureValid = false;
  if (webhookSecret) {
    const providedSig = (req.headers.get('x-uazapi-signature') || '').trim().toLowerCase();
    if (providedSig) {
      try {
        const expected = await hmacSha256Hex(webhookSecret, rawBody);
        signatureValid = timingSafeEqual(providedSig, expected);
      } catch (hmacErr) {
        console.error('[uazapi-webhook] HMAC computation failed:', hmacErr);
        signatureValid = false;
      }
    }
  }

  // Legacy auth path: UAZAPI_WEBHOOK_TOKEN via Authorization Bearer or ?token=
  let legacyValid = false;
  if (legacyWebhookToken) {
    const url = new URL(req.url);
    const queryToken = url.searchParams.get('token');
    const authHeader = req.headers.get('authorization');
    const providedToken = authHeader ? authHeader.replace(/^Bearer\s+/i, '') : queryToken;
    legacyValid = !!providedToken && timingSafeEqual(legacyWebhookToken, providedToken);
  } else {
    // SECURITY #30: FAIL-CLOSED. Antes, sem UAZAPI_WEBHOOK_TOKEN configurado, qualquer
    // header `Authorization: Bearer <qualquer coisa>` era aceito (porta aberta).
    // Agora NÃO aceitamos Bearer arbitrário: o operador DEVE configurar
    // UAZAPI_WEBHOOK_TOKEN, ou UAZAPI_WEBHOOK_SECRET + UAZAPI_SIGNATURE_REQUIRED=true.
    if (!webhookSecret) {
      console.error('[uazapi-webhook] SECURITY: sem UAZAPI_WEBHOOK_TOKEN e sem UAZAPI_WEBHOOK_SECRET — webhook rejeitado (configure um deles).');
    }
    legacyValid = false;
  }

  // Decision table:
  //   signatureRequired=true  -> signatureValid OR 401
  //   signatureRequired=false -> signatureValid OR legacyValid OR 401
  if (signatureRequired && !signatureValid) {
    console.warn('[uazapi-webhook] SIGNATURE_REQUIRED=true and signature invalid/missing -> 401');
    return new Response(JSON.stringify({ error: 'Unauthorized: invalid signature' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (!signatureValid && !legacyValid) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (!signatureValid && legacyValid) {
    console.warn('[uazapi-webhook] using legacy Bearer auth; enable X-UazAPI-Signature to transition');
  }

  try {
    // Create Supabase client with service role key (bypasses RLS for webhooks)
    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      {
        auth: {
          persistSession: false
        },
        global: {
          headers: {} // No auth header needed for service role
        }
      }
    );

    // Payload safety: fire-and-forget pattern means we should NEVER return 5xx
    // for malformed input — the provider would retry and duplicate messages.
    // Parse defensively from rawBody (already consumed above); reply 200 even
    // if the body is garbage.
    // deno-lint-ignore no-explicit-any
    let rawPayload: any = {};
    try {
      if (rawBody && rawBody.trim().length > 0) {
        rawPayload = JSON.parse(rawBody);
      }
    } catch (parseErr) {
      console.error('⚠️ UazAPI Webhook received invalid JSON — returning 200 to prevent retry storm:', parseErr);
      return new Response(JSON.stringify({
        success: true,
        message: 'Invalid payload ignored',
      }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    console.log('UazAPI Webhook - Received:', JSON.stringify(rawPayload, null, 2));

    // UazAPI v2 can send data in different structures:
    // 1. Flat format: all fields at root level
    // 2. Nested format: data inside "data" object with "event"/"instance" at root
    // 3. Mixed: some fields at root, message details nested
    // Normalize: if payload has a "data" object, merge it to root level for processing
    const hasDataObject = rawPayload.data && typeof rawPayload.data === 'object' && !Array.isArray(rawPayload.data);
    const webhookData = hasDataObject
      ? { ...rawPayload.data, event: rawPayload.event, EventType: rawPayload.EventType, instance: rawPayload.instance, token: rawPayload.token || rawPayload.data.token }
      : rawPayload;

    const { event, EventType, data, message, from, to, text, messageId, timestamp, chatId, isGroup, senderName, body, id, pushName, participant, messageType, quotedMessage, chat, owner, token, fromMe } = webhookData;

    // Detect event type from multiple possible fields
    const eventType = EventType || event || rawPayload.event || rawPayload.EventType;
    console.log('Webhook event type:', eventType, '| EventType:', EventType, '| event:', event, '| raw.event:', rawPayload.event);

    // Armazenar identificadores do webhook para uso global
    const webhookToken = token || rawPayload.token;
    const webhookInstanceName = message?.instanceName || webhookData.instanceName || rawPayload.instance;

    // Handle UazAPI events - accept multiple event name variations
    const normalizedEvent = (eventType || '').toLowerCase().replace(/[._]/g, '');
    console.log('Processing event:', eventType, '| normalized:', normalizedEvent);

    // -------------------------------------------------------------------------
    // Fase 70-05: persistir evento bruto ANTES de processAsync (best-effort)
    // CRITICO: falha aqui NAO pode quebrar o 200 — todo o bloco em try/catch.
    // org_id/channel_id ficam null aqui; handler os preenche quando canal casa.
    // -------------------------------------------------------------------------
    const eventId = computeEventId(webhookData, rawPayload);
    let eventRowId: string | null = null;
    try {
      const { data: ev, error: evErr } = await supabaseClient
        .from('uazapi_webhook_events_crmecoup')
        .insert({
          event_id: eventId,
          event_type: normalizedEvent,
          raw_payload: rawPayload,
          status: 'received',
        })
        .select('id')
        .maybeSingle();
      if (evErr) {
        // Erro de unique (evento ja existe) ou outro — nao bloqueia
        if (evErr.code === '23505') {
          console.log('[webhook-events] evento duplicado ignorado (event_id ja existe):', eventId);
        } else {
          console.error('[webhook-events] persist falhou (nao bloqueia):', evErr.message);
        }
      } else {
        eventRowId = ev?.id ?? null;
        console.log('[webhook-events] evento persistido id=', eventRowId, 'event_id=', eventId);
      }
    } catch (logErr) {
      console.error('[webhook-events] persist excecao (nao bloqueia):', logErr);
    }

    // Fire-and-forget processing: return 200 immediately, process in background
    // This prevents webhook timeouts and allows the provider to retry on actual failures
    const processAsync = async () => {
      try {
        if (normalizedEvent === 'messages' || normalizedEvent === 'messagesupsert') {
          console.log('Handling messages event');
          await handleIncomingMessage(supabaseClient, webhookData, webhookToken, webhookInstanceName, eventRowId);
        } else if (normalizedEvent === 'messagesupdate' || normalizedEvent === 'messagesstatus') {
          console.log('Handling message status update');
          await handleMessageStatus(supabaseClient, webhookData);
        } else if (normalizedEvent === 'connection' || normalizedEvent === 'connectionupdate') {
          console.log('Connection event received:', webhookData);
        } else if (normalizedEvent === 'presence' || normalizedEvent === 'presenceupdate' || normalizedEvent === 'chatstate') {
          console.log('Handling presence/typing event');
          await handlePresenceEvent(supabaseClient, webhookData, webhookToken, webhookInstanceName);
        } else {
          console.log('Unhandled webhook event:', eventType, '| normalized:', normalizedEvent, '| Full keys:', Object.keys(rawPayload));
        }
        // Fase 70-05: marcar evento como processed (best-effort)
        if (eventRowId) {
          try {
            await supabaseClient
              .from('uazapi_webhook_events_crmecoup')
              .update({ status: 'processed', processed_at: new Date().toISOString(), attempts: 1 })
              .eq('id', eventRowId);
          } catch (upErr) {
            console.error('[webhook-events] update processed falhou (nao bloqueia):', upErr);
          }
        }
      } catch (asyncError) {
        // Dead letter: log the error but don't crash
        console.error('❌ Async webhook processing error (DEAD LETTER):', {
          error: asyncError instanceof Error ? asyncError.message : asyncError,
          event: eventType,
          payload: JSON.stringify(rawPayload).substring(0, 500),
        });
        // Fase 70-05: marcar evento como failed — recuperavel via replay
        if (eventRowId) {
          try {
            await supabaseClient
              .from('uazapi_webhook_events_crmecoup')
              .update({
                status: 'failed',
                error_text: asyncError instanceof Error ? asyncError.message : String(asyncError),
                attempts: 1,
              })
              .eq('id', eventRowId);
          } catch (upErr) {
            console.error('[webhook-events] update failed falhou (nao bloqueia):', upErr);
          }
        }
      }
    };

    // Use EdgeRuntime.waitUntil if available for fire-and-forget
    // Fallback: still await (Edge Functions runtime limitations)
    const runtime = (globalThis as any).EdgeRuntime;
    if (runtime && typeof runtime.waitUntil === 'function') {
      runtime.waitUntil(processAsync());
    } else {
      // Fallback to synchronous but don't block response
      processAsync().catch(err => console.error('Background task error:', err));
    }

    // Respond 200 immediately
    return new Response(JSON.stringify({
      success: true,
      message: 'Webhook accepted'
    }), {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json'
      }
    });

  } catch (error) {
    console.error('Error processing webhook:', error);
    // BUG-03 (auditoria fatia2): nao vazar error.message cru na resposta 500
    // (information disclosure). sanitizeError devolve msg generica/segura.
    return new Response(JSON.stringify({
      error: 'Webhook processing failed',
      details: sanitizeError(error)
    }), {
      status: 500,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json'
      }
    });
  }
});

// =====================================================
// HOAA-30-07: Mensagem fora-do-horario (1x por dia por conversa)
// =====================================================
async function handleOutsideHoursAutoReply(
  supabaseAdmin: any,
  orgId: string,
  conversationId: string,
  channelId: string
) {
  try {
    // 1. Le config da org
    const { data: org } = await supabaseAdmin
      .from('organizations_crmecoup')
      .select('business_hours_config')
      .eq('id', orgId)
      .single();

    const cfg = org?.business_hours_config as any;
    if (!cfg || cfg.outside_hours_action !== 'send_auto_message' || !cfg.outside_hours_message) {
      return;
    }

    // 2. Verifica se esta fora do horario
    const { data: within } = await supabaseAdmin.rpc('is_within_business_hours', { p_org_id: orgId });
    if (within === true) return;

    // 3. Verifica se ja respondemos hoje nessa conversa
    const tz = cfg.timezone || 'America/Sao_Paulo';
    const { data: conv } = await supabaseAdmin
      .from('conversations_crmecoup')
      .select('outside_hours_replied_at, contact_id')
      .eq('id', conversationId)
      .single();

    const todayLocal = new Date().toLocaleDateString('en-CA', { timeZone: tz }); // YYYY-MM-DD
    const lastRepliedLocal = conv?.outside_hours_replied_at
      ? new Date(conv.outside_hours_replied_at).toLocaleDateString('en-CA', { timeZone: tz })
      : null;

    if (lastRepliedLocal === todayLocal) {
      console.log(`[outside-hours] ja respondida hoje (${todayLocal}) na conversa ${conversationId}`);
      return;
    }

    // 4. Busca telefone do contato
    const { data: contact } = await supabaseAdmin
      .from('contacts_crmecoup')
      .select('phone')
      .eq('id', conv?.contact_id)
      .single();

    if (!contact?.phone) return;

    // 5. Envia via uazapi-send (chamada interna)
    const { error: sendErr } = await supabaseAdmin.functions.invoke('uazapi-send', {
      body: {
        channel_id: channelId,
        phone: contact.phone,
        message: cfg.outside_hours_message,
      },
    });

    if (sendErr) {
      console.error('[outside-hours] falha ao enviar:', sendErr);
      return;
    }

    // 6. Marca enviado
    await supabaseAdmin
      .from('conversations_crmecoup')
      .update({ outside_hours_replied_at: new Date().toISOString() })
      .eq('id', conversationId);

    console.log(`[outside-hours] mensagem enviada para conversa ${conversationId}`);
  } catch (err) {
    console.error('[outside-hours] erro:', err);
    // Nao re-throw: webhook deve continuar mesmo se outside-hours falhar
  }
}

async function handleIncomingMessage(supabaseClient: any, webhookData: any, webhookToken?: string, webhookInstanceName?: string, eventRowId?: string | null) {
  try {
    console.log('🔄 Processing incoming message...');

    // --- Fase 5: Reaction handling ---
    // Reacoes chegam como "mensagem" separada com messageType='reaction' e campo 'reaction' = messageid target.
    // Em vez de criar uma nova linha em messages_crmecoup, atualizamos o array reactions da msg target.
    const msgType = webhookData.message?.messageType || webhookData.messageType;
    const reactionTargetId = webhookData.message?.reaction || webhookData.reaction;
    if (msgType === 'reaction' || (reactionTargetId && !webhookData.message?.text && !webhookData.message?.content?.text && reactionTargetId !== '')) {
      const emoji = webhookData.message?.content?.text || webhookData.message?.text || webhookData.text || '';
      const senderJid = webhookData.message?.sender || webhookData.message?.sender_pn || webhookData.sender || webhookData.from || 'unknown';
      const senderName = webhookData.message?.senderName || webhookData.senderName || webhookData.pushName || '';
      const ts = webhookData.message?.messageTimestamp || webhookData.messageTimestamp || Date.now();

      console.log('😀 Reaction event:', { reactionTargetId, emoji, senderJid });

      if (!reactionTargetId) {
        console.log('⏭️ Reaction without target messageid — skipping');
        return;
      }

      // Buscar a mensagem target pelo provider_message_id
      const { data: targetMsg, error: targetErr } = await supabaseClient
        .from('messages_crmecoup')
        .select('id, reactions')
        .eq('provider_message_id', reactionTargetId)
        .maybeSingle();

      if (targetErr || !targetMsg) {
        console.log('⚠️ Reaction target not found in DB:', { reactionTargetId, err: targetErr?.message });
        return;
      }

      // Mesclar: substituir reacao do mesmo sender; remover se emoji vazio
      const currentReactions: Array<{ emoji: string; sender_id: string; sender_name?: string; timestamp: number }> =
        Array.isArray(targetMsg.reactions) ? targetMsg.reactions : [];
      const filtered = currentReactions.filter((r) => r.sender_id !== senderJid);
      const nextReactions = emoji && emoji.trim() !== ''
        ? [...filtered, { emoji, sender_id: senderJid, sender_name: senderName, timestamp: typeof ts === 'number' ? ts : Date.parse(String(ts)) || Date.now() }]
        : filtered;

      const { error: updErr } = await supabaseClient
        .from('messages_crmecoup')
        .update({ reactions: nextReactions })
        .eq('id', targetMsg.id);

      if (updErr) {
        console.error('❌ Error updating reactions:', updErr);
      } else {
        console.log('✅ Reaction applied:', { targetId: targetMsg.id, count: nextReactions.length });
      }
      return; // nao continua o fluxo normal
    }
    // --- fim Reaction handling ---

    // Extract message data
    let messageText = '';
    let mediaUrl = null;
    let mediaType = null;
    
    // Mensagem de texto
    if (webhookData.message?.text || 
        webhookData.message?.content?.text || 
        webhookData.text || 
        webhookData.body) {
      messageText = webhookData.message?.text || 
                   webhookData.message?.content?.text || 
                   webhookData.text || 
                   webhookData.body || 
                   '';
      console.log('📝 Text message:', messageText.substring(0, 50) + '...');
    }
    
    // Mensagem de mídia - USAR API DA UAZAPI
    if (webhookData.message?.content?.URL || webhookData.message?.mediaType) {
      const content = webhookData.message.content;
      const rawMediaType = webhookData.message.mediaType || webhookData.message.messageType;
      mediaType = normalizeMediaType(rawMediaType, content?.mimetype);
      const messageId = webhookData.message.id;

      console.log('🖼️ Media detected:', {
        rawMediaType,
        mediaType,
        messageId,
        hasDirectPath: !!content?.directPath,
        mimetype: content?.mimetype
      });

      // Skip download em tipos sem midia baixavel (poll, reaction, system, etc).
      // Evita 3x/48h de erro "Message does not contain downloadable media".
      const DOWNLOADABLE_TYPES = new Set(['image', 'audio', 'video', 'document', 'sticker']);
      const isDownloadable = DOWNLOADABLE_TYPES.has(mediaType || '');
      if (!isDownloadable) {
        console.log(`⏭️ Skip download (tipo nao baixavel): ${rawMediaType} → ${mediaType}`);
      }

      // Tentar baixar mídia via UazAPI
      if (messageId && isDownloadable) {
        try {
          console.log('📥 Downloading media via UazAPI...');
          mediaUrl = await downloadMediaViaUazAPI(
            supabaseClient,
            messageId,
            mediaType,
            content?.mimetype || getDefaultMimetype(mediaType),
            webhookToken,
            webhookInstanceName
          );
          console.log('✅ Media downloaded:', mediaUrl);
        } catch (error) {
          console.error('❌ UazAPI media download failed:', error);
          
          // Fallback: usar thumbnail se disponível
          if (content?.JPEGThumbnail) {
            console.log('🔄 Fallback to thumbnail...');
            try {
              mediaUrl = await uploadThumbnailToStorage(
                supabaseClient,
                content.JPEGThumbnail,
                messageId
              );
              console.log('✅ Thumbnail uploaded as fallback:', mediaUrl);
            } catch (thumbError) {
              console.error('❌ Thumbnail fallback failed:', thumbError);
            }
          }
        }
      }
      
      // Se não tem texto, usar descrição da mídia
      if (!messageText) {
        messageText = getMediaDescription(mediaType, !!mediaUrl);
      }
    }

    const senderPhone = extractPhoneNumber(webhookData.message?.sender_pn || webhookData.message?.chatid || webhookData.message?.sender || webhookData.sender_pn || webhookData.sender || webhookData.chatid || webhookData.chat?.wa_chatid || webhookData.from || webhookData.chatId || '');
    const messageId = webhookData.message?.id || webhookData.message?.messageid || webhookData.messageid || webhookData.messageId || webhookData.id || '';
    // BUG-FIX: messageTimestamp do WhatsApp/uazapi vem em SEGUNDOS (Unix epoch);
    // Date.now() em ms. new Date(segundos) cai em jan/1970 -> last_message_at
    // errado -> conversa some do topo do inbox (ordenado por last_message_at).
    // Normalizar valores positivos < 1e12 (segundos) para ms.
    const timestampRaw = Number(
      webhookData.message?.messageTimestamp || webhookData.messageTimestamp || webhookData.timestamp || Date.now()
    );
    const timestamp = timestampRaw > 0 && timestampRaw < 1e12 ? timestampRaw * 1000 : timestampRaw;
    const senderName = webhookData.message?.senderName || webhookData.senderName || webhookData.chat?.wa_name || webhookData.chat?.wa_contactName || webhookData.pushName || '';
    const isGroupMessage = webhookData.message?.isGroup || webhookData.isGroup || webhookData.chat?.wa_isGroup || false;
    
    // Determinar direção da mensagem (sem acesso ao canal ainda)
    const isFromMe = determineMessageDirection(webhookData, senderPhone, null);

    console.log('📋 Final message data:', {
      messageText: messageText.substring(0, 50) + '...',
      senderPhone,
      messageId,
      senderName,
      isGroupMessage,
      hasMedia: !!mediaUrl,
      mediaType,
      isFromMe,
      direction: isFromMe ? 'out' : 'in'
    });

    // Validação
    if (!messageText && !mediaUrl) {
      // Log estruturado pra audit — sem texto E sem midia. Pode ser system msg
      // (joined group, name changed), reaction, poll, ou tipo de mensagem novo
      // que ainda nao tratamos. Sem esse log, perdemos visibilidade.
      console.log('❌ Discarded (no text or media)', JSON.stringify({
        messageType: webhookData.message?.messageType || webhookData.messageType || webhookData.EventType || 'unknown',
        msgId: messageId,
        sender: senderPhone || '<none>',
        isGroup: isGroupMessage,
        hasContent: !!webhookData.message?.content,
        contentKeys: webhookData.message?.content && typeof webhookData.message.content === 'object'
          ? Object.keys(webhookData.message.content)
          : null,
        topLevelKeys: Object.keys(webhookData).slice(0, 20),
      }));
      return;
    }

    if (!senderPhone) {
      console.log('❌ Missing sender phone');
      return;
    }

    if (isGroupMessage) {
      console.log('⏭️ Skipping group message');
      return;
    }

    // Se a mensagem é do próprio usuário, procurar conversa existente
    if (isFromMe) {
      console.log('📤 Message from me - looking for existing conversation');
      console.log('🔍 Full webhook data for outgoing message:', JSON.stringify({
        from: webhookData.from,
        to: webhookData.to,
        chatId: webhookData.chatId,
        message: {
          sender: webhookData.message?.sender,
          to: webhookData.message?.to,
          fromMe: webhookData.message?.fromMe,
          chatid: webhookData.message?.chatid
        },
        chat: webhookData.chat
      }, null, 2));
      
      const recipientPhone = extractRecipientPhone(webhookData);
      if (recipientPhone) {
        await handleOutgoingMessage(supabaseClient, webhookData, recipientPhone, messageText, mediaUrl, mediaType, messageId, timestamp, webhookToken, webhookInstanceName);
      } else {
        console.log('❌ Could not extract recipient phone for outgoing message');
        console.log('🔍 Available webhook fields:', Object.keys(webhookData));
      }
      return;
    }

    // Find channel using identifier (token or instance_name)
    const channel = await findChannelByIdentifier(supabaseClient, webhookToken, webhookInstanceName);

    if (!channel) {
      console.error('❌ No active UazAPI channel found');
      // Fase 70-05: canal nao casou — marcar evento como skipped (best-effort)
      if (eventRowId) {
        try {
          await supabaseClient
            .from('uazapi_webhook_events_crmecoup')
            .update({ status: 'skipped', error_text: 'no channel matched' })
            .eq('id', eventRowId);
        } catch (_) { /* nao bloqueia */ }
      }
      return;
    }

    console.log('✅ Using channel:', channel.id, 'from org:', channel.org_id);

    // Fase 70-05: preencher org_id/channel_id no evento agora que o canal casou (best-effort)
    if (eventRowId) {
      try {
        await supabaseClient
          .from('uazapi_webhook_events_crmecoup')
          .update({ org_id: channel.org_id, channel_id: channel.id })
          .eq('id', eventRowId);
      } catch (_) { /* nao bloqueia */ }
    }

    // BUG-001 fix: detectar auto-DM. 3 camadas de defesa:
    //   1. owner da msg === chatid (enviou pro próprio número)
    //   2. owner da msg === sender (mensagem da própria instância)
    //   3. sender === owner_phone do canal cadastrado (inter-instância do mesmo dono)
    const msgOwner = (webhookData.message?.owner || webhookData.owner || '').replace(/\D/g, '');
    const chatIdDigits = (webhookData.message?.chatid || webhookData.chatid || '').replace(/\D/g, '');
    const senderDigits = senderPhone.replace(/\D/g, '');
    const channelOwnerPhone = (channel.config_json?.owner_phone || '').toString().replace(/\D/g, '');

    if (msgOwner && chatIdDigits && msgOwner === chatIdDigits) {
      console.log('⏭️ Ignorando: owner === chatid (auto-DM incoming)', msgOwner);
      return;
    }
    if (msgOwner && senderDigits && msgOwner === senderDigits) {
      console.log('⏭️ Ignorando: owner === sender (auto-DM)', msgOwner);
      return;
    }
    if (channelOwnerPhone && senderDigits && channelOwnerPhone === senderDigits) {
      console.log('⏭️ Ignorando: sender === canal.owner_phone (auto-DM inter-instância)', channelOwnerPhone);
      return;
    }

    // --- Fase 5: Reply/Quote + Forward metadata ---
    const quotedMessageId: string | null =
      webhookData.message?.quoted ||
      webhookData.message?.content?.quoted ||
      webhookData.quoted ||
      null;
    const isForwarded: boolean = !!(
      webhookData.message?.content?.forwarded ||
      webhookData.message?.forwarded ||
      webhookData.forwarded
    );
    console.log('🔗 Reply/Forward metadata:', { quotedMessageId, isForwarded });
    // --- fim Reply/Forward ---

    // Find or create contact
    const contact = await findOrCreateContact(supabaseClient, senderPhone, senderName, channel.org_id);
    if (!contact) {
      console.error('❌ Failed to find or create contact');
      return;
    }

    // Find or create conversation
    // HOAA-30-08: destructura { conversation, created } para detectar conversa nova
    const convResult = await findOrCreateConversation(supabaseClient, contact, channel);
    if (!convResult) {
      console.error('❌ Failed to find or create conversation');
      return;
    }
    const conversation = convResult.conversation;
    const conversationWasCreated = convResult.created;

    // Verificar se mensagem já existe (deduplicação)
    // IMPORTANTE: Verificar por provider_message_id E conversation_id para evitar falsos positivos
    const { data: existingIncomingMessage, error: checkIncomingError } = await supabaseClient
      .from('messages_crmecoup')
      .select('id, conversation_id, created_at, direction, body')
      .eq('provider_message_id', messageId)
      .eq('conversation_id', conversation.id)
      .maybeSingle();

    if (checkIncomingError && checkIncomingError.code !== 'PGRST116') {
      console.error('❌ Error checking for existing incoming message:', checkIncomingError);
    }

    if (existingIncomingMessage) {
      console.log('⏭️ Incoming message already exists - skipping:', {
        messageId: existingIncomingMessage.id,
        conversationId: existingIncomingMessage.conversation_id,
        direction: existingIncomingMessage.direction,
        body: existingIncomingMessage.body?.substring(0, 50),
        createdAt: existingIncomingMessage.created_at
      });
      return;
    }

    console.log('📥 Saving new incoming message:', {
      messageId,
      conversationId: conversation.id,
      senderPhone,
      messageText: messageText?.substring(0, 50),
      hasMedia: !!mediaUrl,
      timestamp: new Date(timestamp).toISOString()
    });

    // Tentar hidratar reply_to_id (FK local) a partir do reply_to_message_id
    let replyToLocalId: string | null = null;
    if (quotedMessageId) {
      const { data: quotedMsg } = await supabaseClient
        .from('messages_crmecoup')
        .select('id')
        .eq('provider_message_id', quotedMessageId)
        .eq('org_id', contact.org_id)
        .maybeSingle();
      replyToLocalId = quotedMsg?.id || null;
      console.log('🔗 Quote lookup:', { quotedMessageId, replyToLocalId });
    }

    // Save message (sempre 'in' aqui pois mensagens 'out' são tratadas separadamente)
    // IMPORTANTE: Incluir org_id e contact_id para triggers de automação funcionarem
    const { data: savedMessage, error: messageError } = await supabaseClient
      .from('messages_crmecoup')
      .insert({
        org_id: contact.org_id, // IMPORTANTE: Para trigger de automação e RLS
        conversation_id: conversation.id,
        contact_id: contact.id, // IMPORTANTE: Para trigger de automação
        direction: 'in',
        body: messageText,
        media_url: mediaUrl,
        media_type: mediaType, // Para renderizar player/thumbnail corretamente no frontend
        status: 'delivered',
        provider_message_id: messageId,
        created_at: new Date(timestamp).toISOString(),
        reply_to_id: replyToLocalId,
        reply_to_message_id: quotedMessageId,
        is_forwarded: isForwarded,
      })
      .select()
      .single();

    if (messageError) {
      console.error('❌ Error saving incoming message:', messageError);
      console.error('❌ Message data:', {
        org_id: contact.org_id,
        conversation_id: conversation.id,
        contact_id: contact.id,
        direction: 'in',
        provider_message_id: messageId
      });
      return;
    }

    console.log('✅ Incoming message saved successfully:', {
      messageId: savedMessage.id,
      providerMessageId: messageId,
      conversationId: conversation.id
    });

    // Fase 68-03 INBOX-16: máquina de estados — só reabre se estava fechado/resolvido/snoozed.
    // Preserva 'assigned' e 'pending' para não resetar atendimentos ativos.
    const reopenStatuses = ['closed', 'resolved', 'snoozed'];
    const inboundUpdatePayload: Record<string, unknown> = {
      last_message_at: new Date(timestamp).toISOString(),
      updated_at: new Date().toISOString(),
      is_read: false,
      deleted_at: null,
    };
    if (reopenStatuses.includes(conversation.status)) {
      inboundUpdatePayload.status = 'open';
      inboundUpdatePayload.snoozed_until = null;
    }
    // Update conversation
    await supabaseClient
      .from('conversations_crmecoup')
      .update(inboundUpdatePayload)
      .eq('id', conversation.id);

    console.log('✅ Message saved successfully:', savedMessage.id);

    // --- Fase 68-02 CAMPANHAS-16: tracking de replied para campanhas ---
    // Se o contato respondeu a uma mensagem de campanha nas ultimas 72h, incrementar replied_count
    // Idempotencia: flag replied_counted em metadata_json da mensagem de campanha
    try {
      const { data: campMsg } = await supabaseClient
        .from('messages_crmecoup')
        .select('id, campaign_id, metadata_json')
        .eq('conversation_id', conversation.id)
        .not('campaign_id', 'is', null)
        .eq('direction', 'out')
        .gte('created_at', new Date(Date.now() - 72 * 3600 * 1000).toISOString())
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (campMsg?.campaign_id && !(campMsg.metadata_json as any)?.replied_counted) {
        await supabaseClient.rpc('update_campaign_stats', {
          campaign_id_param: campMsg.campaign_id,
          stat_type: 'replied',
          increment: 1,
        });
        await supabaseClient
          .from('messages_crmecoup')
          .update({ metadata_json: { ...((campMsg.metadata_json as object) ?? {}), replied_counted: true } })
          .eq('id', campMsg.id);
        console.log(`📊 campaign_stats replied: campaign=${campMsg.campaign_id}`);
      }
    } catch (replyStatErr) {
      // Nao bloqueia o fluxo principal
      console.error('⚠️ campaign replied_count update failed (non-fatal):', replyStatErr);
    }
    // --- fim campaign replied tracking ---

    // --- 73-003: Auto opt-out por palavra-chave inbound ---
    // Palavras-chave de opt-out: match exato (trim+upper, sem acento) ou body que seja so a palavra.
    // Idempotente: ON CONFLICT DO NOTHING na supressao_list_crmecoup.
    try {
      const OPT_OUT_KEYWORDS = ['PARAR', 'SAIR', 'CANCELAR', 'DESCADASTRAR', 'STOP', 'UNSUBSCRIBE'];
      const normalizedBody = (messageText ?? '')
        .trim()
        .toUpperCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, ''); // remove acentos
      if (OPT_OUT_KEYWORDS.includes(normalizedBody) && contact?.phone) {
        const phone = normalizePhoneNumber(contact.phone);
        const { error: supErr } = await supabaseClient
          .from('suppression_list_crmecoup')
          .insert({
            org_id: contact.org_id,
            phone: phone || contact.phone,
            contact_id: contact.id,
            reason: 'opt_out_keyword',
            source: `inbound:${normalizedBody}`,
          });
        if (supErr && supErr.code !== '23505') { // ignorar unique violation
          console.error('⚠️ [opt-out] erro ao inserir supressao:', supErr.message);
        } else {
          console.log(`🚫 [opt-out] ${normalizedBody} de ${phone || contact.phone} → supressao_list`);
        }
      }
    } catch (optOutErr) {
      // Nao bloqueia fluxo principal
      console.error('⚠️ [opt-out] erro nao-fatal:', optOutErr);
    }
    // --- fim auto opt-out ---

    // --- HOAA-30-07: Mensagem automatica fora-do-horario ---
    // Nao aguarda nem re-throw: falha nao deve interromper fluxo normal
    await handleOutsideHoursAutoReply(supabaseClient, contact.org_id, conversation.id, channel.id);
    // --- fim outside-hours ---

    // --- HOAA-30-08 gatilho 2: Auto-assignment de novas conversas sem IA ---
    // Somente para conversas recem-criadas neste webhook (conversationWasCreated=true).
    // Se a org tem IA ativa, tryAutoAssignNewConversation retorna null e nada ocorre.
    // Nao re-throw: falha no auto-assign nao deve interromper o fluxo de mensagem.
    if (conversationWasCreated) {
      const assignedUserId = await tryAutoAssignNewConversation(
        supabaseClient,
        contact.org_id,
        conversation.id,
        'whatsapp',
        true
      );
      if (assignedUserId) {
        await sendTransitionMessage(
          supabaseClient,
          contact.org_id,
          conversation.id,
          'whatsapp',
          assignedUserId
        );
      }
    }
    // --- fim auto-assign ---

    // --- Fase 27-07: ai_question resume ---
    // Antes de qualquer trigger normal de automation, checa se
    // existe execução pausada aguardando resposta deste contact.
    // Se houver, retoma a execução em vez de disparar nova.
    try {
      const { data: pending, error: pendingErr } = await supabaseClient
        .from('automation_executions_crmecoup')
        .select('id, automation_id, awaiting_answer_node_id, context_snapshot')
        .eq('awaiting_contact_id', contact.id)
        .eq('status', 'paused')
        .not('awaiting_answer_node_id', 'is', null)
        .order('paused_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (pendingErr) {
        console.warn('⚠️ ai_question lookup error (non-fatal):', pendingErr.message);
      }

      if (pending) {
        // Fase 104 (guard de conversa): pula o resume se o snapshot pausado pertence a
        // uma conversa diferente da inbound atual (contact pode ter >1 conversa/canal).
        // ai_question/wait_until_time nao gravam conversation no snapshot — guard so
        // dispara pro no conversation (unico que grava).
        const snapConvId = pending.context_snapshot?.conversation?.id;
        const inboundConvId = conversation?.id;
        if (snapConvId && inboundConvId && snapConvId !== inboundConvId) {
          console.log('⏭️ Resume guard: conversa do snapshot diverge da inbound, pulando resume:', {
            executionId: pending.id,
            snapConvId,
            inboundConvId,
          });
        } else {
        console.log('🔁 Found paused execution awaiting answer:', {
          executionId: pending.id,
          awaitingNodeId: pending.awaiting_answer_node_id,
        });

        // Buscar config do nó pra saber extract_fields
        const { data: nodeRow } = await supabaseClient
          .from('automation_nodes_crmecoup')
          .select('config')
          .eq('id', pending.awaiting_answer_node_id)
          .single();

        const extractFields: string[] = Array.isArray(nodeRow?.config?.extract_fields)
          ? nodeRow.config.extract_fields
          : [];

        let extracted: Record<string, any> = { raw_answer: messageText };

        if (extractFields.length > 0 && messageText) {
          try {
            // Fase 68-03 AUTOMACOES-26: usar provider/modelo da config ativa da org
            // em vez de hardcodar 'openai'+'gpt-4o-mini'.
            const { data: aiCfg } = await supabaseClient
              .from('ai_configurations_crmecoup')
              .select('provider, model_name')
              .eq('org_id', contact.org_id)
              .eq('is_active', true)
              .limit(1)
              .maybeSingle();

            if (!aiCfg) {
              console.warn('⚠️ ai_question: nenhuma ai_configuration ativa para org', contact.org_id, '— usando fallback openai/gpt-4o-mini');
            }

            const aiProvider = aiCfg?.provider ?? 'openai';
            const aiModel = aiProvider === 'openai' ? 'gpt-4o-mini' : (aiCfg?.model_name ?? 'gpt-4o-mini');

            const prompt = `Da mensagem do usuário, extraia os seguintes campos como JSON: ${extractFields.join(', ')}.\nMensagem: "${messageText}"\nResponda APENAS com JSON válido.`;
            const { data: ai, error: aiErr } = await supabaseClient.functions.invoke('ai-chat-completion', {
              body: {
                org_id: contact.org_id,
                provider: aiProvider,
                model: aiModel,
                messages: [{ role: 'user', content: prompt }],
                max_tokens: 200,
                temperature: 0.1,
                response_format: { type: 'json_object' },
              },
            });
            if (aiErr) {
              console.warn('⚠️ ai-chat-completion error during extraction:', aiErr.message);
            } else {
              try {
                const raw = ai?.response ?? ai?.content ?? ai?.message ?? '{}';
                extracted = { ...extracted, ...JSON.parse(typeof raw === 'string' ? raw : JSON.stringify(raw)) };
              } catch (parseErr) {
                console.warn('⚠️ Failed to parse extraction JSON:', parseErr);
              }
            }
          } catch (extractErr) {
            console.warn('⚠️ Extraction step failed (non-fatal):', extractErr);
          }
        }

        // Restaurar context_snapshot e mesclar campos extraídos
        const ctx: any = pending.context_snapshot || {};
        ctx.variables = { ...(ctx.variables || {}), ...extracted };

        // Fase 28-01: claim atômico via UPDATE condicional.
        // Só invoca o executor se ESTA chamada conseguiu virar
        // o status de paused → running. Se outra chamada (cron de
        // timeout, ou outro webhook concorrente) já pegou, o
        // .eq('status', 'paused') filtra zero linhas e a gente
        // aborta sem disparar invoke duplicado.
        const { data: claimed, error: claimErr } = await supabaseClient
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
          console.error('❌ Error claiming paused execution:', claimErr);
        } else if (!claimed) {
          console.log('🔒 Resume claim lost (another worker picked it):', pending.id);
        } else {
          // Disparar executor com resume_from_node_id
          const { error: invokeErr } = await supabaseClient.functions.invoke('automation-executor', {
            body: {
              automation_id: pending.automation_id,
              execution_id: pending.id,
              org_id: contact.org_id,
              trigger_data: {
                resume_from_node_id: pending.awaiting_answer_node_id,
                answer_received: true,
                // Fase 104: correlacao de clique (uazapi nao tem metadata estruturada —
                // botao vem como texto cru, sem interactive_id/title).
                raw_answer: messageText,
                interactive_id: null,
                interactive_title: null,
              },
              context: ctx,
            },
          });

          if (invokeErr) {
            console.error('❌ Error invoking automation-executor for resume:', invokeErr);
          } else {
            console.log('✅ Automation execution resumed from ai_question:', pending.id);
          }
        }
        }
      }
    } catch (resumeErr) {
      // Não quebra fluxo normal de mensagem se algo falhar no resume.
      console.error('⚠️ ai_question resume block failed (non-fatal):', resumeErr);
    }
    // --- fim ai_question resume ---

    // -------------------------------------------------------------------------
    // Fase 70-06: fan-out para orgs que compartilham a mesma instancia UazAPI
    //
    // Com flag OFF em todas as orgs secundarias: allMatches.length === 1 OU
    // nenhuma extra tem flag ON -> fanoutTargets = [] -> nada roda -> ZERO regressao.
    //
    // Com flag ON em org B: a mensagem e clonada para B (contact/conversation proprios
    // da org B, dedup por provider_message_id+conversation_id garante idempotencia).
    //
    // ESCOPO: somente inbound (isFromMe=false). Outgoing nao sofre fan-out.
    // -------------------------------------------------------------------------
    try {
      const allMatches = await findAllChannelsByIdentifier(supabaseClient, webhookToken, webhookInstanceName);
      const flagCache = new Map<string, boolean>();

      if (allMatches.length > 1) {
        // Orgs extras (alem da primaria que ja foi processada acima)
        const extras = allMatches.filter((ch: any) => ch.id !== channel.id);
        const fanoutOrgs: string[] = [];

        for (const extraChannel of extras) {
          const enabled = await isFanoutEnabled(supabaseClient, extraChannel.org_id, flagCache);
          if (!enabled) {
            console.log('[fanout] org', extraChannel.org_id, 'flag OFF — skipping');
            continue;
          }

          console.log('[fanout] org', extraChannel.org_id, 'flag ON — clonando mensagem para canal', extraChannel.id);

          try {
            // Clone: contact e conversation proprios da org extra
            const extraContact = await findOrCreateContact(supabaseClient, senderPhone, senderName, extraChannel.org_id);
            if (!extraContact) {
              console.error('[fanout] falha ao criar contato para org', extraChannel.org_id);
              continue;
            }

            const extraConvResult = await findOrCreateConversation(supabaseClient, extraContact, extraChannel);
            if (!extraConvResult) {
              console.error('[fanout] falha ao criar conversa para org', extraChannel.org_id);
              continue;
            }
            const extraConv = extraConvResult.conversation;
            const extraConvCreated = extraConvResult.created;

            // Dedup por provider_message_id + conversation_id (por org)
            const { data: existingMsg } = await supabaseClient
              .from('messages_crmecoup')
              .select('id')
              .eq('provider_message_id', messageId)
              .eq('conversation_id', extraConv.id)
              .maybeSingle();

            if (existingMsg) {
              console.log('[fanout] mensagem ja existe na org', extraChannel.org_id, '(idempotente)');
              continue;
            }

            // Quote lookup na org extra
            let extraReplyToLocalId: string | null = null;
            if (quotedMessageId) {
              const { data: quotedMsgExtra } = await supabaseClient
                .from('messages_crmecoup')
                .select('id')
                .eq('provider_message_id', quotedMessageId)
                .eq('org_id', extraContact.org_id)
                .maybeSingle();
              extraReplyToLocalId = quotedMsgExtra?.id || null;
            }

            const { error: fanoutMsgErr } = await supabaseClient
              .from('messages_crmecoup')
              .insert({
                org_id: extraContact.org_id,
                conversation_id: extraConv.id,
                contact_id: extraContact.id,
                direction: 'in',
                body: messageText,
                media_url: mediaUrl,
                media_type: mediaType,
                status: 'delivered',
                provider_message_id: messageId,
                created_at: new Date(timestamp).toISOString(),
                reply_to_id: extraReplyToLocalId,
                reply_to_message_id: quotedMessageId,
                is_forwarded: isForwarded,
              });

            if (fanoutMsgErr) {
              console.error('[fanout] erro ao salvar mensagem na org', extraChannel.org_id, fanoutMsgErr);
              continue;
            }

            // Update conversa na org extra
            const extraReopenStatuses = ['closed', 'resolved', 'snoozed'];
            const extraUpdate: Record<string, unknown> = {
              last_message_at: new Date(timestamp).toISOString(),
              updated_at: new Date().toISOString(),
              is_read: false,
              deleted_at: null,
            };
            if (extraReopenStatuses.includes(extraConv.status)) {
              extraUpdate.status = 'open';
              extraUpdate.snoozed_until = null;
            }
            await supabaseClient
              .from('conversations_crmecoup')
              .update(extraUpdate)
              .eq('id', extraConv.id);

            // Outside hours para org extra
            await handleOutsideHoursAutoReply(supabaseClient, extraContact.org_id, extraConv.id, extraChannel.id);

            // Auto-assign para conversas novas na org extra
            if (extraConvCreated) {
              const extraAssigned = await tryAutoAssignNewConversation(
                supabaseClient,
                extraContact.org_id,
                extraConv.id,
                'whatsapp',
                true
              );
              if (extraAssigned) {
                await sendTransitionMessage(supabaseClient, extraContact.org_id, extraConv.id, 'whatsapp', extraAssigned);
              }
            }

            fanoutOrgs.push(extraChannel.org_id);
            console.log('[fanout] mensagem clonada para org', extraChannel.org_id, 'conversa', extraConv.id);
          } catch (fanoutChannelErr) {
            // Falha numa org nao impede as outras nem a org primaria
            console.error('[fanout] erro ao processar canal extra', extraChannel.id, fanoutChannelErr);
          }
        }

        // RV-007: registrar orgs afetadas em coluna DEDICADA (fanout_orgs), não em error_text.
        console.log('[fanout] orgs afetadas:', fanoutOrgs.join(', '), '(eventRowId:', eventRowId, ')');
        if (eventRowId) {
          try {
            await supabaseClient
              .from('uazapi_webhook_events_crmecoup')
              .update({ fanout_orgs: fanoutOrgs })
              .eq('id', eventRowId);
          } catch (_) { /* nao bloqueia */ }
        }
      }
    } catch (fanoutErr) {
      // Fan-out nunca quebra o processamento primario
      console.error('[fanout] erro geral (nao bloqueia):', fanoutErr);
    }
    // --- fim fan-out (70-06) ---

  } catch (error) {
    console.error('❌ Error in handleIncomingMessage:', error);
    // Fase 70-05: marcar evento como failed quando handleIncomingMessage lanca excecao
    if (eventRowId) {
      try {
        await supabaseClient
          .from('uazapi_webhook_events_crmecoup')
          .update({
            status: 'failed',
            error_text: error instanceof Error ? error.message : String(error),
            attempts: 1,
          })
          .eq('id', eventRowId);
      } catch (_) { /* nao bloqueia */ }
    }
  }
}

// FUNÇÃO: Download de mídia via UazAPI - ENDPOINT OFICIAL CORRIGIDO
async function downloadMediaViaUazAPI(supabaseClient: any, messageId: any, mediaType: any, mimetype: any, webhookToken?: string, webhookInstanceName?: string) {
  try {
    // Buscar configurações do canal UazAPI usando identificadores
    const channel = await findChannelByIdentifier(supabaseClient, webhookToken, webhookInstanceName);

    if (!channel) {
      throw new Error('No UazAPI channel found');
    }

    console.log('✅ Using channel for media download:', channel.id, 'from org:', channel.org_id);
    
    const { base_url } = channel.config_json;
    const token = await getUazToken(channel); // Fase 82-01: tolerante token_encrypted/legado
    if (!token || !base_url) {
      throw new Error('Missing UazAPI credentials');
    }
    
    console.log('📡 Calling UazAPI message/download endpoint...');
    console.log('🔑 Original MessageId:', messageId);
    
    // Extrair apenas o ID da mensagem (remover prefixos se existirem)
    // Formato esperado: "555194821719:3EB0AA74056CCFEAF9DCFF" -> "3EB0AA74056CCFEAF9DCFF"
    let cleanMessageId = messageId;
    if (messageId.includes(':')) {
      cleanMessageId = messageId.split(':')[1];
    }
    console.log('🔑 Clean MessageId:', cleanMessageId);
    
    // Payload correto conforme documentação UazAPI
    const requestBody = {
      id: cleanMessageId,
      return_base64: false,   // Conforme exemplo fornecido
      generate_mp3: false,    // Não converter áudio para MP3
      return_link: false,     // Não retornar apenas link
      transcribe: false       // Não transcrever áudio
    };
    
    console.log('📡 Request body:', JSON.stringify(requestBody, null, 2));
    
    // Usar endpoint oficial: /message/download
    const response = await fetch(`${base_url}/message/download`, {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        'token': token
      },
      body: JSON.stringify(requestBody)
    });
    
    console.log('📡 UazAPI response status:', response.status, response.statusText);
    
    if (!response.ok) {
      const errorText = await response.text();
      console.error('❌ UazAPI error response:', errorText);
      throw new Error(`UazAPI media download failed: ${response.status} - ${errorText}`);
    }
    
    const result = await response.json();
    // Debug verbose atras de env var pra nao poluir logs prod (119 entradas/48h antes).
    if (Deno.env.get('DEBUG_MEDIA') === 'true') {
      console.log('📥 UazAPI download result keys:', Object.keys(result));
      console.log('📥 UazAPI download FULL result:', JSON.stringify(result, null, 2));
    }

    // Verificar diferentes formatos de resposta possíveis
    let mediaData = null;
    let mediaUrl = null;
    
    // Formato 1: Base64 data (inclui base64Data que e o campo oficial da UazAPI)
    if (result.data || result.base64 || result.base64Data || result.media || result.file) {
      mediaData = result.data || result.base64 || result.base64Data || result.media || result.file;
      console.log('📦 Got base64/binary data from UazAPI, length:', mediaData?.length || 0);

      // Prefer mimetype vindo da resposta da UazAPI (mais confiavel que o default)
      const effectiveMimetype = result.mimetype || mimetype;
      return await uploadBase64ToStorage(
        supabaseClient,
        mediaData,
        messageId,
        effectiveMimetype
      );
    }
    
    // Formato 2: URL direta
    if (result.fileURL || result.url || result.mediaUrl || result.downloadUrl || result.link) {
      mediaUrl = result.fileURL || result.url || result.mediaUrl || result.downloadUrl || result.link;
      console.log('🔗 Got direct URL from UazAPI:', mediaUrl);

      // Prefer mimetype vindo da resposta da UazAPI (mais confiavel que o default)
      const effectiveMimetype = result.mimetype || mimetype;
      return await reuploadMediaToOurStorage(
        supabaseClient,
        mediaUrl,
        messageId,
        effectiveMimetype
      );
    }
    
    // Formato 3: Buffer/ArrayBuffer
    if (result.buffer) {
      console.log('📦 Got buffer data from UazAPI');
      
      return await uploadBufferToStorage(
        supabaseClient,
        result.buffer,
        messageId,
        mimetype
      );
    }
    
    // Formato 4: Nested content
    if (result.content && typeof result.content === 'object') {
      console.log('🔍 Checking nested content:', Object.keys(result.content));
      const content = result.content;
      
      if (content.data || content.base64 || content.media || content.file) {
        mediaData = content.data || content.base64 || content.media || content.file;
        console.log('📦 Got nested base64/binary data, length:', mediaData?.length || 0);
        
        return await uploadBase64ToStorage(
          supabaseClient,
          mediaData,
          messageId,
          mimetype
        );
      }
      
      if (content.url || content.mediaUrl || content.downloadUrl || content.link) {
        mediaUrl = content.url || content.mediaUrl || content.downloadUrl || content.link;
        console.log('🔗 Got nested URL:', mediaUrl);
        
        return await reuploadMediaToOurStorage(
          supabaseClient,
          mediaUrl,
          messageId,
          mimetype
        );
      }
    }
    
    // Se chegou até aqui, não encontrou mídia na resposta
    console.log('❓ UazAPI response structure not recognized');
    console.log('Full result keys:', Object.keys(result));
    console.log('Full result:', JSON.stringify(result, null, 2));
    throw new Error('UazAPI response does not contain recognizable media data');
    
  } catch (error) {
    console.error('❌ UazAPI media download error:', error);
    throw error;
  }
}

// FUNÇÃO MELHORADA: Re-upload com mais logs
async function reuploadMediaToOurStorage(supabaseClient: any, mediaUrl: any, messageId: any, mimetype: any) {
  try {
    console.log('⬇️ Downloading media from UazAPI URL...');
    console.log('🔗 URL:', mediaUrl);
    
    // Baixar mídia. ssrfSafeFetch valida a URL (mediaUrl vem do payload) e re-valida
    // cada redirect → fecha SSRF mesmo se a fonte mandar URL/redirect p/ IP interno.
    const response = await ssrfSafeFetch(String(mediaUrl), {}, { allowHttp: true });
    console.log('📡 Download response:', response.status, response.statusText);
    
    if (!response.ok) {
      throw new Error(`Failed to download media: ${response.status} ${response.statusText}`);
    }
    
    const mediaData = await response.arrayBuffer();
    console.log('📥 Downloaded media size:', mediaData.byteLength, 'bytes');
    
    // Verificar se é realmente uma imagem (não HTML de erro)
    const first100Bytes = new Uint8Array(mediaData.slice(0, 100));
    const headerString = Array.from(first100Bytes, byte => String.fromCharCode(byte)).join('');
    
    if (headerString.includes('<html') || headerString.includes('<!DOCTYPE')) {
      console.log('❌ Downloaded content appears to be HTML, not media');
      throw new Error('Downloaded content is HTML, not media file');
    }
    
    // Upload para nosso storage
    const extension = getFileExtension(mimetype);
    const fileName = `wa-media-${messageId}-${Date.now()}.${extension}`;
    const filePath = `media/whatsapp/full/${fileName}`;
    
    console.log('📤 Uploading to storage:', filePath);
    
    const { data: uploadData, error: uploadError } = await supabaseClient.storage
      .from('media-files')
      .upload(filePath, mediaData, {
        contentType: mimetype,
        upsert: false
      });
      
    if (uploadError) {
      console.error('❌ Storage upload error:', uploadError);
      throw uploadError;
    }
    
    // Obter URL pública
    const { data: urlData } = supabaseClient.storage
      .from('media-files')
      .getPublicUrl(filePath);
      
    console.log('✅ Media re-uploaded to our storage:', urlData.publicUrl);
    return urlData.publicUrl;
    
  } catch (error) {
    console.error('❌ Re-upload error:', error);
    throw error;
  }
}

// NOVA FUNÇÃO: Upload de buffer para storage
async function uploadBufferToStorage(supabaseClient: any, bufferData: any, messageId: any, mimetype: any) {
  try {
    console.log('📤 Uploading buffer to storage...');
    
    // Converter buffer para Uint8Array se necessário
    let arrayBuffer;
    if (bufferData instanceof ArrayBuffer) {
      arrayBuffer = bufferData;
    } else if (Array.isArray(bufferData)) {
      arrayBuffer = new Uint8Array(bufferData).buffer;
    } else {
      throw new Error('Unsupported buffer format');
    }
    
    console.log('📦 Buffer size:', arrayBuffer.byteLength, 'bytes');
    
    // Upload para storage
    const extension = getFileExtension(mimetype);
    const fileName = `wa-media-${messageId}-${Date.now()}.${extension}`;
    const filePath = `media/whatsapp/full/${fileName}`;
    
    const { data: uploadData, error: uploadError } = await supabaseClient.storage
      .from('media-files')
      .upload(filePath, arrayBuffer, {
        contentType: mimetype,
        upsert: false
      });
      
    if (uploadError) {
      throw uploadError;
    }
    
    // Obter URL pública
    const { data: urlData } = supabaseClient.storage
      .from('media-files')
      .getPublicUrl(filePath);
      
    console.log('✅ Buffer uploaded to storage:', urlData.publicUrl);
    return urlData.publicUrl;
    
  } catch (error) {
    console.error('❌ Buffer upload error:', error);
    throw error;
  }
}

// FUNÇÃO: Upload de base64 para storage
async function uploadBase64ToStorage(supabaseClient: any, base64Data: any, messageId: any, mimetype: any) {
  try {
    // Decodificar base64
    const binaryString = atob(base64Data);
    const bytes = new Uint8Array(binaryString.length);
    for(let i = 0; i < binaryString.length; i++){
      bytes[i] = binaryString.charCodeAt(i);
    }
    
    // Upload para storage
    const extension = getFileExtension(mimetype);
    const fileName = `wa-media-${messageId}-${Date.now()}.${extension}`;
    const filePath = `media/whatsapp/full/${fileName}`;
    
    const { data: uploadData, error: uploadError } = await supabaseClient.storage
      .from('media-files')
      .upload(filePath, bytes, {
        contentType: mimetype,
        upsert: false
      });
      
    if (uploadError) {
      throw uploadError;
    }
    
    // Obter URL pública
    const { data: urlData } = supabaseClient.storage
      .from('media-files')
      .getPublicUrl(filePath);
      
    return urlData.publicUrl;
  } catch (error) {
    console.error('Base64 upload error:', error);
    throw error;
  }
}

// Função auxiliar para upload de thumbnail
async function uploadThumbnailToStorage(supabaseClient: any, base64Thumbnail: any, messageId: any) {
  try {
    const binaryString = atob(base64Thumbnail);
    const bytes = new Uint8Array(binaryString.length);
    for(let i = 0; i < binaryString.length; i++){
      bytes[i] = binaryString.charCodeAt(i);
    }
    
    const fileName = `wa-thumb-${messageId}-${Date.now()}.jpg`;
    const filePath = `media/whatsapp/thumbnails/${fileName}`;
    
    const { data: uploadData, error: uploadError } = await supabaseClient.storage
      .from('media-files')
      .upload(filePath, bytes, {
        contentType: 'image/jpeg',
        upsert: false
      });
      
    if (uploadError) {
      throw uploadError;
    }
    
    const { data: urlData } = supabaseClient.storage
      .from('media-files')
      .getPublicUrl(filePath);
      
    return urlData.publicUrl;
  } catch (error) {
    console.error('Thumbnail upload error:', error);
    throw error;
  }
}

function getFileExtension(mimetype: any) {
  const extensions = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'video/mp4': 'mp4',
    'video/quicktime': 'mov',
    'video/webm': 'webm',
    'audio/mpeg': 'mp3',
    'audio/mp3': 'mp3',
    'audio/mp4': 'm4a',
    'audio/aac': 'aac',
    'audio/ogg': 'ogg',
    'audio/ogg; codecs=opus': 'ogg',
    'audio/opus': 'opus',
    'audio/webm': 'webm',
    'audio/wav': 'wav',
    'audio/x-wav': 'wav',
    'application/pdf': 'pdf'
  };
  // Strip codec parameters if present (e.g., "audio/ogg; codecs=opus")
  const base = typeof mimetype === 'string' ? mimetype.split(';')[0].trim() : '';
  return extensions[mimetype] || extensions[base] || 'bin';
}

/**
 * Normaliza o tipo de midia recebido do UazAPI para valores canonicos.
 * UazAPI pode enviar: 'image', 'video', 'audio', 'ptt', 'myaudio', 'document', 'sticker',
 * ou chaves legadas 'ImageMessage', 'VideoMessage', 'AudioMessage', 'DocumentMessage', etc.
 * Tambem considera o mimetype como fallback quando o mediaType nao vier.
 */
function normalizeMediaType(rawMediaType: any, mimetype: any) {
  if (rawMediaType) {
    const lower = String(rawMediaType).toLowerCase();
    if (lower.includes('image') || lower === 'sticker') return 'image';
    if (lower.includes('video')) return 'video';
    if (lower.includes('audio') || lower === 'ptt' || lower === 'myaudio' || lower === 'voice') return 'audio';
    if (lower.includes('document') || lower === 'file') return 'document';
  }
  if (mimetype) {
    const m = String(mimetype).toLowerCase();
    if (m.startsWith('image/')) return 'image';
    if (m.startsWith('video/')) return 'video';
    if (m.startsWith('audio/')) return 'audio';
  }
  return 'document';
}

function getDefaultMimetype(mediaType: any) {
  // Aceita tanto valores canonicos normalizados quanto legados (para compatibilidade).
  const normalized = typeof mediaType === 'string' ? mediaType.toLowerCase() : '';
  if (normalized === 'image' || normalized === 'imagemessage' || normalized === 'sticker') return 'image/jpeg';
  if (normalized === 'video' || normalized === 'videomessage') return 'video/mp4';
  if (normalized === 'audio' || normalized === 'ptt' || normalized === 'myaudio' || normalized === 'audiomessage' || normalized === 'voice') return 'audio/ogg';
  if (normalized === 'document' || normalized === 'documentmessage' || normalized === 'file') return 'application/octet-stream';
  return 'application/octet-stream';
}

function getMediaDescription(mediaType: any, hasMedia: any) {
  const normalized = typeof mediaType === 'string' ? mediaType.toLowerCase() : '';
  const key = (() => {
    if (normalized === 'image' || normalized === 'imagemessage' || normalized === 'sticker') return 'image';
    if (normalized === 'video' || normalized === 'videomessage') return 'video';
    if (normalized === 'audio' || normalized === 'ptt' || normalized === 'myaudio' || normalized === 'audiomessage' || normalized === 'voice') return 'audio';
    if (normalized === 'document' || normalized === 'documentmessage' || normalized === 'file') return 'document';
    return null;
  })();

  if (hasMedia) {
    const descriptions = {
      image: '📷 Imagem',
      video: '🎥 Vídeo',
      audio: '🎵 Áudio',
      document: '📄 Documento'
    };
    return (key && descriptions[key]) || '📎 Mídia';
  }

  const descriptions = {
    image: '📷 Imagem (carregando...)',
    video: '🎥 Vídeo (carregando...)',
    audio: '🎵 Áudio',
    document: '📄 Documento'
  };
  return (key && descriptions[key]) || '📎 Mídia';
}

/**
 * Handle presence/typing events from UazAPI.
 *
 * UazAPI sends events when a contact starts/stops typing or recording audio.
 * We translate these into Supabase Realtime broadcast events that the frontend
 * subscribes to via the TypingIndicator component.
 */
async function handlePresenceEvent(
  supabaseClient: any,
  webhookData: any,
  webhookToken?: string,
  webhookInstanceName?: string
) {
  try {
    // Extract presence fields — UazAPI nests these differently in v2
    const chatId =
      webhookData.chatid ||
      webhookData.chat?.wa_chatid ||
      webhookData.presence?.chatid ||
      webhookData.data?.chatid ||
      webhookData.id;

    const presence =
      webhookData.presence?.state ||
      webhookData.presence ||
      webhookData.state ||
      webhookData.data?.presence ||
      webhookData.data?.state;

    if (!chatId || !presence) {
      console.log('⚠️ Invalid presence event — missing chatid or state', {
        keys: Object.keys(webhookData),
      });
      return;
    }

    // Normalize presence state: UazAPI uses "composing" (typing), "recording" (audio), "paused", "available", "unavailable"
    const normalizedPresence = String(presence).toLowerCase();
    const isActive =
      normalizedPresence === 'composing' ||
      normalizedPresence === 'typing' ||
      normalizedPresence === 'recording';

    // Find the channel to resolve conversation
    const channel = await findChannelByIdentifier(supabaseClient, webhookToken, webhookInstanceName);
    if (!channel) {
      console.log('⚠️ No channel found for presence event');
      return;
    }

    // Extract phone from chatId (strip @s.whatsapp.net etc)
    const phone = extractPhoneNumber(chatId);
    if (!phone) return;

    // Look up contact + conversation for this phone
    const phoneVariations = getPhoneVariations(normalizePhoneNumber(phone));
    const { data: contacts } = await supabaseClient
      .from('contacts_crmecoup')
      .select('id')
      .in('phone', phoneVariations)
      .eq('org_id', channel.org_id)
      .limit(1);

    const contactId = contacts?.[0]?.id;
    if (!contactId) {
      console.log('⚠️ No contact found for presence phone:', phone);
      return;
    }

    const { data: conversations } = await supabaseClient
      .from('conversations_crmecoup')
      .select('id')
      .eq('contact_id', contactId)
      .eq('channel_id', channel.id)
      .is('deleted_at', null)
      .limit(1);

    const conversationId = conversations?.[0]?.id;
    if (!conversationId) {
      console.log('⚠️ No conversation found for presence event');
      return;
    }

    // Broadcast via Supabase Realtime to the conversation's typing channel.
    // The frontend subscribes to `typing:{conversationId}` via useTypingPresence.
    const broadcastChannel = supabaseClient.channel(`typing:${conversationId}`);
    await broadcastChannel.subscribe();
    await broadcastChannel.send({
      type: 'broadcast',
      event: 'contact_presence',
      payload: {
        conversation_id: conversationId,
        contact_id: contactId,
        state: normalizedPresence,
        is_typing: isActive,
        timestamp: Date.now(),
      },
    });
    supabaseClient.removeChannel(broadcastChannel);

    console.log('✅ Presence broadcast sent:', {
      conversationId,
      state: normalizedPresence,
      isActive,
    });
  } catch (error) {
    console.error('❌ Error handling presence event:', error);
  }
}

async function handleMessageStatus(supabaseClient: any, webhookData: any) {
  try {
    // UazAPI v2 nests status fields in multiple ways — try all paths
    const messageId =
      webhookData.message?.id ||
      webhookData.message?.messageid ||
      webhookData.messageId ||
      webhookData.messageid ||
      webhookData.id ||
      webhookData.data?.id ||
      webhookData.data?.messageid;

    const rawStatus =
      webhookData.message?.status ||
      webhookData.status ||
      webhookData.data?.status ||
      webhookData.messageStatus;

    if (!messageId || !rawStatus) {
      console.log('⚠️ Invalid status update - missing messageId or status', {
        keys: Object.keys(webhookData),
        messageId,
        rawStatus,
      });
      return;
    }

    // --- Fase 5: Delete handling ---
    // UazAPI envia messages_update com status='DELETED' quando mensagem e apagada pelo usuario
    if (rawStatus && String(rawStatus).toUpperCase() === 'DELETED') {
      console.log('🗑️ Delete event for message:', messageId);
      const { error: delErr } = await supabaseClient
        .from('messages_crmecoup')
        .update({ deleted_at: new Date().toISOString() })
        .eq('provider_message_id', messageId);
      if (delErr) {
        console.error('❌ Error soft-deleting message:', delErr);
      } else {
        console.log('✅ Message soft-deleted:', messageId);
      }
      return;
    }
    // --- fim Delete handling ---

    // --- Fase 5: Edit handling ---
    const editedText: string | null =
      webhookData.message?.edited ||
      webhookData.edited ||
      webhookData.data?.edited ||
      null;
    if (editedText && typeof editedText === 'string' && editedText.trim() !== '') {
      console.log('✏️ Edit event for message:', messageId);
      // Buscar body atual para salvar em edit_history
      const { data: current } = await supabaseClient
        .from('messages_crmecoup')
        .select('id, body, edit_history')
        .eq('provider_message_id', messageId)
        .maybeSingle();
      if (!current) {
        console.log('⚠️ Edit target not found:', messageId);
        return;
      }
      const history: Array<{ previous_body: string; edited_at: string }> =
        Array.isArray(current.edit_history) ? current.edit_history : [];
      const nextHistory = [...history, { previous_body: current.body, edited_at: new Date().toISOString() }];
      const { error: editErr } = await supabaseClient
        .from('messages_crmecoup')
        .update({
          body: editedText,
          edited_at: new Date().toISOString(),
          edit_history: nextHistory,
        })
        .eq('id', current.id);
      if (editErr) {
        console.error('❌ Error updating edited message:', editErr);
      } else {
        console.log('✅ Message edited:', messageId);
      }
      return;
    }
    // --- fim Edit handling ---

    const mappedStatus = mapUazApiStatus(rawStatus);

    // Only progress status forward: queued -> sent -> delivered -> read
    // Never regress (e.g., from 'read' back to 'sent')
    const statusRank: Record<string, number> = {
      queued: 0,
      sending: 1,
      sent: 2,
      delivered: 3,
      read: 4,
      failed: 5,
    };

    const { data: existing } = await supabaseClient
      .from('messages_crmecoup')
      .select('id, status, campaign_id')
      .eq('provider_message_id', messageId)
      .maybeSingle();

    if (!existing) {
      console.log('⚠️ Status update for unknown message:', messageId);
      return;
    }

    const currentRank = statusRank[existing.status] ?? 0;
    const newRank = statusRank[mappedStatus] ?? 0;

    if (newRank < currentRank && mappedStatus !== 'failed') {
      console.log('⏭️ Skipping status regression:', {
        messageId,
        current: existing.status,
        attempted: mappedStatus,
      });
      return;
    }

    const { error } = await supabaseClient
      .from('messages_crmecoup')
      .update({ status: mappedStatus })
      .eq('id', existing.id);

    if (error) {
      console.error('❌ Error updating message status:', error);
    } else {
      console.log('✅ Message status updated:', { messageId, rawStatus, mappedStatus });

      // Fase 68-02 CAMPANHAS-16: alimentar metricas de campanha
      // Atualizar delivered_count/read_count apenas se mensagem pertence a campanha
      // e o status NOVO e diferente do anterior (evitar dupla contagem em retries de webhook)
      if (existing.campaign_id && (mappedStatus === 'delivered' || mappedStatus === 'read') && mappedStatus !== existing.status) {
        try {
          await supabaseClient.rpc('update_campaign_stats', {
            campaign_id_param: existing.campaign_id,
            stat_type: mappedStatus,
            increment: 1,
          });
          console.log(`📊 campaign_stats updated: campaign=${existing.campaign_id} stat=${mappedStatus}`);
        } catch (statErr) {
          // Nao bloqueia o fluxo principal
          console.error('⚠️ update_campaign_stats failed (non-fatal):', statErr);
        }
      }
    }
  } catch (error) {
    console.error('❌ Error handling message status:', error);
  }
}

async function findOrCreateContact(supabaseClient: any, phone: any, name: any, orgId: any) {
  try {
    // Validate phone before processing - reject numbers that are too long (likely WhatsApp LIDs)
    const digitsOnly = phone.replace(/\D/g, '');
    if (digitsOnly.length > 15) {
      console.error('Rejecting invalid phone number (too many digits):', { phone, length: digitsOnly.length });
      return null;
    }

    // Normalizar telefone usando a função utilitária
    const normalizedPhone = normalizePhoneNumber(phone);
    console.log('Phone normalization:', { original: phone, normalized: normalizedPhone });
    
    // Buscar contato existente por todas as variações possíveis
    const phoneVariations = getPhoneVariations(normalizedPhone);
    console.log('🔍 Searching for contact with phone variations:', phoneVariations);
    
    const { data: existingContacts } = await supabaseClient
      .from('contacts_crmecoup')
      .select('*')
      .in('phone', phoneVariations)
      .eq('org_id', orgId);

    const existingContact = existingContacts?.[0]; // Pegar o primeiro encontrado

    if (existingContact) {
      // Fase 68-03 INBOX-30: só sobrescrever nome se o atual for placeholder.
      // Nomes editados manualmente pelo agente NÃO devem ser sobrescritos pelo pushName.
      console.log('✅ Found existing contact:', existingContact.id, 'with phone:', existingContact.phone);

      const isPlaceholder =
        !existingContact.name ||
        /^Contato \d+/.test(existingContact.name) ||
        existingContact.name === existingContact.phone ||
        /^\d+$/.test(existingContact.name);

      if (name && name !== existingContact.name && isPlaceholder) {
        const { data: updatedContact } = await supabaseClient
          .from('contacts_crmecoup')
          .update({ name })
          .eq('id', existingContact.id)
          .select()
          .single();
        return updatedContact || existingContact;
      }
      
      // Se o telefone não está normalizado, atualizar para a versão normalizada
      if (existingContact.phone !== normalizedPhone) {
        console.log('🔄 Updating phone to normalized version:', normalizedPhone);
        const { data: updatedContact } = await supabaseClient
          .from('contacts_crmecoup')
          .update({ phone: normalizedPhone })
          .eq('id', existingContact.id)
          .select()
          .single();
        return updatedContact || existingContact;
      }
      
      return existingContact;
    }

    // Use provided orgId or get default organization
    let targetOrgId = orgId;
    if (!targetOrgId) {
      const { data: orgs } = await supabaseClient
        .from('organizations_crmecoup')
        .select('id')
        .limit(1);
      
      if (!orgs || orgs.length === 0) {
        console.error('No organizations found');
        return null;
      }
      targetOrgId = orgs[0].id;
    }

    console.log('Using org_id for contact:', targetOrgId);

    // Create new contact. Se der conflito com UNIQUE(org_id, phone),
    // significa que outra chamada concorrente já criou — re-busca.
    const { data: newContact, error } = await supabaseClient
      .from('contacts_crmecoup')
      .insert({
        name: name || `Contato ${normalizedPhone.slice(-4)}`,
        phone: normalizedPhone,
        org_id: targetOrgId,
        external_id: phone // Store original phone format
      })
      .select()
      .single();

    if (error) {
      // 23505 = unique_violation — race condition contra outra chamada concorrente
      if (error.code === '23505') {
        console.log('🏁 Race condition em findOrCreateContact — re-buscando contato criado por outra chamada');
        const { data: raced } = await supabaseClient
          .from('contacts_crmecoup')
          .select('*')
          .eq('org_id', targetOrgId)
          .eq('phone', normalizedPhone)
          .single();
        if (raced) return raced;
      }
      console.error('Error creating contact:', error);
      return null;
    }

    console.log('New contact created:', newContact.id);
    return newContact;
  } catch (error) {
    console.error('Error in findOrCreateContact:', error);
    return null;
  }
}

// HOAA-30-08: retorna { conversation, created } para que o caller saiba se a conversa e nova
async function findOrCreateConversation(supabaseClient: any, contact: any, channel: any): Promise<{ conversation: any; created: boolean } | null> {
  try {
    console.log('Creating conversation for contact:', contact.id, 'and channel:', channel.id);

    // Try to find existing conversation
    const { data: existingConversation } = await supabaseClient
      .from('conversations_crmecoup')
      .select('*')
      .eq('contact_id', contact.id)
      .eq('channel_id', channel.id)
      .maybeSingle();

    if (existingConversation) {
      // Fase 62 INBOX-02/05: conversa soft-deletada reusada DEVE ressuscitar,
      // senao a mensagem cai invisivel (fetchConversations filtra deleted_at).
      if (existingConversation.deleted_at) {
        await supabaseClient
          .from('conversations_crmecoup')
          .update({ deleted_at: null, status: 'open' })
          .eq('id', existingConversation.id);
        existingConversation.deleted_at = null;
        existingConversation.status = 'open';
        console.log('♻️ Conversa soft-deletada ressuscitada (undelete):', existingConversation.id);
      }
      return { conversation: existingConversation, created: false };
    }

    // Create new conversation
    const { data: newConversation, error } = await supabaseClient
      .from('conversations_crmecoup')
      .insert({
        contact_id: contact.id,
        channel_id: channel.id,
        org_id: contact.org_id,
        status: 'open'
      })
      .select()
      .single();

    if (error) {
      console.error('Error creating conversation:', error);
      return null;
    }

    console.log('New conversation created:', newConversation.id);
    return { conversation: newConversation, created: true };
  } catch (error) {
    console.error('Error in findOrCreateConversation:', error);
    return null;
  }
}

function extractPhoneNumber(input: any) {
  // Extract phone number from various formats
  // Examples: "5551997129135@c.us", "5551997129135@s.whatsapp.net", "5551997129135"
  // Also handles WhatsApp LID format: "256216458608812@lid" -> returns empty (not a phone)

  // Check for WhatsApp LID (Linked Device ID) format - these are NOT phone numbers
  if (input.includes('@lid') || input.includes('@newsletter') || input.includes('@broadcast')) {
    console.log('Skipping non-phone JID:', input);
    return '';
  }

  const cleaned = input.replace(/@.*$/, '').replace(/\D/g, '');

  // Validate: phone numbers should be max 15 digits (E.164 standard)
  // WhatsApp LIDs and other internal IDs tend to be longer
  if (cleaned.length > 15) {
    console.log('Skipping invalid phone number (too many digits):', { input, cleaned, length: cleaned.length });
    return '';
  }

  return cleaned;
}

// NOVA FUNÇÃO: Extrair número do destinatário para mensagens enviadas pelo usuário
function extractRecipientPhone(webhookData: any) {
  console.log('🔍 Extracting recipient phone from webhook data...');
  
  // Para mensagens enviadas pelo usuário, o destinatário pode estar em diferentes campos
  let recipientPhone = '';
  
  // 1. Campo 'to' (mais comum para mensagens enviadas)
  if (webhookData.to) {
    recipientPhone = extractPhoneNumber(webhookData.to);
    console.log('📱 Found recipient in "to" field:', recipientPhone);
    return recipientPhone;
  }
  
  // 2. Campo 'chatId' ou 'chatid' quando não é o sender
  if (webhookData.chatId || webhookData.chatid) {
    recipientPhone = extractPhoneNumber(webhookData.chatId || webhookData.chatid);
    console.log('📱 Found recipient in "chatId/chatid" field:', recipientPhone);
    return recipientPhone;
  }

  // 3. Campo 'message.chatid' ou 'message.to'
  if (webhookData.message?.chatid || webhookData.message?.to) {
    recipientPhone = extractPhoneNumber(webhookData.message.chatid || webhookData.message.to);
    console.log('📱 Found recipient in "message.chatid/to" field:', recipientPhone);
    return recipientPhone;
  }
  
  // 4. Campo 'chat.wa_chatid' ou similar
  if (webhookData.chat?.wa_chatid) {
    recipientPhone = extractPhoneNumber(webhookData.chat.wa_chatid);
    console.log('📱 Found recipient in "chat.wa_chatid" field:', recipientPhone);
    return recipientPhone;
  }
  
  // 5. Se não encontrou, tentar extrair do próprio chatId/from quando é mensagem outgoing
  if (webhookData.from && webhookData.message?.fromMe) {
    // Para mensagens enviadas, o 'from' pode ser o chat de destino
    recipientPhone = extractPhoneNumber(webhookData.from);
    console.log('📱 Found recipient in "from" field (outgoing):', recipientPhone);
    return recipientPhone;
  }
  
  console.log('❌ Could not extract recipient phone from webhook data');
  console.log('🔍 Available fields:', Object.keys(webhookData));
  
  return null;
}

function mapUazApiStatus(status: any) {
  // Map UazAPI status to our internal status
  const statusMap = {
    'pending': 'queued',
    'sent': 'sent',
    'delivered': 'delivered',
    'read': 'read',
    'failed': 'failed',
    'error': 'failed'
  };
  return statusMap[status.toLowerCase()] || 'queued';
}

// NOVA FUNÇÃO: Determinar direção da mensagem
function determineMessageDirection(webhookData: any, senderPhone: any, channel: any) {
  // 1. Verificar campo 'fromMe' direto do webhook
  if (webhookData.fromMe === true || webhookData.message?.fromMe === true) {
    console.log('🔍 Direction: fromMe field is true');
    return true;
  }

  // 2. Verificar se o sender é o próprio número da instância (se canal disponível)
  if (channel?.config_json?.instance_phone) {
    const instancePhone = extractPhoneNumber(channel.config_json.instance_phone);
    if (senderPhone === instancePhone) {
      console.log('🔍 Direction: sender matches instance phone');
      return true;
    }
  }

  // 3. Verificar campo 'owner' (alguns provedores usam isso)
  if (webhookData.owner === true || webhookData.message?.owner === true) {
    console.log('🔍 Direction: owner field is true');
    return true;
  }

  // 4. Verificar se o campo 'to' existe (mensagens enviadas geralmente têm 'to')
  // e o 'from' é vazio ou é o próprio número
  if (webhookData.to && !webhookData.from) {
    console.log('🔍 Direction: has "to" field but no "from" field');
    return true;
  }

  // 5. Verificar padrões específicos do UazAPI
  if (webhookData.message?.key?.fromMe === true) {
    console.log('🔍 Direction: message.key.fromMe is true');
    return true;
  }

  // Por padrão, assumir que é mensagem recebida
  console.log('🔍 Direction: assuming incoming message');
  return false;
}

// NOVA FUNÇÃO: Tratar mensagens enviadas pelo próprio usuário
async function handleOutgoingMessage(supabaseClient: any, webhookData: any, recipientPhone: any, messageText: any, mediaUrl: any, mediaType: any, messageId: any, timestamp: any, webhookToken?: string, webhookInstanceName?: string) {
  try {
    console.log('📤 Processing outgoing message to:', recipientPhone);

    // Buscar canal ativo usando identificadores
    const channel = await findChannelByIdentifier(supabaseClient, webhookToken, webhookInstanceName);

    if (!channel) {
      console.error('❌ No active UazAPI channel found for outgoing message');
      return;
    }

    console.log('✅ Using channel for outgoing message:', channel.id, 'from org:', channel.org_id);

    // BUG-001 fix: detectar auto-DM (owner do canal enviando pra si mesmo).
    // Sem esse check o sistema cria contato com o próprio número do canal, gerando
    // conversation em loop que NUNCA consegue ser respondida (recipient == owner).
    const ownerPhone = extractPhoneNumber(
      webhookData.message?.owner ||
      webhookData.owner ||
      webhookData.message?.sender ||
      webhookData.sender ||
      ''
    );
    const cleanRecipient = recipientPhone.replace(/\D/g, '');
    const cleanOwner = ownerPhone.replace(/\D/g, '');
    if (cleanOwner && cleanRecipient && cleanOwner === cleanRecipient) {
      console.log('⏭️ Ignorando mensagem auto-DM (owner === recipient):', cleanOwner);
      return;
    }

    // Buscar contato existente pelo telefone do destinatário usando normalização
    const normalizedRecipientPhone = normalizePhoneNumber(recipientPhone);
    const phoneVariations = getPhoneVariations(normalizedRecipientPhone);
    
    console.log('🔍 Searching outgoing message contact with variations:', phoneVariations);

    const { data: existingContacts } = await supabaseClient
      .from('contacts_crmecoup')
      .select('*')
      .in('phone', phoneVariations)
      .eq('org_id', channel.org_id);

    let existingContact = existingContacts?.[0];

    // Se não encontrou contato, criar um novo
    if (!existingContact) {
      console.log('📝 No existing contact found - creating new contact for outgoing message');
      
      // Tentar obter nome do destinatário do webhook
      const recipientName = webhookData.chat?.wa_name || 
                           webhookData.chat?.wa_contactName || 
                           webhookData.to?.split('@')[0] || 
                           recipientPhone;
      
      existingContact = await findOrCreateContact(
        supabaseClient, 
        normalizedRecipientPhone, 
        recipientName, 
        channel.org_id
      );
      
      if (!existingContact) {
        console.error('❌ Failed to create contact for outgoing message');
        return;
      }
      
      console.log('✅ Created new contact for outgoing message:', existingContact.id);
    }

    // Buscar ou criar conversa existente
    let existingConversation = null;
    const { data: conversationData } = await supabaseClient
      .from('conversations_crmecoup')
      .select('*')
      .eq('contact_id', existingContact.id)
      .eq('channel_id', channel.id)
      .maybeSingle();

    if (conversationData) {
      existingConversation = conversationData;
      // Fase 62 INBOX-02/05: dedup de outgoing pode retornar sem inserir mensagem
      // (linhas abaixo), caso em que o trigger 62-01 NAO dispara — undelete aqui tem valor real.
      if (existingConversation.deleted_at) {
        await supabaseClient
          .from('conversations_crmecoup')
          .update({ deleted_at: null, status: 'open' })
          .eq('id', existingConversation.id);
        existingConversation.deleted_at = null;
        existingConversation.status = 'open';
        console.log('♻️ Conversa soft-deletada ressuscitada em outgoing (undelete):', existingConversation.id);
      }
    } else {
      // Criar nova conversa se não existir
      console.log('📝 No existing conversation found - creating new conversation for outgoing message');
      
      const { data: newConversation, error: convError } = await supabaseClient
        .from('conversations_crmecoup')
        .insert({
          org_id: channel.org_id,
          channel_id: channel.id,
          contact_id: existingContact.id,
          status: 'open',
          last_message_at: new Date(timestamp).toISOString()
        })
        .select()
        .single();

      if (convError) {
        console.error('❌ Error creating conversation for outgoing message:', convError);
        return;
      }

      existingConversation = newConversation;
      console.log('✅ Created new conversation for outgoing message:', existingConversation.id);
    }

    // Verificar se a conversa foi criada/encontrada
    if (!existingConversation) {
      console.error('❌ Failed to find or create conversation for outgoing message');
      return;
    }

    // Verificar se a mensagem já existe (evitar duplicatas)
    // Verificar se mensagem já existe (deduplicação)
    // IMPORTANTE: Verificar por provider_message_id E conversation_id para evitar falsos positivos
    const { data: existingMessage, error: checkError } = await supabaseClient
      .from('messages_crmecoup')
      .select('id, conversation_id, created_at, direction, body')
      .eq('provider_message_id', messageId)
      .eq('conversation_id', existingConversation.id)
      .maybeSingle();

    if (checkError && checkError.code !== 'PGRST116') { // PGRST116 = no rows returned
      console.error('❌ Error checking for existing message:', checkError);
    }

    if (existingMessage) {
      console.log('⏭️ Message already exists - skipping:', {
        messageId: existingMessage.id,
        conversationId: existingMessage.conversation_id,
        direction: existingMessage.direction,
        body: existingMessage.body?.substring(0, 50),
        createdAt: existingMessage.created_at,
        hasBotEmoji: existingMessage.body?.startsWith('🤖 '),
      });
      // IMPORTANTE: Se a mensagem já existe e tem o emoji 🤖, preservar
      // Não sobrescrever com a mensagem do webhook que não tem o emoji
      return;
    }

    console.log('📤 Saving new outgoing message:', {
      messageId,
      conversationId: existingConversation.id,
      recipientPhone,
      messageText: messageText?.substring(0, 50),
      hasMedia: !!mediaUrl,
      timestamp: new Date(timestamp).toISOString()
    });

    // Buscar informações da conversa para obter org_id e contact_id (se necessário)
    // existingConversation já tem org_id e contact_id, então podemos usar diretamente
    // Mas vamos garantir que temos os dados corretos
    const orgId = existingConversation.org_id || channel.org_id;
    const contactId = existingConversation.contact_id || existingContact.id;

    // IMPORTANTE: Verificar se já existe uma mensagem salva pela automação (pode ter o emoji 🤖)
    // O webhook recebe confirmações de TODAS as mensagens enviadas, incluindo as da automação
    // Precisamos encontrar e atualizar a mensagem existente ao invés de criar duplicata
    
    // Estratégia 1: Buscar mensagem recente (últimos 30 segundos) sem provider_message_id
    const thirtySecondsAgo = new Date(Date.now() - 30000).toISOString();
    const { data: existingAutoMessage } = await supabaseClient
      .from('messages_crmecoup')
      .select('id, body, created_at')
      .eq('conversation_id', existingConversation.id)
      .eq('contact_id', contactId)
      .eq('direction', 'out')
      .is('provider_message_id', null) // Mensagem salva antes do webhook chegar
      .gte('created_at', thirtySecondsAgo) // Apenas mensagens recentes (últimos 30 segundos)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    
    // Estratégia 2: Se não encontrou, buscar por texto similar (com ou sem emoji 🤖)
    let isLikelyAutoMessage = false;
    if (existingAutoMessage) {
      const bodyWithoutEmoji = existingAutoMessage.body?.replace(/^🤖 /, '');
      isLikelyAutoMessage = 
        existingAutoMessage.body === messageText || 
        existingAutoMessage.body === `🤖 ${messageText}` ||
        bodyWithoutEmoji === messageText ||
        existingAutoMessage.body?.endsWith(messageText) ||
        bodyWithoutEmoji?.endsWith(messageText);
    }
    
    if (isLikelyAutoMessage && existingAutoMessage) {
      // Atualizar a mensagem existente da automação com provider_message_id e status
      console.log('🔄 Webhook: Atualizando mensagem existente da automação:', {
        messageId: existingAutoMessage.id,
        hasBotEmoji: existingAutoMessage.body?.startsWith('🤖 '),
        originalBody: existingAutoMessage.body?.substring(0, 30),
        webhookBody: messageText.substring(0, 30),
      });
      
      const { error: updateError } = await supabaseClient
        .from('messages_crmecoup')
        .update({
          provider_message_id: messageId,
          status: 'delivered',
          // IMPORTANTE: Preservar o body original (pode ter o emoji 🤖)
          // NÃO atualizar o body, apenas o provider_message_id e status
        })
        .eq('id', existingAutoMessage.id);
      
      if (updateError) {
        console.error('❌ Error updating existing automation message:', updateError);
      } else {
        console.log('✅ Webhook: Mensagem da automação atualizada com provider_message_id (emoji 🤖 preservado)');
      }
      return;
    }
    
    // Se não encontrou mensagem da automação, pode ser uma mensagem enviada manualmente
    // Nesse caso, criar nova mensagem normalmente
    
    // Salvar mensagem como 'out'
    // IMPORTANTE: Incluir org_id e contact_id para RLS e triggers funcionarem
    const { data: savedMessage, error: messageError } = await supabaseClient
      .from('messages_crmecoup')
      .insert({
        org_id: orgId, // IMPORTANTE: Para RLS
        conversation_id: existingConversation.id,
        contact_id: contactId, // IMPORTANTE: Para triggers
        direction: 'out',
        body: messageText, // Webhook não tem o emoji 🤖
        media_url: mediaUrl,
        media_type: mediaType, // Para renderizar player/thumbnail corretamente no frontend
        status: 'delivered',
        provider_message_id: messageId,
        created_at: new Date(timestamp).toISOString()
      })
      .select()
      .single();

    if (messageError) {
      console.error('❌ Error saving outgoing message:', messageError);
      return;
    }

    // Fase 68-03 INBOX-16: máquina de estados em outgoing — preservar assigned/pending.
    const outgoingReopenStatuses = ['closed', 'resolved', 'snoozed'];
    const outgoingUpdatePayload: Record<string, unknown> = {
      last_message_at: new Date(timestamp).toISOString(),
      updated_at: new Date().toISOString(),
    };
    if (outgoingReopenStatuses.includes(existingConversation.status)) {
      outgoingUpdatePayload.status = 'open';
      outgoingUpdatePayload.snoozed_until = null;
    }
    // Atualizar conversa
    await supabaseClient
      .from('conversations_crmecoup')
      .update(outgoingUpdatePayload)
      .eq('id', existingConversation.id);

    console.log('✅ Outgoing message saved successfully:', savedMessage.id);

  } catch (error) {
    console.error('❌ Error in handleOutgoingMessage:', error);
  }
}
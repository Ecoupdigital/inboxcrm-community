/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { getCorsHeaders } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { createRateLimiter, getClientIp, tooManyRequestsResponse } from '../_shared/rate-limiter.ts';
import { tryAutoAssignNewConversation, sendTransitionMessage } from '../_shared/auto-assign.ts';

/**
 * Validate Meta's X-Hub-Signature-256 header using HMAC-SHA256.
 *
 * Meta signs the raw request body with the app secret using HMAC-SHA256.
 * The signature is sent as "sha256=<hex>" in the header.
 *
 * Returns true if the signature is valid OR if no app secret is configured
 * (to avoid breaking local dev). Returns false if the signature is present
 * but invalid.
 */
async function verifyMetaSignature(rawBody: string, signatureHeader: string | null): Promise<boolean> {
  const appSecret = Deno.env.get('META_APP_SECRET') || Deno.env.get('INSTAGRAM_APP_SECRET');

  // FAIL-CLOSED: If no secret is configured, reject the request.
  // You MUST set META_APP_SECRET (or INSTAGRAM_APP_SECRET) env var in production.
  if (!appSecret) {
    console.error('SECURITY: META_APP_SECRET not configured — rejecting webhook. Set META_APP_SECRET env var.');
    return false;
  }

  if (!signatureHeader) {
    console.error('❌ Missing X-Hub-Signature-256 header');
    return false;
  }

  const match = signatureHeader.match(/^sha256=([a-f0-9]+)$/);
  if (!match) {
    console.error('❌ Invalid X-Hub-Signature-256 format:', signatureHeader);
    return false;
  }
  const expectedHex = match[1];

  // Compute HMAC-SHA256 using Web Crypto API
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(appSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signatureBuf = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(rawBody)
  );
  const actualHex = Array.from(new Uint8Array(signatureBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  // Constant-time comparison to prevent timing attacks
  if (actualHex.length !== expectedHex.length) return false;
  let diff = 0;
  for (let i = 0; i < actualHex.length; i++) {
    diff |= actualHex.charCodeAt(i) ^ expectedHex.charCodeAt(i);
  }
  const valid = diff === 0;

  if (!valid) {
    console.error('❌ HMAC signature mismatch — rejecting webhook');
  }
  return valid;
}

// Rate limit: 120 requests per minute per IP (Meta can burst webhook events)
const ipLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 120 });

serve(async (req) => {
  const corsH = getCorsHeaders(req.headers.get('origin'));

  // Handle CORS preflight requests
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsH });
  }

  // Rate limiting by client IP
  const clientIp = getClientIp(req);
  const rateResult = ipLimiter.check(clientIp);
  if (!rateResult.allowed) {
    return tooManyRequestsResponse(rateResult, corsH);
  }

  try {
    // Meta webhook verification (GET request)
    if (req.method === 'GET') {
      const url = new URL(req.url);
      const mode = url.searchParams.get('hub.mode');
      const token = url.searchParams.get('hub.verify_token');
      const challenge = url.searchParams.get('hub.challenge');

      const verifyToken = Deno.env.get('INSTAGRAM_VERIFY_TOKEN') || 'inboxcrm_instagram_webhook_2025';

      if (mode === 'subscribe' && token === verifyToken) {
        console.log('✅ Webhook verified successfully');
        return new Response(challenge, { status: 200 });
      } else {
        console.error('❌ Webhook verification failed');
        return new Response('Forbidden', { status: 403 });
      }
    }

    // IMPORTANT: read the raw body FIRST for signature verification,
    // then parse as JSON separately. req.json() consumes the stream.
    const rawBody = await req.text();
    const signatureHeader = req.headers.get('x-hub-signature-256');

    const signatureValid = await verifyMetaSignature(rawBody, signatureHeader);
    if (!signatureValid) {
      return new Response(JSON.stringify({ error: 'Invalid signature' }), {
        status: 401,
        headers: { ...corsH, 'Content-Type': 'application/json' }
      });
    }

    // Create Supabase client with service role key
    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      {
        auth: { persistSession: false },
        global: { headers: {} }
      }
    );

    // deno-lint-ignore no-explicit-any
    let webhookData: any;
    try {
      webhookData = JSON.parse(rawBody);
    } catch (parseErr) {
      console.error('❌ Invalid JSON payload:', parseErr);
      return new Response(JSON.stringify({ error: 'Invalid JSON' }), {
        status: 400,
        headers: { ...corsH, 'Content-Type': 'application/json' }
      });
    }

    console.log('Instagram Webhook - Received:', JSON.stringify(webhookData, null, 2));

    // Instagram webhook format
    if (webhookData.object === 'instagram') {
      for (const entry of webhookData.entry || []) {
        // Handle messages
        if (entry.messaging) {
          for (const messagingEvent of entry.messaging) {
            await handleMessagingEvent(supabaseClient, entry.id, messagingEvent);
          }
        }

        // Handle comments (DESATIVADO - não processar comentários)
        // if (entry.changes) {
        //   for (const change of entry.changes) {
        //     if (change.field === 'comments') {
        //       await handleCommentEvent(supabaseClient, entry.id, change.value);
        //     }
        //   }
        // }
      }
    }

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { ...corsH, 'Content-Type': 'application/json' }
    });

  } catch (error) {
    console.error('❌ Error processing webhook:', error);
    return new Response(JSON.stringify({ error: sanitizeError(error) }), {
      status: 500,
      headers: { ...corsH, 'Content-Type': 'application/json' }
    });
  }
});

async function handleMessagingEvent(supabaseClient: any, pageId: string, event: any) {
  try {
    console.log('📨 Processing messaging event:', JSON.stringify(event, null, 2));

    const senderId = event.sender?.id;
    const recipientId = event.recipient?.id;
    const timestamp = event.timestamp;
    const isEcho = event.message?.is_echo === true;

    console.log('🔍 Event details:', {
      senderId,
      recipientId,
      timestamp,
      isEcho,
      messageId: event.message?.mid
    });

    // Find Instagram channel for this page/account
    const { data: channels, error: channelsError } = await supabaseClient
      .from('channels_crmecoup')
      .select('*')
      .eq('type', 'ig')
      .eq('is_active', true);

    if (channelsError) {
      console.error('❌ Error fetching channels:', channelsError);
      return;
    }

    console.log('📋 Found', channels?.length || 0, 'active Instagram channels');
    console.log('📋 Channels:', channels?.map((ch: any) => ({
      id: ch.id,
      org_id: ch.org_id,
      instagram_user_id: ch.config_json?.instagram_user_id,
      instagram_username: ch.config_json?.instagram_username
    })));

    // Para echo messages, o sender é o nosso canal
    // Para mensagens recebidas, o recipient é o nosso canal
    const channelIdToMatch = isEcho ? senderId : recipientId;

    console.log('🔍 Looking for channel matching:', channelIdToMatch, '(isEcho:', isEcho + ')');

    const channel = channels?.find((ch: any) => {
      const storedId = ch.config_json?.instagram_user_id;
      const matches = storedId == channelIdToMatch || storedId?.toString() === channelIdToMatch?.toString();
      if (matches) {
        console.log('✅ Match found! Channel:', ch.id, 'storedId:', storedId, 'matchId:', channelIdToMatch);
      }
      return matches;
    });

    if (!channel) {
      console.warn('⚠️ No Instagram channel found for:', channelIdToMatch, '(isEcho:', isEcho + ')');
      console.warn('Available channels:', channels?.map((ch: any) => ({
        id: ch.id,
        org_id: ch.org_id,
        instagram_user_id: ch.config_json?.instagram_user_id,
        instagram_username: ch.config_json?.instagram_username
      })));
      return;
    }

    console.log('✅ Found channel:', channel.id, 'org_id:', channel.org_id);

    // Handle message
    if (event.message) {
      if (isEcho) {
        // Mensagem enviada por nós (via ManyChat, API, etc)
        // No echo, o recipient é o contato que recebeu
        await handleOutgoingMessage(supabaseClient, channel, recipientId, event.message, timestamp);
      } else {
        // Mensagem recebida do usuário
        await handleIncomingMessage(supabaseClient, channel, senderId, event.message, timestamp);
      }
    }

    // Handle read receipts
    if (event.read) {
      await handleReadReceipt(supabaseClient, channel, event.read);
    }

  } catch (error) {
    console.error('❌ Error handling messaging event:', error);
  }
}

/**
 * Fase 68-03 INBOX-18: normaliza tipo de mídia do Instagram para os valores do projeto.
 * Instagram usa: image, video, audio, file + tipos legados como 'template'.
 */
function normalizeIgMediaType(rawType: string | null | undefined): string | null {
  if (!rawType) return null;
  const t = rawType.toLowerCase();
  if (t === 'image') return 'image';
  if (t === 'video') return 'video';
  if (t === 'audio') return 'audio';
  if (t === 'file' || t === 'document') return 'file';
  if (t === 'template') return null; // templates não são mídia
  return null;
}

/**
 * Gera body descritivo quando a mensagem de mídia não tem texto.
 */
function igMediaBodyFallback(mediaType: string | null): string {
  switch (mediaType) {
    case 'image': return '📷 Imagem';
    case 'video': return '🎥 Vídeo';
    case 'audio': return '🎵 Áudio';
    case 'file': return '📎 Arquivo';
    default: return '📎 Mídia';
  }
}

async function handleOutgoingMessage(supabaseClient: any, channel: any, recipientId: string, message: any, timestamp: number) {
  try {
    console.log('📤 Processing outgoing message (echo):', message);

    // Extract message content
    let messageText = message.text || '';
    let mediaUrl = null;
    let mediaType = null;

    // Handle different message types
    if (message.attachments && message.attachments.length > 0) {
      const attachment = message.attachments[0];
      mediaType = attachment.type;

      // Handle template messages (ManyChat sends these)
      if (attachment.type === 'template' && attachment.payload?.generic?.elements) {
        const elements = attachment.payload.generic.elements;
        if (elements[0]?.title) {
          messageText = elements[0].title;
        }
      } else {
        mediaUrl = attachment.payload?.url;
      }
    }

    // ESTRATÉGIA: Em mensagens echo, o recipientId geralmente é um ID público
    // Devemos SEMPRE buscar pela conversation existente primeiro
    const conversationKey = `ig_${recipientId}_${channel.config_json.instagram_user_id}`;

    const { data: existingConversation } = await supabaseClient
      .from('conversations_crmecoup')
      .select('contact_id, contacts_crmecoup(*)')
      .eq('org_id', channel.org_id)
      .eq('channel_id', channel.id)
      .eq('conversation_key', conversationKey)
      .maybeSingle();

    let contact = existingConversation?.contacts_crmecoup;
    let contactId;

    if (contact) {
      contactId = contact.id;
      console.log('✅ Found contact via existing conversation:', contactId, '-', contact.name);
    } else {
      // Se não tem conversa existente, buscar contato por instagram_id
      const { data: contactByInstagramId } = await supabaseClient
        .from('contacts_crmecoup')
        .select('*')
        .eq('org_id', channel.org_id)
        .eq('instagram_id', recipientId)
        .maybeSingle();

      if (contactByInstagramId) {
        contact = contactByInstagramId;
        contactId = contact.id;
        console.log('✅ Found contact by instagram_id:', contactId, '-', contact.name);
      } else {
        // Último recurso: criar novo contato
        // Tentar buscar info do usuário da API do Instagram
        const accessToken = channel.config_json.access_token;
        const userInfo = await fetchInstagramUserInfo(recipientId, accessToken);

        // Se falhou (retornou user_XXXXX ou null), criar contato com info mínima
        const isPublicUserId = !userInfo.username || userInfo.username?.startsWith('user_');
        const contactName = isPublicUserId
          ? `Instagram User`
          : (userInfo.name || userInfo.username || `Instagram User`);

        console.log(`⚠️ Creating new contact for echo message - recipientId: ${recipientId}, name: ${contactName}, isPublic: ${isPublicUserId}`);

        const { data: newContact, error } = await supabaseClient
          .from('contacts_crmecoup')
          .insert({
            org_id: channel.org_id,
            name: contactName,
            instagram_id: recipientId,
            instagram_username: isPublicUserId ? null : userInfo.username,
            attributes_json: {
              profile_pic: userInfo.profile_pic
            }
          })
          .select()
          .single();

        if (error) {
          console.error('Error creating contact:', error);
          throw error;
        }

        contactId = newContact.id;
        console.log('✅ Created new contact:', contactId, '(may be public ID - limited info)');
      }
    }

    // Get or create conversation (conversationKey already declared above)
    let { data: conversation } = await supabaseClient
      .from('conversations_crmecoup')
      .select('*')
      .eq('org_id', channel.org_id)
      .eq('channel_id', channel.id)
      .eq('conversation_key', conversationKey)
      .maybeSingle();

    // Fase 62 INBOX-07: undelete se conversa outgoing encontrada por key esta soft-deletada
    if (conversation?.deleted_at) {
      await supabaseClient
        .from('conversations_crmecoup')
        .update({ deleted_at: null, status: 'open' })
        .eq('id', conversation.id);
      conversation = { ...conversation, deleted_at: null, status: 'open' };
      console.log('♻️ Conversa soft-deletada ressuscitada em outgoing (undelete):', conversation.id);
    }

    if (!conversation) {
      const { data: newConversation, error } = await supabaseClient
        .from('conversations_crmecoup')
        .insert({
          org_id: channel.org_id,
          channel_id: channel.id,
          contact_id: contactId,
          conversation_key: conversationKey,
          platform: 'instagram',
          status: 'open',
          last_message_at: new Date(timestamp).toISOString()
        })
        .select()
        .single();

      if (error) {
        console.error('Error creating conversation:', error);
        throw error;
      }

      conversation = newConversation;
      console.log('✅ Created new conversation:', conversation.id);
    }

    // Fase 68-03 INBOX-18: normalizar media_type e gerar body descritivo se vazio
    const normalizedOutMediaType = normalizeIgMediaType(mediaType);
    const outBody = messageText || (normalizedOutMediaType ? igMediaBodyFallback(normalizedOutMediaType) : '');

    // Idempotência (mesma razão do inbound): redelivery do Meta não deve dar 500 por
    // UNIQUE violation. Checa-e-pula se o echo da mensagem já foi salvo.
    if (message.mid) {
      const { data: existingOut } = await supabaseClient
        .from('messages_crmecoup')
        .select('id')
        .eq('conversation_id', conversation.id)
        .eq('provider_message_id', message.mid)
        .maybeSingle();
      if (existingOut) {
        console.log('⏭️ Outgoing IG message already exists — skipping (redelivery):', message.mid);
        return;
      }
    }

    // Save outgoing message
    const { data: savedMessage, error: messageError } = await supabaseClient
      .from('messages_crmecoup')
      .insert({
        org_id: channel.org_id,
        conversation_id: conversation.id,
        contact_id: contactId,
        direction: 'out',
        body: outBody,
        media_url: mediaUrl,
        media_type: normalizedOutMediaType,
        provider_message_id: message.mid,
        status: 'sent',
        created_at: new Date(timestamp).toISOString()
      })
      .select()
      .single();

    if (messageError) {
      console.error('Error saving outgoing message:', messageError);
      throw messageError;
    }

    console.log('✅ Outgoing message saved:', savedMessage.id);

    // Update conversation last_message_at
    await supabaseClient
      .from('conversations_crmecoup')
      .update({
        last_message_at: new Date(timestamp).toISOString(),
        deleted_at: null  // Fase 62 INBOX-02/05
      })
      .eq('id', conversation.id);

  } catch (error) {
    console.error('❌ Error handling outgoing message:', error);
    throw error;
  }
}

async function handleIncomingMessage(supabaseClient: any, channel: any, senderId: string, message: any, timestamp: number) {
  try {
    console.log('💬 Processing incoming message:', message);

    // Extract message content
    const messageText = message.text || '';
    let mediaUrl = null;
    let mediaType = null;

    // Handle different message types
    if (message.attachments && message.attachments.length > 0) {
      const attachment = message.attachments[0];
      mediaType = attachment.type; // image, video, audio, file
      mediaUrl = attachment.payload?.url;
    }

    // Get or create contact
    let { data: contact } = await supabaseClient
      .from('contacts_crmecoup')
      .select('*')
      .eq('org_id', channel.org_id)
      .eq('instagram_id', senderId)
      .maybeSingle();

    let contactId;

    if (!contact) {
      // Fetch user info from Instagram API
      const accessToken = channel.config_json.access_token;
      const userInfo = await fetchInstagramUserInfo(senderId, accessToken);

      // Verificar se é um User ID público
      const isPublicUserId = userInfo.username?.startsWith('user_');

      let { data: newContact, error } = await supabaseClient
        .from('contacts_crmecoup')
        .insert({
          org_id: channel.org_id,
          name: isPublicUserId ? `Instagram User` : (userInfo.name || userInfo.username || `Instagram User`),
          instagram_id: senderId,
          instagram_username: isPublicUserId ? null : userInfo.username,
          attributes_json: {
            profile_pic: userInfo.profile_pic
          }
        })
        .select()
        .single();

      if (error) {
        // Race: outra chamada concorrente (2ª 1ª-mensagem simultânea) já criou o contato,
        // batendo na UNIQUE (org_id, instagram_id). Re-busca em vez de 500 — mesmo padrão
        // do uazapi findOrCreateContact / _shared/conversation-helpers. 23505 = unique_violation.
        if ((error as any).code === '23505') {
          const { data: existing } = await supabaseClient
            .from('contacts_crmecoup')
            .select('*')
            .eq('org_id', channel.org_id)
            .eq('instagram_id', senderId)
            .maybeSingle();
          if (existing) {
            newContact = existing;
            error = null;
          }
        }
        if (error) {
          console.error('Error creating contact:', error);
          throw error;
        }
      }

      contactId = newContact.id;
      contact = newContact; // Fase 62 INBOX-07: sem isso, contact fica null e a heuristica de merge crashava
      console.log('✅ Created new contact:', contactId, isPublicUserId ? '(Public User ID - limited info)' : '');
    } else {
      contactId = contact.id;

      // Se o contato existe mas o nome é "Instagram User", tentar atualizar
      if (contact.name?.startsWith('Instagram User')) {
        const accessToken = channel.config_json.access_token;
        const userInfo = await fetchInstagramUserInfo(senderId, accessToken);
        const isPublicUserId = userInfo.username?.startsWith('user_');

        if (!isPublicUserId && (userInfo.name || userInfo.username)) {
          const newName = userInfo.name || userInfo.username;
          console.log(`🔄 Updating contact name from "${contact.name}" to "${newName}"`);

          await supabaseClient
            .from('contacts_crmecoup')
            .update({
              name: newName,
              instagram_username: userInfo.username,
              attributes_json: {
                ...contact.attributes_json,
                profile_pic: userInfo.profile_pic
              }
            })
            .eq('id', contactId);
        }
      }

      console.log('✅ Found existing contact:', contactId);
    }

    // Get or create conversation
    // HOAA-30-08: rastreia se a conversa foi recem-criada para auto-assignment
    const conversationKey = `ig_${senderId}_${channel.config_json.instagram_user_id}`;
    let conversationWasCreated = false;

    let { data: conversation } = await supabaseClient
      .from('conversations_crmecoup')
      .select('*')
      .eq('org_id', channel.org_id)
      .eq('channel_id', channel.id)
      .eq('conversation_key', conversationKey)
      .maybeSingle();

    // Fase 62 INBOX-07: undelete se a conversa encontrada por key esta soft-deletada
    if (conversation?.deleted_at) {
      await supabaseClient
        .from('conversations_crmecoup')
        .update({ deleted_at: null, status: 'open' })
        .eq('id', conversation.id);
      conversation = { ...conversation, deleted_at: null, status: 'open' };
      console.log('♻️ Conversa soft-deletada ressuscitada (undelete):', conversation.id);
    }

    // Fase 62 INBOX-07: merge SO com match forte. A heuristica antiga adotava qualquer
    // conversa aberta cujo contato comecasse com 'Instagram User' e sobrescrevia o
    // contato de OUTRA pessoa (corrupcao) — alem de crashar com contact null.
    // Match forte = conversa que JA pertence a este contactId (derivado do instagram_id
    // real do sender) mas com conversation_key divergente (ex: criada por echo).
    if (!conversation) {
      const { data: contactConversation } = await supabaseClient
        .from('conversations_crmecoup')
        .select('*')
        .eq('org_id', channel.org_id)
        .eq('channel_id', channel.id)
        .eq('contact_id', contactId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (contactConversation) {
        await supabaseClient
          .from('conversations_crmecoup')
          .update({ conversation_key: conversationKey, deleted_at: null, status: 'open' })
          .eq('id', contactConversation.id);
        conversation = { ...contactConversation, conversation_key: conversationKey, deleted_at: null, status: 'open' };
        console.log('✅ Reusing conversation of same contact (strong match):', conversation.id);
      }
    }

    if (!conversation) {
      const { data: newConversation, error } = await supabaseClient
        .from('conversations_crmecoup')
        .insert({
          org_id: channel.org_id,
          channel_id: channel.id,
          contact_id: contactId,
          conversation_key: conversationKey,
          platform: 'instagram',
          status: 'open',
          last_message_at: new Date(timestamp).toISOString()
        })
        .select()
        .single();

      if (error) {
        console.error('Error creating conversation:', error);
        throw error;
      }

      conversation = newConversation;
      conversationWasCreated = true; // HOAA-30-08: marca conversa nova para auto-assignment
      console.log('✅ Created new conversation:', conversation.id);
    }

    // Fase 68-03 INBOX-18: normalizar media_type e gerar body descritivo se vazio
    const normalizedInMediaType = normalizeIgMediaType(mediaType);
    const inBody = messageText || (normalizedInMediaType ? igMediaBodyFallback(normalizedInMediaType) : '');

    // Idempotência: o webhook do Meta pode ser REENTREGUE (retry em qualquer não-200,
    // ou redelivery genuíno). Sem isto, o insert duplicado bate na UNIQUE
    // (conversation_id, provider_message_id) → throw → 500 → Meta re-tenta em loop e
    // pode DESABILITAR a subscription (mensagens IG param). Checa-e-pula como o uazapi.
    if (message.mid) {
      const { data: existingIn } = await supabaseClient
        .from('messages_crmecoup')
        .select('id')
        .eq('conversation_id', conversation.id)
        .eq('provider_message_id', message.mid)
        .maybeSingle();
      if (existingIn) {
        console.log('⏭️ Incoming IG message already exists — skipping (redelivery):', message.mid);
        return;
      }
    }

    // Save message
    const { data: savedMessage, error: messageError } = await supabaseClient
      .from('messages_crmecoup')
      .insert({
        org_id: channel.org_id,
        conversation_id: conversation.id,
        contact_id: contactId,
        direction: 'in',
        body: inBody,
        media_url: mediaUrl,
        media_type: normalizedInMediaType,
        provider_message_id: message.mid,
        status: 'delivered',
        created_at: new Date(timestamp).toISOString()
      })
      .select()
      .single();

    if (messageError) {
      console.error('Error saving message:', messageError);
      throw messageError;
    }

    console.log('✅ Message saved:', savedMessage.id);

    // Update conversation last_message_at
    await supabaseClient
      .from('conversations_crmecoup')
      .update({
        last_message_at: new Date(timestamp).toISOString(),
        is_read: false,   // Fase 62 INBOX-03/06
        deleted_at: null  // Fase 62 INBOX-02/05
      })
      .eq('id', conversation.id);

    // --- HOAA-30-07: Mensagem automatica fora-do-horario ---
    // Nao aguarda nem re-throw: falha nao deve interromper fluxo normal
    await handleOutsideHoursAutoReply(supabaseClient, channel.org_id, conversation.id, channel.id);
    // --- fim outside-hours ---

    // --- HOAA-30-08 gatilho 2: Auto-assignment de novas conversas sem IA ---
    // Somente para conversas recem-criadas (conversationWasCreated=true).
    // Se a org tem IA ativa, tryAutoAssignNewConversation retorna null e nada ocorre.
    // Nao re-throw: falha no auto-assign nao deve interromper o fluxo de mensagem.
    if (conversationWasCreated) {
      const assignedUserId = await tryAutoAssignNewConversation(
        supabaseClient,
        channel.org_id,
        conversation.id,
        'ig',
        true
      );
      if (assignedUserId) {
        await sendTransitionMessage(
          supabaseClient,
          channel.org_id,
          conversation.id,
          'ig',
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
        .eq('awaiting_contact_id', contactId)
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
            const prompt = `Da mensagem do usuário, extraia os seguintes campos como JSON: ${extractFields.join(', ')}.\nMensagem: "${messageText}"\nResponda APENAS com JSON válido.`;
            const { data: ai, error: aiErr } = await supabaseClient.functions.invoke('ai-chat-completion', {
              body: {
                org_id: channel.org_id,
                provider: 'openai',
                model: 'gpt-4o-mini',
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
              org_id: channel.org_id,
              trigger_data: {
                resume_from_node_id: pending.awaiting_answer_node_id,
                answer_received: true,
                // Fase 104: Instagram nao tem metadata estruturada de clique.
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

  } catch (error) {
    console.error('❌ Error handling incoming message:', error);
    throw error;
  }
}

// =====================================================
// HOAA-30-07: Mensagem fora-do-horario (1x por dia por conversa)
// =====================================================
async function handleOutsideHoursAutoReply(
  // deno-lint-ignore no-explicit-any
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

    // deno-lint-ignore no-explicit-any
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

    // 4. Para Instagram, enviar via instagram-send (sem phone — usa contact_id / instagram_id)
    // Busca instagram_id do contato
    const { data: contact } = await supabaseAdmin
      .from('contacts_crmecoup')
      .select('instagram_id')
      .eq('id', conv?.contact_id)
      .single();

    if (!contact?.instagram_id) return;

    // 5. Envia via instagram-send (chamada interna)
    const { error: sendErr } = await supabaseAdmin.functions.invoke('instagram-send', {
      body: {
        channel_id: channelId,
        recipient_id: contact.instagram_id,
        message: cfg.outside_hours_message,
      },
    });

    if (sendErr) {
      console.error('[outside-hours] falha ao enviar via instagram-send:', sendErr);
      return;
    }

    // 6. Marca enviado
    await supabaseAdmin
      .from('conversations_crmecoup')
      .update({ outside_hours_replied_at: new Date().toISOString() })
      .eq('id', conversationId);

    console.log(`[outside-hours] mensagem enviada para conversa ${conversationId} (instagram)`);
  } catch (err) {
    console.error('[outside-hours] erro:', err);
    // Nao re-throw: webhook deve continuar mesmo se outside-hours falhar
  }
}

async function fetchInstagramUserInfo(userId: string, accessToken: string) {
  try {
    // Usar graph.instagram.com com os campos corretos
    const response = await fetch(
      `https://graph.instagram.com/${userId}?fields=name,username,profile_pic&access_token=${accessToken}`
    );

    if (!response.ok) {
      const errorData = await response.json();
      console.warn('Could not fetch user info:', errorData);
      return { username: null, name: null, profile_pic: null };
    }

    const data = await response.json();
    console.log('✅ Fetched user info:', { username: data.username, name: data.name });
    return data;
  } catch (error) {
    console.warn('Error fetching user info:', error);
    return { username: null, name: null, profile_pic: null };
  }
}

async function handleReadReceipt(supabaseClient: any, channel: any, readData: any) {
  try {
    console.log('👁️ Processing read receipt:', readData);

    // Update message status to 'read'
    if (readData.mid) {
      await supabaseClient
        .from('messages_crmecoup')
        .update({ status: 'read' })
        .eq('external_id', readData.mid)
        .eq('org_id', channel.org_id);

      console.log('✅ Message marked as read:', readData.mid);
    }
  } catch (error) {
    console.error('❌ Error handling read receipt:', error);
  }
}

async function handleCommentEvent(supabaseClient: any, pageId: string, commentData: any) {
  try {
    console.log('💭 Processing comment event:', commentData);

    // Find Instagram channel
    const { data: channel } = await supabaseClient
      .from('channels_crmecoup')
      .select('*')
      .eq('type', 'ig')
      .eq('is_active', true)
      .single();

    if (!channel) {
      console.warn('⚠️ No Instagram channel found');
      return;
    }

    const commentId = commentData.id;
    const commentText = commentData.text;
    const fromUserId = commentData.from?.id;
    const fromUsername = commentData.from?.username;
    const mediaId = commentData.media?.id;

    console.log('Comment details:', {
      commentId,
      commentText,
      fromUserId,
      fromUsername,
      mediaId
    });

    // Validar dados necessários
    if (!commentId || !commentText || !fromUserId) {
      console.error('❌ Missing required comment data');
      return;
    }

    // Get or create contact for commenter
    let { data: contact } = await supabaseClient
      .from('contacts_crmecoup')
      .select('*')
      .eq('org_id', channel.org_id)
      .eq('instagram_id', fromUserId)
      .maybeSingle();

    if (!contact) {
      const { data: newContact, error: contactError } = await supabaseClient
        .from('contacts_crmecoup')
        .insert({
          org_id: channel.org_id,
          name: fromUsername || `Instagram User ${fromUserId}`,
          instagram_id: fromUserId,
          instagram_username: fromUsername
        })
        .select()
        .single();

      if (contactError) {
        console.error('❌ Error creating contact:', contactError);
        throw contactError;
      }

      contact = newContact;
      console.log('✅ Created contact for commenter:', contact.id);
    } else {
      console.log('✅ Found existing contact:', contact.id);
    }

    // Usar mesma conversation key que mensagens diretas
    const conversationKey = `ig_${fromUserId}_${channel.config_json.instagram_user_id}`;

    let { data: conversation } = await supabaseClient
      .from('conversations_crmecoup')
      .select('*')
      .eq('org_id', channel.org_id)
      .eq('channel_id', channel.id)
      .eq('conversation_key', conversationKey)
      .maybeSingle();

    if (!conversation) {
      const { data: newConversation, error: conversationError } = await supabaseClient
        .from('conversations_crmecoup')
        .insert({
          org_id: channel.org_id,
          channel_id: channel.id,
          contact_id: contact.id,
          conversation_key: conversationKey,
          platform: 'instagram',
          status: 'open',
          last_message_at: new Date().toISOString()
        })
        .select()
        .single();

      if (conversationError) {
        console.error('❌ Error creating conversation:', conversationError);
        throw conversationError;
      }

      conversation = newConversation;
      console.log('✅ Created conversation for comment:', conversation.id);
    } else {
      console.log('✅ Found existing conversation:', conversation.id);
    }

    // Save comment as message
    const { data: savedComment, error: commentError } = await supabaseClient
      .from('messages_crmecoup')
      .insert({
        org_id: channel.org_id,
        conversation_id: conversation.id,
        contact_id: contact.id,
        direction: 'in',
        body: `💬 Comentário: ${commentText}`,
        provider_message_id: commentId,
        status: 'delivered',
        created_at: new Date().toISOString()
      })
      .select()
      .single();

    if (commentError) {
      console.error('Error saving comment:', commentError);
      throw commentError;
    }

    // Update conversation last_message_at
    await supabaseClient
      .from('conversations_crmecoup')
      .update({ last_message_at: new Date().toISOString() })
      .eq('id', conversation.id);

    console.log('✅ Comment saved as message:', savedComment.id);

  } catch (error) {
    console.error('❌ Error handling comment:', error);
  }
}

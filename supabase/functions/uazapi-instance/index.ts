/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { getCorsHeaders, handleCors, jsonResponse, errorResponse } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { validateUrl, SsrfError } from '../_shared/validate-url.ts';
import { getUazToken, tokenSha256 } from '../_shared/uaz-channel.ts';
import { encryptApiKey } from '../_shared/crypto.ts';

type Action = 'create' | 'connect' | 'status' | 'disconnect' | 'import-history' | 'delete-with-data';

interface RequestBody {
  action: Action;
  channel_id?: string;
  org_id?: string;
  instance_name?: string;
  days?: number;
  delete_messages?: boolean;
}

// === Helper: normalizar QR code da UazAPI (multiplos formatos) ===
function extractQrCode(data: unknown): string | null {
  const d = data as Record<string, unknown>;
  // Formato 1: { qrcode: "data:image/..." }
  if (typeof d?.qrcode === 'string') return d.qrcode;
  // Formato 2: { base64: "iVBOR..." }
  if (typeof d?.base64 === 'string') return `data:image/png;base64,${d.base64}`;
  // Formato 3: { data: { qrcode: "..." } }
  const nested = d?.data as Record<string, unknown> | undefined;
  if (typeof nested?.qrcode === 'string') return nested.qrcode;
  if (typeof nested?.base64 === 'string') return `data:image/png;base64,${nested.base64}`;
  // Formato 4: { instance: { qrcode: "..." } }
  const inst = d?.instance as Record<string, unknown> | undefined;
  if (typeof inst?.qrcode === 'string' && inst.qrcode !== '') return inst.qrcode;
  if (typeof inst?.base64 === 'string') return `data:image/png;base64,${inst.base64}`;
  return null;
}

// === Helper: normalizar status da UazAPI ===
function extractStatus(data: unknown): 'connected' | 'disconnected' | 'connecting' {
  const d = data as Record<string, unknown>;
  // Formato 1: { status: "connected" }
  if (d?.status === 'connected' || d?.status === 'open') return 'connected';
  if (d?.status === 'connecting') return 'connecting';
  if (d?.status === 'disconnected' || d?.status === 'close') return 'disconnected';
  // Formato 2: { state: "open"|"close"|"connecting" }
  if (d?.state === 'open') return 'connected';
  if (d?.state === 'connecting') return 'connecting';
  if (d?.state === 'close' || d?.state === 'disconnected') return 'disconnected';
  // Formato 3: { instance: { state: ... } }
  const inst = d?.instance as Record<string, unknown> | undefined;
  if (inst) return extractStatus(inst);
  return 'disconnected';
}

// === Helper: chamar UazAPI com tratamento de erro ===
async function callUazApi(url: string, method: string, token: string, body?: unknown, tokenHeader: 'token' | 'admintoken' = 'token'): Promise<{ ok: boolean; status: number; data: unknown }> {
  const resp = await fetch(url, {
    method,
    headers: {
      'Accept': 'application/json',
      'Content-Type': 'application/json',
      [tokenHeader]: token,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  let data: unknown;
  try {
    const text = await resp.text();
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  return { ok: resp.ok, status: resp.status, data };
}

// === Helper: buscar instancia UazAPI existente por nome ===
// Retorna { token, id } se encontrou, null caso contrario.
// Lida com formatos variaveis de resposta da UazAPI (array direto OU objeto com chave 'instances').
async function findExistingInstance(
  serverUrl: string,
  adminToken: string,
  instanceName: string
): Promise<{ token: string; id: string } | null> {
  try {
    const result = await callUazApi(`${serverUrl}/instance/all`, 'GET', adminToken, undefined, 'admintoken');
    if (!result.ok) {
      console.warn('UazAPI /instance/all failed, skipping reuse check:', result.status);
      return null;
    }
    const data = result.data as unknown;
    // Formato 1: array direto [{name, token, id}, ...]
    // Formato 2: { instances: [...] }
    // Formato 3: { data: [...] }
    let instances: unknown[] = [];
    if (Array.isArray(data)) {
      instances = data;
    } else if (data && typeof data === 'object') {
      const d = data as Record<string, unknown>;
      if (Array.isArray(d.instances)) instances = d.instances;
      else if (Array.isArray(d.data)) instances = d.data;
    }
    for (const item of instances) {
      const inst = item as Record<string, unknown>;
      const name = (inst.name || inst.instanceName) as string | undefined;
      if (name && name === instanceName) {
        const token = (inst.token || (inst.instance as Record<string, unknown> | undefined)?.token) as string | undefined;
        const id = (inst.id || inst.instance_id || (inst.instance as Record<string, unknown> | undefined)?.id || name) as string;
        if (token) {
          console.log('Found existing UazAPI instance:', { name, id });
          return { token, id };
        }
      }
    }
    return null;
  } catch (err) {
    console.warn('findExistingInstance error, skipping reuse:', err);
    return null;
  }
}

// === Helper: garantir webhook configurado na instancia ===
// Instancias REUSADAS (criadas fora do fluxo create, ou por outra org) podem
// nao ter webhook no servidor UazAPI -> enviam mas nunca recebem (mensagens
// inbound nao chegam no uazapi-webhook). Idempotente: so registra se a URL
// ainda nao estiver na lista. Non-blocking: falha vira warning, nunca quebra
// a action que chamou.
async function ensureWebhook(
  baseUrl: string,
  instanceToken: string,
  webhookUrl: string
): Promise<void> {
  try {
    const current = await callUazApi(`${baseUrl}/webhook`, 'GET', instanceToken);
    if (current.ok && Array.isArray(current.data)) {
      const already = (current.data as Array<Record<string, unknown>>).some(
        (w) => w?.url === webhookUrl && w?.enabled === true
      );
      if (already) return;
    }
    const result = await callUazApi(`${baseUrl}/webhook`, 'POST', instanceToken, {
      enabled: true,
      url: webhookUrl,
      events: ['messages', 'messages.upsert', 'messages_update', 'connection'],
      excludeMessages: [],
      addUrlEvents: false,
      addUrlTypesMessages: false,
    });
    if (result.ok) {
      console.log('✅ Webhook garantido na instancia:', { url: webhookUrl.split('?')[0] });
    } else {
      console.warn('⚠️ ensureWebhook POST falhou (non-blocking):', result.status);
    }
  } catch (err) {
    console.warn('⚠️ ensureWebhook error (non-blocking):', err);
  }
}

// === Helper: verificar role owner/admin ===
async function verifyAdminRole(
  serviceClient: any,
  userId: string,
  orgId: string
): Promise<boolean> {
  const { data: membership } = await serviceClient
    .from('memberships_crmecoup')
    .select('role')
    .eq('user_id', userId)
    .eq('org_id', orgId)
    .maybeSingle();
  // membership.role vem como unknown (client com schema generico); e string em runtime.
  if (membership && ['owner', 'admin'].includes(membership.role as string)) return true;

  // Super_admin bypass — pode operar canais em qualquer org
  const { data: superAdmin } = await serviceClient
    .from('super_admins_crmecoup')
    .select('id')
    .eq('user_id', userId)
    .eq('is_active', true)
    .maybeSingle();
  return !!superAdmin;
}

Deno.serve(async (req) => {
  const corsResp = handleCors(req);
  if (corsResp) return corsResp;

  const origin = req.headers.get('origin');

  try {
    // --- Auth ---
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return errorResponse('Authorization required', 401, origin);

    const userClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } }
    );

    const serviceClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );

    // --- Get current user ---
    const { data: { user }, error: authErr } = await userClient.auth.getUser();
    if (authErr || !user) return errorResponse('Usuario nao autenticado', 401, origin);

    // --- Parse body ---
    const body: RequestBody = await req.json().catch(() => ({} as RequestBody));
    const { action } = body;

    if (!action || !['create', 'connect', 'status', 'disconnect', 'import-history', 'delete-with-data'].includes(action)) {
      return errorResponse('action invalida. Valores aceitos: create, connect, status, disconnect, import-history, delete-with-data', 400, origin);
    }

    // --- Secrets ---
    const serverUrl = Deno.env.get('UAZAPI_SERVER_URL');
    const adminToken = Deno.env.get('UAZAPI_ADMIN_TOKEN');
    if (!serverUrl || !adminToken) {
      console.error('Missing UAZAPI_SERVER_URL or UAZAPI_ADMIN_TOKEN secrets');
      return errorResponse('Configuracao do servidor incompleta', 500, origin);
    }

    // ============================
    // ACTION: CREATE
    // ============================
    if (action === 'create') {
      const { org_id, instance_name } = body;
      if (!org_id) return errorResponse('Campo obrigatorio: org_id', 400, origin);
      if (!instance_name) return errorResponse('Campo obrigatorio: instance_name', 400, origin);

      // Verificar role
      const isAdmin = await verifyAdminRole(serviceClient, user.id, org_id);
      if (!isAdmin) return errorResponse('Apenas owner ou admin podem criar instancias', 403, origin);

      // === Reuso de instancia existente (orgs novas reaproveitam mesma instancia) ===
      // Antes de criar nova instancia no servidor UazAPI, verificar se ja existe
      // uma com este nome. Se sim, reusar token+id (multiplas orgs apontam pro
      // mesmo numero de WhatsApp). Caso contrario, segue criacao normal.
      const existing = await findExistingInstance(serverUrl, adminToken, instance_name);

      let instanceToken: string;
      let instanceId: string;
      let instanceReused = false;

      const webhookToken = Deno.env.get('UAZAPI_WEBHOOK_TOKEN') || '';
      const webhookUrl = webhookToken
        ? `${Deno.env.get('SUPABASE_URL')}/functions/v1/uazapi-webhook?token=${webhookToken}`
        : `${Deno.env.get('SUPABASE_URL')}/functions/v1/uazapi-webhook`;

      if (existing) {
        console.log('Reusing existing UazAPI instance:', { instance_name, id: existing.id });
        instanceToken = existing.token;
        instanceId = existing.id;
        instanceReused = true;
        // Instancia reusada pode ter sido criada SEM webhook (so o /instance/init
        // do branch de criacao passa o webhook) -> garantir aqui, senao a org
        // envia mensagens mas nunca recebe.
        await ensureWebhook(serverUrl, instanceToken, webhookUrl);
      } else {
        // Criar nova instancia no servidor UazAPI (fluxo original)
        console.log('Creating new UazAPI instance:', { instance_name });
        const initResult = await callUazApi(`${serverUrl}/instance/init`, 'POST', adminToken, {
          name: instance_name,
          webhook: webhookUrl,
        }, 'admintoken');

        if (!initResult.ok) {
          console.error('UazAPI init failed:', initResult);
          return errorResponse('Falha ao criar instancia no UazAPI', 502, origin);
        }

        const initData = initResult.data as Record<string, unknown>;
        instanceToken = ((initData?.token as string)
          || ((initData?.instance as Record<string, unknown>)?.token as string)
          || '');
        instanceId = ((initData?.id as string)
          || ((initData?.instance as Record<string, unknown>)?.id as string)
          || instance_name);

        if (!instanceToken) {
          console.error('UazAPI init response missing token:', initData);
          return errorResponse('Resposta do UazAPI nao contem token da instancia', 502, origin);
        }
      }

      // Fase 82-03: canal NOVO nasce cifrado — grava token_encrypted + token_sha256 +
      // is_token_encrypted, SEM token plaintext. Readers (getUazToken) ja preferem o cifrado;
      // webhook resolve por token_sha256 (estrategia 1b). Nao reintroduz segredo plaintext.
      const tokenEncrypted = await encryptApiKey(instanceToken);
      const tokenHash = await tokenSha256(instanceToken);

      // Salvar canal no banco
      const { data: channel, error: insertErr } = await serviceClient
        .from('channels_crmecoup')
        .insert({
          type: 'whatsapp',
          provider: 'UazAPI',
          is_active: true,
          org_id,
          config_json: {
            token_encrypted: tokenEncrypted,
            token_sha256: tokenHash,
            is_token_encrypted: true,
            instance_name,
            instance_id: instanceId,
            base_url: serverUrl,
            webhook_url: webhookUrl,
            connection_status: 'disconnected',
          },
        })
        .select('id')
        .single();

      if (insertErr) {
        console.error('DB insert error:', insertErr);
        return errorResponse('Falha ao salvar canal no banco', 500, origin);
      }

      console.log('Instance created successfully:', { channel_id: channel.id, instance_name, instance_reused: instanceReused });
      return jsonResponse({
        success: true,
        channel_id: channel.id,
        instance_name,
        connection_status: 'disconnected',
        instance_reused: instanceReused,
      }, 201, origin);
    }

    // ============================
    // Acoes que requerem channel_id
    // ============================
    const { channel_id } = body;
    if (!channel_id) return errorResponse('Campo obrigatorio: channel_id', 400, origin);

    // Buscar canal via service client (RLS nao funciona sem set_current_org_id em Edge Functions)
    const { data: channel, error: chErr } = await serviceClient
      .from('channels_crmecoup')
      .select('id, org_id, config_json')
      .eq('id', channel_id)
      .single();

    if (chErr || !channel) return errorResponse('Canal nao encontrado', 404, origin);

    // Verificar que o usuario pertence a org do canal
    const hasAccess = await verifyAdminRole(serviceClient, user.id, channel.org_id);
    if (!hasAccess) return errorResponse('Sem permissao para acessar este canal', 403, origin);

    const config = channel.config_json as Record<string, unknown>;
    // Fase 82-01: resolve token tolerante (token_encrypted cifrado ou token legado).
    // Read unico que alimenta connect/status/disconnect/import-history.
    const token = await getUazToken(channel);
    // SEC-03 (auditoria fatia2): se base_url veio do banco (config_json), valida
    // contra SSRF antes de usar em callUazApi. serverUrl (Deno.env) e confiavel.
    if (config?.base_url) {
      try {
        validateUrl(String(config.base_url));
      } catch (e) {
        if (e instanceof SsrfError) return errorResponse(`base_url bloqueada: ${e.message}`, 400, origin);
        throw e;
      }
    }
    const baseUrl = (config?.base_url as string) || serverUrl;

    // delete-with-data nao precisa de token (token so serve pra chamar /instance/delete
    // no UazAPI, ja protegido por guard `if (isUazApi && adminToken)` mais abaixo).
    // Permite deletar canais "fantasma" criados com config_json vazio.
    if (action !== 'delete-with-data' && !token) return errorResponse('Canal sem token de instancia', 400, origin);

    // ============================
    // ACTION: CONNECT
    // ============================
    if (action === 'connect') {
      console.log('Connecting instance:', { channel_id });

      // Defesa em profundidade: toda conexao garante o webhook na instancia.
      // Cobre instancias antigas que ficaram sem webhook (reuso pre-fix).
      const expectedWebhookUrl = (config?.webhook_url as string) || (() => {
        const wt = Deno.env.get('UAZAPI_WEBHOOK_TOKEN') || '';
        return wt
          ? `${Deno.env.get('SUPABASE_URL')}/functions/v1/uazapi-webhook?token=${wt}`
          : `${Deno.env.get('SUPABASE_URL')}/functions/v1/uazapi-webhook`;
      })();
      await ensureWebhook(baseUrl, token, expectedWebhookUrl);

      const connectResult = await callUazApi(`${baseUrl}/instance/connect`, 'POST', token);

      if (!connectResult.ok) {
        console.error('UazAPI connect failed:', connectResult);
        return errorResponse('Falha ao gerar QR code', 502, origin);
      }

      const qrcode = extractQrCode(connectResult.data);
      if (!qrcode) {
        // Pode ser que ja esteja conectado
        const status = extractStatus(connectResult.data);
        if (status === 'connected') {
          await serviceClient
            .from('channels_crmecoup')
            .update({ config_json: { ...config, connection_status: 'connected' } })
            .eq('id', channel_id);
          return jsonResponse({ success: true, connection_status: 'connected', already_connected: true }, 200, origin);
        }
        console.error('No QR code in response:', connectResult.data);
        return errorResponse('QR code nao retornado pelo UazAPI', 502, origin);
      }

      // Atualizar status para connecting
      await serviceClient
        .from('channels_crmecoup')
        .update({ config_json: { ...config, connection_status: 'connecting' } })
        .eq('id', channel_id);

      return jsonResponse({ success: true, qrcode, connection_status: 'connecting' }, 200, origin);
    }

    // ============================
    // ACTION: STATUS
    // ============================
    if (action === 'status') {
      // Qualquer membro pode ver status (RLS ja filtrou o canal)
      const statusResult = await callUazApi(`${baseUrl}/instance/status`, 'GET', token);

      if (!statusResult.ok) {
        console.error('UazAPI status failed:', statusResult);
        // Nao retornar erro — assumir desconectado
        return jsonResponse({ success: true, connection_status: 'disconnected' }, 200, origin);
      }

      const newStatus = extractStatus(statusResult.data);
      const currentStatus = config?.connection_status as string;

      // Extrai owner_phone do payload do UazAPI (formato: { instance: { owner: "55..." } })
      // Só atualiza se ainda não tem OU mudou — usado pra detectar auto-DM no webhook.
      const ownerFromUaz = (statusResult.data as any)?.instance?.owner?.toString().replace(/\D/g, '');
      const profileName = (statusResult.data as any)?.instance?.profileName;

      const needsUpdate =
        newStatus !== currentStatus ||
        (ownerFromUaz && ownerFromUaz !== config?.owner_phone) ||
        (profileName && profileName !== config?.profile_name);

      if (needsUpdate) {
        await serviceClient
          .from('channels_crmecoup')
          .update({
            config_json: {
              ...config,
              connection_status: newStatus,
              ...(ownerFromUaz ? { owner_phone: ownerFromUaz } : {}),
              ...(profileName ? { profile_name: profileName } : {}),
            },
          })
          .eq('id', channel_id);
      }

      return jsonResponse({
        success: true,
        connection_status: newStatus,
        instance_name: config?.instance_name,
        owner_phone: ownerFromUaz || config?.owner_phone,
      }, 200, origin);
    }

    // ============================
    // ACTION: DISCONNECT
    // ============================
    if (action === 'disconnect') {

      console.log('Disconnecting instance:', { channel_id });
      const disconnectResult = await callUazApi(`${baseUrl}/instance/disconnect`, 'POST', token);

      if (!disconnectResult.ok) {
        console.error('UazAPI disconnect failed:', disconnectResult);
        return errorResponse('Falha ao desconectar instancia', 502, origin);
      }

      await serviceClient
        .from('channels_crmecoup')
        .update({ config_json: { ...config, connection_status: 'disconnected' } })
        .eq('id', channel_id);

      return jsonResponse({ success: true, connection_status: 'disconnected' }, 200, origin);
    }

    // ============================
    // ACTION: IMPORT-HISTORY — imports ONE chat at a time
    // Frontend calls this in a loop for each chatId
    // ============================
    if (action === 'import-history') {
      const chatId = (body as any).chat_id as string | undefined;

      // Se nao ha chat_id, retorna a lista de chats recentes (leve, fail-fast).
      // Estrategia: uma unica chamada ao /chat/find. Quando a instancia acabou de
      // conectar via QR, o UazAPI ainda esta sincronizando o historico do WhatsApp Web
      // e retorna total_chats=0. Nesse caso retornamos syncing:true para o frontend
      // aguardar e re-tentar (logica de retry fica no frontend, nao aqui).
      if (!chatId) {
        const days = body.days ?? 7;
        console.log('📋 [import-history list] iniciando listagem fail-fast:', { channel_id, days });

        const cutoffMs = Date.now() - (days * 24 * 60 * 60 * 1000);

        // Uma unica chamada ao UazAPI (sem retry bloqueante).
        const chatsResult = await callUazApi(`${baseUrl}/chat/find`, 'POST', token, {
          wa_isGroup: false,
          sort: '-wa_lastMsgTimestamp',
          limit: 200,
        });
        if (!chatsResult.ok) {
          return errorResponse('Falha ao buscar chats do UazAPI', 502, origin);
        }

        const chatsData = chatsResult.data as Record<string, unknown>;

        // Suporte a resposta como array direto ou objeto com .chats
        const allChats = (Array.isArray(chatsData) ? chatsData : (chatsData?.chats as unknown[])) || [];

        // Extrair o total reportado pelo UazAPI para detectar estado de sync.
        // Se chatsData for array direto, nao ha totalChatsStats/pagination: usa allChats.length.
        const totalChats = (() => {
          if (Array.isArray(chatsData)) return allChats.length;
          const stats = chatsData?.totalChatsStats as Record<string, any> | undefined;
          const statTotal = stats?.total_chats?.total;
          if (typeof statTotal === 'number') return statTotal;
          const pag = chatsData?.pagination as Record<string, any> | undefined;
          if (typeof pag?.totalRecords === 'number') return pag.totalRecords;
          return allChats.length;
        })();

        const individuals = allChats.filter((chat: any) => {
          const id = (chat.wa_chatid || chat.chatid || chat.id || '') as string;
          const isGroup = chat.wa_isGroup || chat.isGroup || false;
          return !isGroup && id.endsWith('@s.whatsapp.net');
        });

        const recentChats = individuals
          .filter((chat: any) => {
            const rawTs = (chat.wa_lastMsgTimestamp || chat.lastMsgTimestamp || 0) as number;
            const lastTsMs = rawTs > 1e12 ? rawTs : rawTs * 1000;
            return lastTsMs >= cutoffMs;
          })
          .map((chat: any) => ({
            chat_id: chat.wa_chatid || chat.chatid || chat.id,
            name: chat.name || chat.wa_name || '',
            phone: (chat.wa_chatid || '').replace('@s.whatsapp.net', ''),
            last_msg_ts: chat.wa_lastMsgTimestamp || chat.lastMsgTimestamp || 0,
          }))
          .slice(0, 50);

        const diagnostics = {
          uazapi_total: allChats.length,
          individuals: individuals.length,
          recent: recentChats.length,
          total_chats: totalChats,
        };
        console.log(`📥 [import-history list] channel=${channel_id}`, diagnostics);

        // syncing=true: sem chats recentes E total reportado pelo UazAPI e 0.
        // Significa que a instancia ainda esta sincronizando o historico do WhatsApp Web.
        // syncing=false: ha chats recentes, ou ha total>0 mas nenhum recente (conta real sem msgs no periodo).
        const syncing = recentChats.length === 0 && totalChats === 0;

        return jsonResponse({
          success: true,
          chats: recentChats,
          total: recentChats.length,
          syncing,
          diagnostics,
        }, 200, origin);
      }

      // Import a single chat
      const MAX_MESSAGES = 30;
      const phone = chatId.replace('@s.whatsapp.net', '').replace(/\D/g, '');
      const chatName = ((body as any).chat_name || '') as string;

      if (!phone || phone.length > 15) {
        return errorResponse('Telefone invalido', 400, origin);
      }

      const normalizedPhone = normalizePhone(phone);
      const phoneVariations = getPhoneSearchVariations(normalizedPhone);

      // Find or create contact
      const { data: existingContacts } = await serviceClient
        .from('contacts_crmecoup')
        .select('*')
        .in('phone', phoneVariations)
        .eq('org_id', channel.org_id);

      let contact = existingContacts?.[0];
      if (!contact) {
        const { data: newContact, error: contactErr } = await serviceClient
          .from('contacts_crmecoup')
          .insert({
            name: chatName || `Contato ${normalizedPhone.slice(-4)}`,
            phone: normalizedPhone,
            org_id: channel.org_id,
            external_id: phone,
          })
          .select()
          .single();
        if (contactErr) return errorResponse('Falha ao criar contato', 500, origin);
        contact = newContact;
      }

      // Find or create conversation
      const { data: existingConv } = await serviceClient
        .from('conversations_crmecoup')
        .select('*')
        .eq('contact_id', contact.id)
        .eq('channel_id', channel_id)
        .maybeSingle();

      let conversation = existingConv;
      if (!conversation) {
        const { data: newConv, error: convErr } = await serviceClient
          .from('conversations_crmecoup')
          .insert({ contact_id: contact.id, channel_id, org_id: channel.org_id, status: 'open' })
          .select()
          .single();
        if (convErr) return errorResponse('Falha ao criar conversa', 500, origin);
        conversation = newConv;
      }

      // Fetch messages — UazAPI uses 'chatid' (lowercase, no camelCase)
      const msgsResult = await callUazApi(`${baseUrl}/message/find`, 'POST', token, {
        chatid: chatId, limit: MAX_MESSAGES, offset: 0,
      });

      if (!msgsResult.ok) return errorResponse('Falha ao buscar mensagens', 502, origin);

      const msgsData = msgsResult.data as Record<string, unknown>;
      const messages = (Array.isArray(msgsData) ? msgsData : (msgsData?.messages as unknown[])) || [];

      let imported = 0;
      let skipped = 0;
      let latestTimestamp: string | null = null;

      // Media type mapping: UazAPI messageType -> normalized media_type
      const mediaTypeMap: Record<string, string> = {
        ImageMessage: 'image',
        image: 'image',
        AudioMessage: 'audio',
        audio: 'audio',
        VideoMessage: 'video',
        video: 'video',
        DocumentMessage: 'document',
        document: 'document',
        StickerMessage: 'image',
        sticker: 'image',
      };

      // Fallback body for media types without caption
      const mediaFallbackBody: Record<string, string> = {
        image: 'Imagem',
        audio: 'Audio',
        video: 'Video',
        document: 'Documento',
      };

      for (const msg of messages) {
        const m = msg as Record<string, unknown>;
        const fromMe = m.fromMe as boolean;
        const msgTimestamp = m.messageTimestamp as number;
        const msgType = (m.messageType || 'text') as string;
        const msgId = (m.id || m.messageid || m.messageId || '') as string;

        // Extract media URL and type
        let mediaUrl: string | null = null;
        let mediaType: string | null = null;
        const resolvedMediaType = mediaTypeMap[msgType] || null;

        // For media messages, download via UazAPI to get permanent fileURL
        if (resolvedMediaType && msgId) {
          try {
            const cleanId = msgId.includes(':') ? msgId.split(':').pop()! : msgId;
            const dlResult = await callUazApi(`${baseUrl}/message/download`, 'POST', token, {
              id: cleanId, return_base64: false, return_link: true,
            });
            if (dlResult.ok) {
              const dl = dlResult.data as Record<string, unknown>;
              mediaUrl = (dl.fileURL || dl.url || dl.link || null) as string | null;
              if (mediaUrl) mediaType = resolvedMediaType;
            }
          } catch { /* skip media if download fails */ }
        }

        let msgBody = '';
        if (typeof m.content === 'string') msgBody = m.content;
        else if (m.content && typeof m.content === 'object') {
          const c = m.content as Record<string, unknown>;
          msgBody = (c.text || c.caption || c.description || '') as string;
        }
        if (!msgBody && typeof m.text === 'string') msgBody = m.text;
        if (!msgBody && typeof m.body === 'string') msgBody = m.body;
        if (!msgBody && msgType === 'text') { skipped++; continue; }
        if (!msgBody) {
          msgBody = mediaFallbackBody[resolvedMediaType || ''] || 'Midia';
        }

        const direction = fromMe ? 'out' : 'in';
        // UazAPI timestamps can be in seconds or milliseconds
        const tsMs = msgTimestamp > 1e12 ? msgTimestamp : msgTimestamp * 1000;
        const createdAt = new Date(tsMs).toISOString();

        // Dedup — if exists but missing media, update it
        if (msgId) {
          const { data: ex } = await serviceClient.from('messages_crmecoup').select('id, media_url, body')
            .eq('provider_message_id', msgId).eq('conversation_id', conversation.id).maybeSingle();
          if (ex) {
            if (mediaUrl && !ex.media_url) {
              // Update existing message with media
              await serviceClient.from('messages_crmecoup').update({
                media_url: mediaUrl,
                media_type: mediaType,
                body: msgBody || ex.body,
              }).eq('id', ex.id);
              imported++;
            } else {
              skipped++;
            }
            continue;
          }
        }

        const insertData: Record<string, unknown> = {
          org_id: channel.org_id, conversation_id: conversation.id, contact_id: contact.id,
          direction, body: msgBody, status: 'delivered', provider_message_id: msgId || null, created_at: createdAt,
        };

        if (mediaUrl) insertData.media_url = mediaUrl;
        if (mediaType) insertData.media_type = mediaType;

        const { error: insertErr } = await serviceClient.from('messages_crmecoup').insert(insertData);

        if (insertErr) { skipped++; } else {
          imported++;
          if (!latestTimestamp || createdAt > latestTimestamp) latestTimestamp = createdAt;
        }
      }

      // Update conversation
      if (latestTimestamp) {
        await serviceClient.from('conversations_crmecoup').update({
          last_message_at: latestTimestamp, updated_at: new Date().toISOString(),
        }).eq('id', conversation.id);
      }

      return jsonResponse({ success: true, imported_messages: imported, skipped, contact_name: contact.name }, 200, origin);
    }

    // ============================
    // ACTION: DELETE-WITH-DATA
    // ============================
    if (action === 'delete-with-data') {
      const { delete_messages } = body;

      console.log('Deleting channel with data:', { channel_id, delete_messages });

      const deletedResult: Record<string, unknown> = {};

      // If delete_messages is true, delete messages and conversations first
      if (delete_messages) {
        // Find conversations for this channel
        const { data: conversations } = await serviceClient
          .from('conversations_crmecoup')
          .select('id')
          .eq('channel_id', channel_id);
        const conversationIds = (conversations || []).map((c: { id: string }) => c.id);

        if (conversationIds.length > 0) {
          // Delete messages in batches
          let totalMessages = 0;
          for (let i = 0; i < conversationIds.length; i += 100) {
            const batch = conversationIds.slice(i, i + 100);
            const { count } = await serviceClient
              .from('messages_crmecoup')
              .delete({ count: 'exact' })
              .in('conversation_id', batch);
            totalMessages += count || 0;
          }
          deletedResult.messages = totalMessages;
          console.log(`Deleted ${totalMessages} messages`);

          // Fase 68-02: campaign_messages_crmecoup foi dropada (tabela fantasma); campaign_id fica em messages_crmecoup

          // Delete conversations
          const { count: convCount } = await serviceClient
            .from('conversations_crmecoup')
            .delete({ count: 'exact' })
            .eq('channel_id', channel_id);
          deletedResult.conversations = convCount || 0;
          console.log(`Deleted ${deletedResult.conversations} conversations`);
        } else {
          deletedResult.messages = 0;
          deletedResult.conversations = 0;
        }
      }

      // Delete UazAPI instance if applicable
      const isUazApi = config?.instance_name && baseUrl;
      deletedResult.uazapi_instance = false;
      if (isUazApi && adminToken) {
        try {
          console.log('Deleting UazAPI instance:', config.instance_name);
          await fetch(`${baseUrl}/instance/delete`, {
            method: 'DELETE',
            headers: {
              'Content-Type': 'application/json',
              'admintoken': adminToken,
            },
            body: JSON.stringify({ name: config.instance_name }),
          });
          deletedResult.uazapi_instance = true;
        } catch (e) {
          console.error('Failed to delete UazAPI instance:', e);
        }
      }

      // Delete the channel itself
      const { error: deleteErr } = await serviceClient
        .from('channels_crmecoup')
        .delete()
        .eq('id', channel_id);

      if (deleteErr) {
        console.error('Error deleting channel:', deleteErr);
        return errorResponse('Falha ao deletar canal', 500, origin);
      }

      deletedResult.channel = true;
      console.log('Channel deleted successfully:', { channel_id, deletedResult });

      return jsonResponse({ success: true, deleted: deletedResult }, 200, origin);
    }

    return errorResponse('Action nao implementada', 400, origin);
  } catch (error) {
    console.error('Error in uazapi-instance:', error);
    return errorResponse(sanitizeError(error), 500, origin);
  }
});

// === Phone normalization helpers (simplified from webhook) ===
function normalizePhone(phone: string): string {
  const clean = phone.replace(/\D/g, '');
  if (clean.startsWith('55')) {
    const local = clean.slice(2);
    return '55' + normalizeBrazilian(local);
  }
  if (clean.length >= 10) {
    return '55' + normalizeBrazilian(clean);
  }
  return clean;
}

function normalizeBrazilian(number: string): string {
  const clean = number.replace(/^55/, '');
  if (clean.length === 10) {
    const ddd = clean.slice(0, 2);
    const phoneNum = clean.slice(2);
    if (['6','7','8','9'].includes(phoneNum[0])) {
      return ddd + '9' + phoneNum;
    }
    return clean;
  }
  if (clean.length === 11) {
    return clean;
  }
  return clean;
}

function getPhoneSearchVariations(normalizedPhone: string): string[] {
  const variations = [normalizedPhone];
  if (normalizedPhone.startsWith('55')) {
    const withoutCountry = normalizedPhone.slice(2);
    variations.push(withoutCountry);
    if (withoutCountry.length === 11) {
      const ddd = withoutCountry.slice(0, 2);
      const phoneNum = withoutCountry.slice(3);
      variations.push('55' + ddd + phoneNum);
      variations.push(ddd + phoneNum);
    }
    if (withoutCountry.length === 10) {
      const ddd = withoutCountry.slice(0, 2);
      const phoneNum = withoutCountry.slice(2);
      if (['6','7','8','9'].includes(phoneNum[0])) {
        variations.push('55' + ddd + '9' + phoneNum);
        variations.push(ddd + '9' + phoneNum);
      }
    }
  }
  return [...new Set(variations)];
}

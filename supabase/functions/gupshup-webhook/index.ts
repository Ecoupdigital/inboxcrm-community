/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
// supabase/functions/gupshup-webhook/index.ts
// deno-lint-ignore-file no-explicit-any
//
// Webhook receptor para Gupshup BSP (WhatsApp).
//
// Diferencas frente a whatsapp-cloud-webhook:
//  - verify_jwt = false (Gupshup nao envia JWT)
//  - Gupshup NAO assina o body com HMAC (TODO V2: IP whitelist)
//  - Payload top-level: { app, timestamp, version, type, payload }
//  - Channel resolve via config_json->>'app_name' = body.app
//
// Sempre retorna HTTP 200 (mesmo em erro logico) para evitar retry
// infinito de Gupshup. Erros sao registrados em
// gupshup_webhook_events_crmecoup com processing_status='failed'.

import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { getCorsHeaders, jsonResponse } from "../_shared/cors.ts";
import { sanitizeError } from "../_shared/sanitize-error.ts";
import { tryAutoAssignNewConversation, sendTransitionMessage } from "../_shared/auto-assign.ts";
import {
  findOrCreateContact,
  findOrCreateConversation,
  normalizePhoneNumberBR,
} from "../_shared/conversation-helpers.ts";
import { downloadAndStore, MediaDownloadError } from "./media.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

type GupshupEventType =
  | "message"
  | "message-event"
  | "user-event"
  | "template-event"
  | "account-event"
  | "billing-event"
  | "system-event";

interface GupshupWebhookBody {
  app: string;
  timestamp: number;
  version: number;
  type: GupshupEventType;
  payload: Record<string, any>;
}

/**
 * Map Gupshup inbound message type -> internal messages_crmecoup.type.
 */
function mapGupshupMessageType(gsType: string): string {
  const map: Record<string, string> = {
    text: "text",
    image: "image",
    file: "document",
    audio: "audio",
    video: "video",
    contact: "contact",
    location: "location",
    button_reply: "button_reply",
    list_reply: "list_reply",
  };
  return map[gsType] || "text";
}

// Media download/store implementacao em ./media.ts (extraido Fase 52-02 com
// SSRF guard, allowlist Gupshup CDN, size guard 25MB, content-type guard).

serve(async (req) => {
  const origin = req.headers.get("origin");
  const corsH = getCorsHeaders(origin);

  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsH });
  }
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405, headers: corsH });
  }

  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

  // Extract auth token from URL path:
  //   /functions/v1/gupshup-webhook/<token>  → pathToken = <token>
  //   /functions/v1/gupshup-webhook          → pathToken = null (legacy fallback)
  const reqUrl = new URL(req.url);
  const pathParts = reqUrl.pathname.split("/").filter(Boolean);
  const wIdx = pathParts.indexOf("gupshup-webhook");
  const pathToken: string | null =
    wIdx >= 0 && pathParts.length > wIdx + 1 ? pathParts[wIdx + 1] : null;

  let body: GupshupWebhookBody;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON" }, 400, origin);
  }

  // ============================================================
  // META-STYLE PAYLOAD DETECTION (Fase 53-hotpatch)
  //
  // WABAs provisionadas via Cloud API moderno fazem Gupshup repassar webhook
  // raw Meta (object: "whatsapp_business_account", entry: [...]), nao formato
  // Gupshup nativo (type: "message" / "message-event"). Sem esse handler,
  // payload era rejeitado silenciosamente em "malformed".
  // Mirror: /home/projects/Gestor-Donvicente/src/lib/whatsapp/providers/gupshup.ts:484
  // ============================================================
  const anyBody = body as any;
  const isMetaStyle =
    anyBody &&
    anyBody.object === "whatsapp_business_account" &&
    Array.isArray(anyBody.entry);

  if (isMetaStyle) {
    console.log("[gupshup-webhook] 🔀 Meta-style payload detected, dispatching parser");
    return await handleMetaStylePayload(
      admin,
      pathToken,
      anyBody,
      origin,
    );
  }

  // Validacao minima top-level (formato Gupshup nativo)
  if (!body || typeof body !== "object" || !body.app || !body.type) {
    console.warn("[gupshup-webhook] malformed body (missing app/type)");
    // Retorna 200 mesmo assim pra Gupshup nao reentregar
    return jsonResponse({ ok: true, skipped: true, reason: "malformed" }, 200, origin);
  }

  // 1) Resolve channel
  //    Caminho seguro: token-no-path -> match em config_json->>'webhook_secret'
  //    Fallback legacy: sem token na URL, resolve via config_json->>'app_name' = body.app
  //    (apenas para canais SEM webhook_secret configurado — canal que tem secret
  //     OBRIGA uso do token, mesmo que o body.app bata, pra evitar bypass).
  let channel: { id: string; org_id: string; config_json: any } | null = null;

  if (pathToken) {
    // ⚠️ Auth via token: filtra config_json->>'webhook_secret' = pathToken
    const { data, error } = await admin
      .from("channels_crmecoup")
      .select("id, org_id, config_json")
      .eq("type", "whatsapp_gupshup")
      .eq("is_active", true)
      .filter("config_json->>webhook_secret", "eq", pathToken)
      .maybeSingle();

    if (error) {
      console.error("[gupshup-webhook] ❌ channel lookup error (token)", error);
      return jsonResponse({ error: "INTERNAL" }, 500, origin);
    }
    if (!data) {
      console.warn(
        `[gupshup-webhook] ⚠️ INVALID_WEBHOOK_TOKEN attempt: ${pathToken.substring(0, 8)}…`,
      );
      return jsonResponse({ error: "INVALID_WEBHOOK_TOKEN" }, 401, origin);
    }
    channel = data;
    console.log(`[gupshup-webhook] ✅ token-auth ok channel_id=${channel.id}`);
  } else {
    // Sem token: fluxo legacy via app_name
    const { data, error } = await admin
      .from("channels_crmecoup")
      .select("id, org_id, config_json")
      .eq("type", "whatsapp_gupshup")
      .eq("is_active", true)
      .filter("config_json->>app_name", "eq", body.app)
      .maybeSingle();

    if (error) {
      console.error("[gupshup-webhook] ❌ channel lookup error (legacy)", error);
      return jsonResponse({ ok: true, lookup_error: true }, 200, origin);
    }
    if (!data) {
      console.log(`[gupshup-webhook] no channel for app=${body.app}`);
      return jsonResponse(
        { ok: true, skipped: true, reason: "channel_not_found" },
        200,
        origin,
      );
    }
    // Se canal tem webhook_secret configurado, REJEITAR fallback (forca uso do token)
    if (data.config_json?.webhook_secret) {
      console.warn(
        `[gupshup-webhook] ⚠️ TOKEN_REQUIRED: channel ${data.id} has webhook_secret but request has no token`,
      );
      return jsonResponse({ error: "TOKEN_REQUIRED" }, 401, origin);
    }
    // SECURITY #33: FAIL-CLOSED. O fallback legacy resolvia o canal por `body.app`
    // (app_name, controlado pelo remetente) sem token/secret — qualquer um que soubesse
    // o nome do app injetava mensagens forjadas. Agora exige sempre o token na URL.
    // (Prod não tem canal gupshup sem webhook_secret, então isto não quebra nada live.)
    console.warn(
      `[gupshup-webhook] SECURITY #33: legacy channel ${data.id} sem webhook_secret — rejeitado. Recrie/rotate o canal pra gerar token.`,
    );
    return jsonResponse({ error: "TOKEN_REQUIRED" }, 401, origin);
  }

  // 2) Extract gupshup_message_id (varies by event type)
  //
  // Importante: para `message-event` (DLR), o mesmo gsId muda de status
  // sequencialmente (sent -> delivered -> read). Como a chave UNIQUE e
  // (channel_id, gupshup_message_id, event_type), incluimos o sub-status
  // do DLR no gupshup_message_id pra permitir processar cada transicao
  // uma unica vez sem bloquear as subsequentes.
  const payload = (body.payload || {}) as Record<string, any>;
  let gupshupMessageId: string =
    (payload.id as string) ||
    (payload.gsId as string) ||
    `${body.type}-${body.timestamp}`;
  if (body.type === "message-event" && payload.type) {
    gupshupMessageId = `${gupshupMessageId}:${payload.type}`;
  }

  // 3) Idempotency: lookup existing event row
  const { data: existingEvent, error: existingErr } = await admin
    .from("gupshup_webhook_events_crmecoup")
    .select("id, processed")
    .eq("channel_id", channel.id)
    .eq("gupshup_message_id", gupshupMessageId)
    .eq("event_type", body.type)
    .maybeSingle();

  if (existingErr) {
    console.error("[gupshup-webhook] existing event lookup error", existingErr);
  }

  if (existingEvent && existingEvent.processed) {
    return jsonResponse({ ok: true, duplicate: true }, 200, origin);
  }

  // Inserir event row se nao existe (idempotent via UNIQUE constraint)
  let eventRowId: string;
  if (existingEvent) {
    eventRowId = existingEvent.id as string;
  } else {
    const { data: inserted, error: insErr } = await admin
      .from("gupshup_webhook_events_crmecoup")
      .insert({
        channel_id: channel.id,
        org_id: channel.org_id,
        event_type: body.type,
        gupshup_message_id: gupshupMessageId,
        payload_json: body,
      })
      .select("id")
      .single();

    if (insErr || !inserted) {
      // Race condition: outra requisicao paralela inseriu primeiro.
      // Re-busca pra obter o id e prosseguir (ou aceita duplicate).
      const { data: recheck } = await admin
        .from("gupshup_webhook_events_crmecoup")
        .select("id, processed")
        .eq("channel_id", channel.id)
        .eq("gupshup_message_id", gupshupMessageId)
        .eq("event_type", body.type)
        .maybeSingle();
      if (recheck) {
        if (recheck.processed) {
          return jsonResponse({ ok: true, duplicate: true }, 200, origin);
        }
        eventRowId = recheck.id as string;
      } else {
        console.error("[gupshup-webhook] event insert failed", insErr);
        return jsonResponse({ ok: true, insert_error: true }, 200, origin);
      }
    } else {
      eventRowId = inserted.id as string;
    }
  }

  // 4) Branch per event type
  try {
    if (body.type === "message") {
      await handleInboundMessage(admin, channel, payload);
    } else if (body.type === "message-event") {
      await handleMessageEvent(admin, channel, payload);
    } else if (body.type === "template-event") {
      await handleTemplateEvent(admin, channel, payload);
    } else if (body.type === "user-event") {
      console.log("[gupshup-webhook] user-event", payload);
    } else {
      // account-event, billing-event, system-event -> log only (audit row ja gravada)
      console.log(`[gupshup-webhook] ${body.type}`, payload);
    }

    // Mark processed
    await admin
      .from("gupshup_webhook_events_crmecoup")
      .update({
        processed: true,
        processing_status: "success",
        processed_at: new Date().toISOString(),
      })
      .eq("id", eventRowId);

    return jsonResponse({ ok: true }, 200, origin);
  } catch (err) {
    console.error("[gupshup-webhook] processing error", err);
    await admin
      .from("gupshup_webhook_events_crmecoup")
      .update({
        processed: false,
        processing_status: "failed",
        error_message: sanitizeError(err),
        retry_count: 1,
      })
      .eq("id", eventRowId);
    // 200 mesmo em erro pra evitar retry infinito
    return jsonResponse({ ok: false, error: sanitizeError(err) }, 200, origin);
  }
});

/**
 * Inbound message:
 *  - Resolve/cria contact via phone
 *  - Resolve/cria conversation (last open por contact+channel)
 *  - Insere messages_crmecoup direction=in
 *  - Trigger trg_update_last_inbound (fase 31) ja dispara em qualquer canal
 */
async function handleInboundMessage(
  admin: any,
  channel: { id: string; org_id: string; config_json: any },
  payload: Record<string, any>,
): Promise<void> {
  const sender = (payload.sender || {}) as {
    phone?: string;
    name?: string;
    country_code?: string;
    dial_code?: string;
  };
  const payloadData = (payload.payload || {}) as Record<string, any>;
  const gsType = (payload.type as string) || "text";

  // Fase 90: reaction (emoji em cima de mensagem) NÃO vira mensagem no CRM.
  // Antes caía no fallback JSON.stringify → body "{}" → INSERT disparava a
  // automação new_message → IA respondia a um emoji (caso real: conversa do
  // Fábio Pereira, 2026-07-03). Guard aqui cobre caminho nativo E Meta-style.
  if (gsType === "reaction") {
    console.log(`↩️ Reaction inbound ignorada (não vira mensagem nem dispara automação)`);
    return;
  }

  const internalType = mapGupshupMessageType(gsType);
  const providerMessageId = (payload.id as string) || null;

  // Fase 52-04: normalizar phone E.164 BR antes de qualquer lookup.
  // Sem isso, mesmo numero vindo via UazAPI ("5511987654321") e via
  // Gupshup ("+55 11 98765-4321") cria 2 contatos distintos.
  const senderPhoneRaw = sender.phone || "";
  const senderName = sender.name || null;
  const phoneNormalized = normalizePhoneNumberBR(senderPhoneRaw);

  if (!phoneNormalized) {
    console.warn(
      "[gupshup-webhook] inbound message com sender.phone invalido:",
      senderPhoneRaw,
    );
    return;
  }

  // Fase 52-03: Advisory lock pre-insert pra race condition de webhooks concorrentes
  // (preempt — primeira camada). Se outra requisicao paralela ja segura o lock
  // pra mesma (channel_id, gupshup_message_id), pula processamento downstream.
  // O lock e XACT (transaction-scoped), liberado no fim da transacao do RPC.
  if (providerMessageId) {
    const lockKey = `gupshup-msg:${channel.id}:${providerMessageId}`;
    const { data: lockResult, error: lockErr } = await admin.rpc(
      "try_advisory_lock_message",
      { p_key: lockKey },
    );
    if (lockErr) {
      console.warn(
        "[gupshup-webhook] advisory lock rpc error (continuing without preempt):",
        lockErr,
      );
      // Nao throw: ON CONFLICT no INSERT abaixo e a ultima trincheira.
    } else if (lockResult === false) {
      console.warn(
        `[gupshup-webhook] ⚠️ skipped concurrent: ${lockKey}`,
      );
      return;
    }
  }

  // Fase 52-04: usa helpers compartilhados (`_shared/conversation-helpers.ts`).
  // - findOrCreateContact: lookup por phone normalizado E.164 BR + fallback
  //   12-digitos. Garante cross-provider dedup (Gupshup + UazAPI + WACL
  //   vendo o mesmo phone caem no mesmo contact_id).
  // - findOrCreateConversation: cria com platform='whatsapp' (hardcoded no
  //   helper) e conversation_key para idempotency cross-provider.
  const { contact, wasCreated: contactCreated } = await findOrCreateContact(
    admin,
    channel.org_id,
    phoneNormalized,
    senderName,
  );
  if (contactCreated) {
    console.log(
      `[gupshup-webhook] ✅ contact created phone=${phoneNormalized} id=${contact.id}`,
    );
  }

  const conversationKey = `gupshup:${channel.id}:${phoneNormalized}`;
  const { conversation, wasCreated: convCreated } = await findOrCreateConversation(
    admin,
    channel.org_id,
    channel.id,
    contact.id,
    conversationKey,
  );
  if (convCreated) {
    console.log(
      `[gupshup-webhook] ✅ conversation created (platform=whatsapp) id=${conversation.id} key=${conversationKey}`,
    );
  }

  // Extract message body / media / interactive
  let bodyText: string | null = null;
  let mediaUrl: string | null = null;
  let mediaError: string | null = null;
  let interactiveResponseId: string | null = null;
  let interactivePayload: Record<string, any> | null = null;

  if (gsType === "text") {
    bodyText = (payloadData.text as string) || null;
  } else if (["image", "video", "audio", "file"].includes(gsType)) {
    const remoteUrl = payloadData.url as string | undefined;
    if (remoteUrl) {
      try {
        mediaUrl = await downloadAndStore(
          admin,
          remoteUrl,
          channel.org_id,
          channel.id,
        );
      } catch (e) {
        if (e instanceof MediaDownloadError) {
          // SSRF/size/type guard rejeitou — preserva mensagem (texto/caption + metadata)
          // mas marca media_error pra inspecao posterior. Nao re-throw: midia perdida
          // nao deve bloquear o webhook.
          mediaError = e.code;
          console.warn(
            `[gupshup-webhook] ⚠️ media skipped: ${e.code} (${e.message})`,
          );
        } else {
          console.warn("[gupshup-webhook] ⚠️ media unexpected error", e);
          mediaError = "MEDIA_UNEXPECTED_ERROR";
        }
      }
    }
    bodyText = (payloadData.caption as string) || null;
  } else if (gsType === "location") {
    bodyText = JSON.stringify({
      lat: payloadData.latitude,
      lng: payloadData.longitude,
      name: payloadData.name,
      address: payloadData.address,
    });
  } else if (gsType === "contact") {
    bodyText = JSON.stringify(payloadData.contacts || payloadData);
  } else if (gsType === "button_reply") {
    interactiveResponseId = (payloadData.id as string) || null;
    interactivePayload = {
      title: payloadData.title,
      postbackText: payloadData.postbackText,
    };
    bodyText = (payloadData.title as string) || (payloadData.postbackText as string) || null;
  } else if (gsType === "list_reply") {
    interactiveResponseId = (payloadData.id as string) || null;
    interactivePayload = {
      title: payloadData.title,
      description: payloadData.description,
      postbackText: payloadData.postbackText,
    };
    bodyText = (payloadData.title as string) || null;
  } else {
    // Fallback: serializa payloadData inteiro
    bodyText = JSON.stringify(payloadData);
  }

  // body NOT NULL no schema: garantir fallback minimo
  const safeBody: string = bodyText && bodyText.length > 0
    ? bodyText
    : `[${gsType}]`;

  // media_type so e setado pra mensagens com midia (text -> null)
  const mediaType: string | null = ["image", "video", "audio", "file"].includes(gsType)
    ? internalType
    : null;

  // Fase 52-03: upsert com onConflict (conversation_id, provider_message_id)
  // como ultima trincheira de idempotency. Se outra requisicao paralela passou
  // do advisory lock (caso degradado), o UNIQUE index detecta duplicata e
  // ignoreDuplicates: true retorna sem erro + sem row no select.
  //
  // Fase 52-04: dados Gupshup-especificos preservados em metadata_json
  // (country_code, dial_code, sender_phone_raw pre-normalizacao) para inspecao
  // posterior e auditoria. Sem isso a info era descartada no INSERT.
  const messageRow = {
    org_id: channel.org_id,
    conversation_id: conversation.id,
    contact_id: contact.id,
    direction: "in",
    body: safeBody,
    media_url: mediaUrl,
    media_type: mediaType,
    provider_message_id: providerMessageId,
    status: "delivered",
    metadata_json: {
      provider: "gupshup",
      gs_type: gsType,
      gupshup_payload_type: payloadData?.type ?? null,
      interactive_response_id: interactiveResponseId,
      interactive_payload: interactivePayload,
      sender_name: senderName,
      sender_phone_raw: senderPhoneRaw,
      sender_country_code: sender.country_code ?? null,
      sender_dial_code: sender.dial_code ?? null,
      ...(mediaError ? { media_error: mediaError } : {}),
    },
  };

  // INSERT direto. Se houver race e o UNIQUE partial index (Fase 30
  // `idx_messages_provider_id_unique` em conversation_id, provider_message_id
  // WHERE provider_message_id IS NOT NULL) detectar duplicata, vem como
  // unique_violation (code 23505). PostgREST nao suporta onConflict em
  // partial index nomeado por colunas (espera constraint name), entao
  // tratamos o erro explicitamente como "skipped duplicate".
  const { error: msgErr } = await admin
    .from("messages_crmecoup")
    .insert(messageRow);

  if (msgErr) {
    if (msgErr.code === "23505" && providerMessageId) {
      // UNIQUE violation no partial index — webhook concorrente venceu o race.
      // Pula processamento downstream (last_message_at, auto-assign).
      console.warn(
        `[gupshup-webhook] ⚠️ skipped duplicate provider_message_id: ${providerMessageId}`,
      );
      return;
    }
    console.error("[gupshup-webhook] message insert failed", msgErr);
    throw msgErr;
  }

  // Atualiza last_message_at na conversa (last_inbound_message_at vem do trigger)
  await admin
    .from("conversations_crmecoup")
    .update({ last_message_at: new Date().toISOString() })
    .eq("id", conversation.id);

  // Auto-assign para conversas novas (sem IA). Mirror fase 31-02b (whatsapp-cloud-webhook).
  // tryAutoAssignNewConversation retorna null cedo se org tem IA ativa ou auto_assign_enabled=false.
  if (convCreated) {
    try {
      const assignedUserId = await tryAutoAssignNewConversation(
        admin,
        channel.org_id,
        conversation.id,
        "whatsapp_gupshup",
        true,
      );
      if (assignedUserId) {
        await sendTransitionMessage(
          admin,
          channel.org_id,
          conversation.id,
          "whatsapp_gupshup",
          assignedUserId,
        );
      }
    } catch (e) {
      // Nao re-throw: auto-assign falha nao deve quebrar fluxo do webhook
      console.warn("[gupshup-webhook] auto-assign failed", e);
    }
  }

  // --- Fase 100-03 (AI-01): ai_question resume (port fiel de uazapi-webhook:1207-1344) ---
  // Antes de qualquer trigger normal de automation, checa se existe execucao pausada
  // aguardando resposta deste contact. Se houver, retoma a execucao em vez de disparar nova.
  try {
    const { data: pending, error: pendingErr } = await admin
      .from("automation_executions_crmecoup")
      .select("id, automation_id, awaiting_answer_node_id, context_snapshot")
      .eq("awaiting_contact_id", contact.id)
      .eq("status", "paused")
      .not("awaiting_answer_node_id", "is", null)
      .order("paused_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (pendingErr) {
      console.warn("[gupshup-webhook] ⚠️ ai_question lookup error (non-fatal):", pendingErr.message);
    }

    if (pending) {
      // Fase 104 (guard de conversa): pula o resume se o snapshot pausado pertence a
      // uma conversa diferente da inbound atual (contact pode ter >1 conversa/canal).
      // ai_question/wait_until_time nao gravam conversation no snapshot — guard so
      // dispara pro no conversation (unico que grava).
      const snapConvId = pending.context_snapshot?.conversation?.id;
      const inboundConvId = conversation?.id;
      if (snapConvId && inboundConvId && snapConvId !== inboundConvId) {
        console.log("[gupshup-webhook] ⏭️ Resume guard: conversa do snapshot diverge da inbound, pulando resume:", {
          executionId: pending.id,
          snapConvId,
          inboundConvId,
        });
      } else {
      console.log("[gupshup-webhook] 🔁 Found paused execution awaiting answer:", {
        executionId: pending.id,
        awaitingNodeId: pending.awaiting_answer_node_id,
      });

      // Buscar config do no pra saber extract_fields
      const { data: nodeRow } = await admin
        .from("automation_nodes_crmecoup")
        .select("config")
        .eq("id", pending.awaiting_answer_node_id)
        .single();

      const extractFields: string[] = Array.isArray(nodeRow?.config?.extract_fields)
        ? nodeRow.config.extract_fields
        : [];

      let extracted: Record<string, any> = { raw_answer: safeBody };

      if (extractFields.length > 0 && safeBody) {
        try {
          // Fase 68-03 AUTOMACOES-26: usar provider/modelo da config ativa da org
          // em vez de hardcodar 'openai'+'gpt-4o-mini'.
          const { data: aiCfg } = await admin
            .from("ai_configurations_crmecoup")
            .select("provider, model_name")
            .eq("org_id", channel.org_id)
            .eq("is_active", true)
            .limit(1)
            .maybeSingle();

          if (!aiCfg) {
            console.warn("[gupshup-webhook] ⚠️ ai_question: nenhuma ai_configuration ativa para org", channel.org_id, "— usando fallback openai/gpt-4o-mini");
          }

          const aiProvider = aiCfg?.provider ?? "openai";
          const aiModel = aiProvider === "openai" ? "gpt-4o-mini" : (aiCfg?.model_name ?? "gpt-4o-mini");

          const prompt = `Da mensagem do usuário, extraia os seguintes campos como JSON: ${extractFields.join(", ")}.\nMensagem: "${safeBody}"\nResponda APENAS com JSON válido.`;
          const { data: ai, error: aiErr } = await admin.functions.invoke("ai-chat-completion", {
            body: {
              org_id: channel.org_id,
              provider: aiProvider,
              model: aiModel,
              messages: [{ role: "user", content: prompt }],
              max_tokens: 200,
              temperature: 0.1,
              response_format: { type: "json_object" },
            },
          });
          if (aiErr) {
            console.warn("[gupshup-webhook] ⚠️ ai-chat-completion error during extraction:", aiErr.message);
          } else {
            try {
              const raw = ai?.response ?? ai?.content ?? ai?.message ?? "{}";
              extracted = { ...extracted, ...JSON.parse(typeof raw === "string" ? raw : JSON.stringify(raw)) };
            } catch (parseErr) {
              console.warn("[gupshup-webhook] ⚠️ Failed to parse extraction JSON:", parseErr);
            }
          }
        } catch (extractErr) {
          console.warn("[gupshup-webhook] ⚠️ Extraction step failed (non-fatal):", extractErr);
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
        .from("automation_executions_crmecoup")
        .update({
          status: "running",
          awaiting_answer_node_id: null,
          awaiting_contact_id: null,
          resume_at: null,
        })
        .eq("id", pending.id)
        .eq("status", "paused")
        .select("id")
        .maybeSingle();

      if (claimErr) {
        console.error("[gupshup-webhook] ❌ Error claiming paused execution:", claimErr);
      } else if (!claimed) {
        console.log("[gupshup-webhook] 🔒 Resume claim lost (another worker picked it):", pending.id);
      } else {
        // Disparar executor com resume_from_node_id
        const { error: invokeErr } = await admin.functions.invoke("automation-executor", {
          body: {
            automation_id: pending.automation_id,
            execution_id: pending.id,
            org_id: channel.org_id,
            trigger_data: {
              resume_from_node_id: pending.awaiting_answer_node_id,
              answer_received: true,
              // Fase 104: correlacao de clique (button_reply/list_reply ja extraidos acima).
              raw_answer: safeBody,
              // Fase 107-02c: postbackText (payload que NÓS enviamos via postback_texts no
              // gupshup-template-send, = btn_id) tem prioridade sobre o id da Gupshup (que
              // nunca é um btn_* nosso). Sem postback: comportamento anterior intacto.
              interactive_id: interactivePayload?.postbackText ?? interactiveResponseId ?? null,
              interactive_title: interactivePayload?.title ?? null,
            },
            context: ctx,
          },
        });

        if (invokeErr) {
          console.error("[gupshup-webhook] ❌ Error invoking automation-executor for resume:", invokeErr);
        } else {
          console.log("[gupshup-webhook] ✅ Automation execution resumed from ai_question:", pending.id);
        }
      }
      }
    }
  } catch (resumeErr) {
    // Nao quebra fluxo normal de mensagem se algo falhar no resume.
    console.error("[gupshup-webhook] ⚠️ ai_question resume block failed (non-fatal):", resumeErr);
  }
  // --- fim ai_question resume (AI-01) ---

  // Notes:
  // - trigger trg_update_last_inbound (fase 31) ja popula last_inbound_message_at
  // - automation new_message trigger DB roda automaticamente em INSERT
  // - auto-assign acima dispara so em convCreated=true (mirror whatsapp-cloud-webhook)
}

/**
 * Delivery Report (DLR): atualiza status de messages_crmecoup outbound.
 * Gupshup envia statuses: enqueued, sent, delivered, read, failed, deleted.
 */
async function handleMessageEvent(
  admin: any,
  channel: { id: string; org_id: string },
  payload: Record<string, any>,
): Promise<void> {
  const dlrType = (payload.type as string) || ""; // sent/delivered/read/failed/enqueued/deleted
  const targetMsgId = (payload.gsId as string) || (payload.id as string);
  const statusMap: Record<string, string> = {
    sent: "sent",
    delivered: "delivered",
    read: "read",
    failed: "failed",
    enqueued: "enqueued",
    deleted: "deleted",
  };
  const newStatus = statusMap[dlrType];
  if (!newStatus || !targetMsgId) {
    console.warn("[gupshup-webhook] message-event sem status/targetId", payload);
    return;
  }

  const update: Record<string, any> = { status: newStatus };
  if (dlrType === "failed") {
    update.metadata_json = {
      gupshup_error: {
        code: payload.code,
        reason: payload.reason,
      },
    };
    update.error_json = {
      provider: "gupshup",
      code: payload.code,
      reason: payload.reason,
    };
  }

  // 52-05 → 53-02: lookup direto via provider_message_id.
  // O fallback via idempotency_key foi removido (era dead-code: Gupshup nao
  // ecoa header `X-Idempotency-Key` no payload DLR). Primeira DLR `enqueued`
  // pode chegar antes do response do POST upstream popular o
  // provider_message_id na row local — DLRs subsequentes (sent/delivered/read)
  // ja encontram a row e atualizam status normalmente.
  //
  // messages_crmecoup nao tem channel_id direto; escopo por org_id + provider_message_id.
  // Cross-channel collision intra-org seria astronomicamente improvavel (Gupshup gsId UUID).
  const { data: msg } = await admin
    .from("messages_crmecoup")
    .select("id")
    .eq("org_id", channel.org_id)
    .eq("provider_message_id", targetMsgId)
    .maybeSingle();

  if (!msg) {
    console.warn(
      `[gupshup-webhook] ⚠️ DLR sem message match: gsId=${targetMsgId} type=${dlrType}. ` +
      `Causa provavel: race entre POST upstream response (popula provider_message_id) ` +
      `e DLR enqueued. DLRs subsequentes (sent/delivered/read) devem encontrar a row ` +
      `e atualizar status normalmente.`
    );
    return;
  }

  const { error } = await admin
    .from("messages_crmecoup")
    .update(update)
    .eq("id", msg.id);

  if (error) {
    console.warn("[gupshup-webhook] DLR update warning", error);
    // Nao throw: DLR de mensagem desconhecida nao deve falhar webhook
  }
}

/**
 * Template event: atualiza status do template em gupshup_templates_crmecoup.
 * Gupshup envia mudancas de status APPROVED/REJECTED/PAUSED/FLAGGED/DISABLED.
 */
async function handleTemplateEvent(
  admin: any,
  channel: { id: string },
  payload: Record<string, any>,
): Promise<void> {
  const templateId = (payload.id as string) || (payload.templateId as string);
  const newStatus = (payload.status as string)?.toUpperCase();
  if (!templateId || !newStatus) {
    console.warn("[gupshup-webhook] template-event sem id/status", payload);
    return;
  }

  const { error } = await admin
    .from("gupshup_templates_crmecoup")
    .update({
      status: newStatus,
      updated_at: new Date().toISOString(),
    })
    .eq("channel_id", channel.id)
    .eq("gupshup_template_id", templateId);

  if (error) {
    console.warn("[gupshup-webhook] template update warning", error);
  }
}

// ============================================================
// OPT-12: Resolve Meta media_id → URL temporaria via Gupshup endpoint
// Quando Meta-style payload inbound tem media (image/video/audio/document),
// o payload nao traz URL direta — apenas media_id. Pra ter URL navegavel,
// chamamos endpoint Gupshup que retorna URL temporaria do Meta CDN.
// ============================================================
async function resolveMetaMediaUrl(
  mediaId: string,
  apiKey: string,
): Promise<string | null> {
  try {
    const url = `https://api.gupshup.io/wa/api/v1/users/media/${mediaId}`;
    const resp = await fetch(url, {
      method: 'GET',
      headers: { apikey: apiKey },
      redirect: 'manual', // capturar Location header
      signal: AbortSignal.timeout(8000),
    });
    // Gupshup pode retornar 302 com Location apontando pro CDN OR 200 com {url}
    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers.get('location');
      if (loc) return loc;
    }
    if (resp.ok) {
      try {
        const j = await resp.json();
        return (j as any)?.url || (j as any)?.media_url || null;
      } catch {
        return null;
      }
    }
    console.warn(`[gupshup-webhook] resolveMetaMediaUrl ${mediaId} non-ok status=${resp.status}`);
    return null;
  } catch (err) {
    console.warn(`[gupshup-webhook] resolveMetaMediaUrl ${mediaId} error: ${(err as Error).message}`);
    return null;
  }
}

// ============================================================
// META-STYLE PAYLOAD HANDLER (Fase 53-hotpatch)
//
// Gupshup repassa webhook Meta Cloud API raw quando WABA usa Cloud API.
// Estrutura: { object, entry: [{ id, changes: [{ field, value: { messages, statuses, ... } }] }], gs_app_id }
// Resolve channel via path token (priority) ou gs_app_id (fallback).
// Itera messages[] e statuses[], converte cada um pra formato Gupshup nativo e chama
// handleInboundMessage / handleMessageEvent existentes (reuso de toda logica DLR, contacts,
// conversations, advisory lock, idempotency).
// ============================================================
async function handleMetaStylePayload(
  admin: any,
  pathToken: string | null,
  body: any,
  origin: string | null,
): Promise<Response> {
  // 1) Resolve channel
  let channel: { id: string; org_id: string; config_json: any } | null = null;

  if (pathToken) {
    const { data, error } = await admin
      .from("channels_crmecoup")
      .select("id, org_id, config_json")
      .eq("type", "whatsapp_gupshup")
      .eq("is_active", true)
      .filter("config_json->>webhook_secret", "eq", pathToken)
      .maybeSingle();
    if (error) {
      console.error("[gupshup-webhook] meta channel lookup error", error);
      return jsonResponse({ error: "INTERNAL" }, 500, origin);
    }
    if (!data) {
      console.warn(`[gupshup-webhook] meta INVALID_WEBHOOK_TOKEN: ${pathToken.substring(0, 8)}…`);
      return jsonResponse({ error: "INVALID_WEBHOOK_TOKEN" }, 401, origin);
    }
    channel = data;
  } else if (body.gs_app_id) {
    // Fallback: resolver via gs_app_id (Gupshup app ID UUID)
    const { data } = await admin
      .from("channels_crmecoup")
      .select("id, org_id, config_json")
      .eq("type", "whatsapp_gupshup")
      .eq("is_active", true)
      .filter("config_json->>app_id", "eq", body.gs_app_id)
      .maybeSingle();
    if ((data?.config_json as { webhook_secret?: string } | null)?.webhook_secret) {
      console.warn(`[gupshup-webhook] meta TOKEN_REQUIRED for channel ${data.id}`);
      return jsonResponse({ error: "TOKEN_REQUIRED" }, 401, origin);
    }
    channel = data;
  }

  if (!channel) {
    console.log(`[gupshup-webhook] meta channel not found (gs_app_id=${body.gs_app_id})`);
    return jsonResponse({ ok: true, skipped: true, reason: "channel_not_found" }, 200, origin);
  }

  console.log(`[gupshup-webhook] ✅ meta-style channel=${channel.id}, processing entries`);

  // OPT-12: decrypt api_key uma vez (reusada em resolveMetaMediaUrl pra cada media inbound)
  let cfgApiKey: string | null = null;
  try {
    const encrypted = channel.config_json?.api_key_encrypted;
    if (encrypted) {
      const { decryptApiKey } = await import("../_shared/crypto.ts");
      cfgApiKey = await decryptApiKey(encrypted);
    }
  } catch (err) {
    console.warn(`[gupshup-webhook] api_key decrypt failed (media URLs skip): ${(err as Error).message}`);
  }

  // 2) Iterate entries
  let inboundCount = 0;
  let statusCount = 0;
  let templateCount = 0;

  for (const entry of body.entry || []) {
    for (const change of entry.changes || []) {
      const value = change.value || {};
      const field = change.field;

      // Inbound messages
      if (Array.isArray(value.messages)) {
        const contacts = (value.contacts || []) as Array<{ wa_id?: string; profile?: { name?: string } }>;
        const contactByWaId = new Map(contacts.map((c) => [c.wa_id, c]));

        for (const msg of value.messages) {
          // Converter Meta msg → formato Gupshup nativo (esperado por handleInboundMessage)
          const senderInfo = contactByWaId.get(msg.from);
          const inner: Record<string, any> = {};
          let nativeType = msg.type || "text";

          if (msg.type === "text") {
            inner.text = msg.text?.body;
          } else if (msg.type === "image" && msg.image) {
            // Fase 88 pós-live: o payload Meta-style do Gupshup costuma trazer a URL
            // DIRETA do filemanager em msg.<type>.url (allowlisted, sem auth). Usar ela
            // primeiro; resolveMetaMediaUrl(media_id) fica como fallback — no caso real
            // (vídeo do Diego, 2026-07-03) o resolve retornou null e a mídia se perdia.
            // handleInboundMessage baixa via inner.url → downloadAndStore (allowlist Meta CDN inclusa OPT-11)
            inner.caption = msg.image.caption || "";
            inner.media_id = msg.image.id;
            inner.mime_type = msg.image.mime_type;
            inner.url = msg.image.url ||
              (msg.image.id && cfgApiKey ? await resolveMetaMediaUrl(msg.image.id, cfgApiKey) : null);
          } else if (msg.type === "video" && msg.video) {
            inner.caption = msg.video.caption || "";
            inner.media_id = msg.video.id;
            inner.mime_type = msg.video.mime_type;
            inner.url = msg.video.url ||
              (msg.video.id && cfgApiKey ? await resolveMetaMediaUrl(msg.video.id, cfgApiKey) : null);
          } else if (msg.type === "audio" && msg.audio) {
            inner.media_id = msg.audio.id;
            inner.mime_type = msg.audio.mime_type;
            inner.is_voice = msg.audio.voice === true;
            inner.url = msg.audio.url ||
              (msg.audio.id && cfgApiKey ? await resolveMetaMediaUrl(msg.audio.id, cfgApiKey) : null);
          } else if (msg.type === "document" && msg.document) {
            inner.caption = msg.document.caption || "";
            inner.filename = msg.document.filename;
            inner.media_id = msg.document.id;
            inner.mime_type = msg.document.mime_type;
            inner.url = msg.document.url ||
              (msg.document.id && cfgApiKey ? await resolveMetaMediaUrl(msg.document.id, cfgApiKey) : null);
          } else if (msg.type === "sticker" && (msg as any).sticker) {
            // OPT-13: sticker inbound support (Meta-style)
            inner.media_id = (msg as any).sticker.id;
            inner.mime_type = (msg as any).sticker.mime_type;
            nativeType = "sticker";
            inner.url = (msg as any).sticker.url ||
              ((msg as any).sticker.id && cfgApiKey ? await resolveMetaMediaUrl((msg as any).sticker.id, cfgApiKey) : null);
          } else if (msg.type === "button" && msg.button) {
            inner.text = msg.button.text || msg.button.payload;
            nativeType = "button_reply";
          } else if (msg.type === "interactive" && msg.interactive) {
            const reply = msg.interactive.button_reply || msg.interactive.list_reply;
            inner.text = reply?.title;
            inner.id = reply?.id;
            nativeType = msg.interactive.button_reply ? "button_reply" : "list_reply";
          } else if (msg.type === "location" && msg.location) {
            inner.latitude = msg.location.latitude;
            inner.longitude = msg.location.longitude;
            inner.name = msg.location.name;
            inner.address = msg.location.address;
          }

          const nativePayload = {
            id: msg.id,
            source: msg.from,
            type: nativeType,
            sender: {
              phone: msg.from,
              name: senderInfo?.profile?.name || null,
              country_code: null,
              dial_code: null,
            },
            payload: inner,
          };

          // Idempotency + advisory lock dentro do handler (mesmo path do flow nativo)
          const gupshupMessageId = msg.id || `meta-msg-${Date.now()}-${inboundCount}`;
          const { data: existing } = await admin
            .from("gupshup_webhook_events_crmecoup")
            .select("id, processed")
            .eq("channel_id", channel.id)
            .eq("gupshup_message_id", gupshupMessageId)
            .eq("event_type", "message")
            .maybeSingle();

          if (existing?.processed) {
            console.log(`[gupshup-webhook] meta dup msg ${gupshupMessageId}`);
            continue;
          }

          let eventRowId: string | null = existing?.id as string | null;
          if (!eventRowId) {
            const { data: ins } = await admin
              .from("gupshup_webhook_events_crmecoup")
              .insert({
                channel_id: channel.id,
                org_id: channel.org_id,
                event_type: "message",
                gupshup_message_id: gupshupMessageId,
                payload_json: { app: body.gs_app_id, type: "message", payload: nativePayload, _meta_raw: msg },
                processed: false,
              })
              .select("id")
              .maybeSingle();
            eventRowId = ins?.id as string | null;
          }

          try {
            await handleInboundMessage(admin, channel, nativePayload);
            inboundCount++;
            if (eventRowId) {
              await admin
                .from("gupshup_webhook_events_crmecoup")
                .update({ processed: true, processing_status: "success", processed_at: new Date().toISOString() })
                .eq("id", eventRowId);
            }
          } catch (err) {
            console.error("[gupshup-webhook] meta inbound processing error", err);
            if (eventRowId) {
              await admin
                .from("gupshup_webhook_events_crmecoup")
                .update({ processed: false, processing_status: "failed", error_message: sanitizeError(err) })
                .eq("id", eventRowId);
            }
          }
        }
      }

      // Status updates (DLR)
      if (Array.isArray(value.statuses)) {
        for (const st of value.statuses) {
          const nativePayload = {
            id: st.id,
            gsId: st.id,
            type: st.status,
            destination: st.recipient_id,
            payload: {
              code: st.errors?.[0]?.code,
              reason: st.errors?.[0]?.message || st.errors?.[0]?.title,
            },
          };

          const gupshupMessageId = `${st.id}:${st.status}`;
          const { data: existing } = await admin
            .from("gupshup_webhook_events_crmecoup")
            .select("id, processed")
            .eq("channel_id", channel.id)
            .eq("gupshup_message_id", gupshupMessageId)
            .eq("event_type", "message-event")
            .maybeSingle();

          if (existing?.processed) continue;

          let eventRowId: string | null = existing?.id as string | null;
          if (!eventRowId) {
            const { data: ins } = await admin
              .from("gupshup_webhook_events_crmecoup")
              .insert({
                channel_id: channel.id,
                org_id: channel.org_id,
                event_type: "message-event",
                gupshup_message_id: gupshupMessageId,
                payload_json: { app: body.gs_app_id, type: "message-event", payload: nativePayload, _meta_raw: st },
                processed: false,
              })
              .select("id")
              .maybeSingle();
            eventRowId = ins?.id as string | null;
          }

          try {
            await handleMessageEvent(admin, channel, nativePayload);
            statusCount++;
            if (eventRowId) {
              await admin
                .from("gupshup_webhook_events_crmecoup")
                .update({ processed: true, processing_status: "success", processed_at: new Date().toISOString() })
                .eq("id", eventRowId);
            }
          } catch (err) {
            console.error("[gupshup-webhook] meta status processing error", err);
            if (eventRowId) {
              await admin
                .from("gupshup_webhook_events_crmecoup")
                .update({ processed: false, processing_status: "failed", error_message: sanitizeError(err) })
                .eq("id", eventRowId);
            }
          }
        }
      }

      // Template status updates
      if (field === "message_template_status_update" && value.message_template_name) {
        templateCount++;
        console.log(`[gupshup-webhook] meta template event: ${value.message_template_name} → ${value.event}`);
      }
    }
  }

  console.log(
    `[gupshup-webhook] ✅ meta-style processed: ${inboundCount} inbound, ${statusCount} status, ${templateCount} template`,
  );
  return jsonResponse(
    { ok: true, meta_style: true, inbound: inboundCount, status: statusCount, template: templateCount },
    200,
    origin,
  );
}

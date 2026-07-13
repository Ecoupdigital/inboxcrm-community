/**
 * gupshup-channel-save — Cria/atualiza canal WhatsApp Gupshup (BSP) com API key encriptada.
 *
 * Server-side AES-256-GCM encryption (via _shared/crypto.ts), mirror estrutural de
 * `save-ai-config`. Frontend NUNCA persiste API key plaintext.
 *
 * Auth: user JWT + role gate (owner/admin), aceita service_role internal.
 * Fase 51-06 — GS-51-06.
 */

import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { verifyJWTOrCron } from '../_shared/auth.ts';
import { encryptApiKey } from '../_shared/crypto.ts';

interface SaveBody {
  channel_id?: string;
  org_id: string;
  app_name: string;
  app_id: string;
  api_key: string;
  phone_number: string;
  partner_token?: string;
  name?: string;
  /**
   * Quando true em UPDATE, rotaciona o `webhook_secret` (gera novo UUID).
   * Default: false (preserva secret existente). Em INSERT e sempre gerado.
   */
  rotate_secret?: boolean;
}

/**
 * Constroi URL completa do callback Gupshup com o token embarcado no path.
 * Formato: `${SUPABASE_URL}/functions/v1/gupshup-webhook/<webhook_secret>`.
 * Retorna null se SUPABASE_URL env var ausente/vazia (caller decide fallback).
 */
function buildWebhookUrl(secret: string): string | null {
  const base = Deno.env.get('SUPABASE_URL');
  if (!base || base.trim().length === 0) {
    console.error('⚠️ [gupshup-channel-save] SUPABASE_URL env var vazio — webhook_url omitido');
    return null;
  }
  return `${base.replace(/\/$/, '')}/functions/v1/gupshup-webhook/${secret}`;
}

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

function isUuid(s: string): boolean {
  return UUID_RE.test(s);
}

function normalizeE164(s: string): string {
  return s.replace(/\D/g, '');
}

function isE164Digits(s: string): boolean {
  return /^\d{10,15}$/.test(s);
}

serve(async (req) => {
  const origin = req.headers.get('origin');
  const corsH = getCorsHeaders(origin);
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsH });
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405, origin);

  try {
    const auth = await verifyJWTOrCron(req);
    if (auth.error || !auth.supabaseAdmin) {
      return errorResponse(auth.error || 'Auth init failed', 401, origin);
    }
    const admin = auth.supabaseAdmin;
    // deno check: auth.supabaseAdmin e tipado como possivelmente null;
    // apos o guard de auth.error acima esta sempre setado. Guard defensivo.
    if (!admin) return new Response(JSON.stringify({ error: "auth: missing admin client" }), { status: 500, headers: { "Content-Type": "application/json" } });
    const userId = auth.user?.id ?? null;

    let body: SaveBody;
    try {
      body = await req.json();
    } catch {
      return errorResponse('Invalid JSON', 400, origin);
    }

    if (!body.org_id || !body.app_name || !body.app_id || !body.api_key || !body.phone_number) {
      return errorResponse(
        'Missing required fields: org_id, app_name, app_id, api_key, phone_number',
        400,
        origin,
      );
    }

    const appName = body.app_name.trim();
    const appId = body.app_id.trim();
    const apiKey = body.api_key.trim();
    const phoneNumber = normalizeE164(body.phone_number);
    const partnerToken = body.partner_token?.trim() || undefined;
    const channelName = body.name?.trim() || `Gupshup ${appName}`;

    if (!appName) return errorResponse('app_name cannot be empty', 400, origin);
    if (!isUuid(appId)) return errorResponse('app_id must be a valid UUID', 400, origin);
    if (apiKey.length < 20) return errorResponse('api_key too short (min 20 chars)', 400, origin);
    if (!isE164Digits(phoneNumber)) {
      return errorResponse('phone_number must be E.164 digits only (10-15 digits)', 400, origin);
    }
    if (partnerToken && partnerToken.length < 10) {
      return errorResponse('partner_token too short', 400, origin);
    }

    // Role gate — owner/admin somente (apenas quando JWT de usuario).
    if (userId) {
      const { data: membership, error: memberError } = await admin
        .from('memberships_crmecoup')
        .select('role')
        .eq('org_id', body.org_id)
        .eq('user_id', userId)
        .maybeSingle();

      if (memberError) {
        return errorResponse(`Membership check failed: ${memberError.message}`, 500, origin);
      }

      const role = membership?.role ?? null;
      let allowed = role === 'owner' || role === 'admin';

      if (!allowed) {
        // Super-admin bypass (mesmo pattern do checkOrgAccess).
        const { data: superAdmin } = await admin
          .from('super_admins_crmecoup')
          .select('id')
          .eq('user_id', userId)
          .eq('is_active', true)
          .maybeSingle();
        if (superAdmin) allowed = true;
      }

      if (!allowed) {
        return errorResponse('Forbidden: owner/admin role required', 403, origin);
      }
    }

    // Encripta credenciais sensiveis.
    const apiKeyEncrypted = await encryptApiKey(apiKey);
    const partnerTokenEncrypted = partnerToken ? await encryptApiKey(partnerToken) : null;

    // `channels_crmecoup` nao tem coluna `name` — armazenamos como `channel_name`
    // dentro de config_json (mesmo pattern de outros canais sem nome dedicado).
    const configJson: Record<string, unknown> = {
      app_name: appName,
      app_id: appId,
      phone_number: phoneNumber,
      api_key_encrypted: apiKeyEncrypted,
      is_key_encrypted: true,
      channel_name: channelName,
    };
    if (partnerTokenEncrypted) {
      configJson.partner_token_encrypted = partnerTokenEncrypted;
    }

    if (body.channel_id) {
      // UPDATE — defesa em profundidade: filtra por type='whatsapp_gupshup' pra evitar
      // corrupcao cross-type caso `channel_id` aponte pra canal de outro provider.
      // 1) SELECT atual pra preservar/rotacionar webhook_secret existente.
      const { data: existing, error: selErr } = await admin
        .from('channels_crmecoup')
        .select('config_json')
        .eq('id', body.channel_id)
        .eq('org_id', body.org_id)
        .eq('type', 'whatsapp_gupshup')
        .maybeSingle();

      if (selErr) {
        console.error('❌ [gupshup-channel-save] select-before-update error', selErr);
        return errorResponse(selErr.message, 500, origin);
      }
      if (!existing) {
        console.warn(
          `⚠️ [gupshup-channel-save] UPDATE rejeitado: channel_id=${body.channel_id} nao existe ou nao e whatsapp_gupshup`,
        );
        return errorResponse('CHANNEL_NOT_FOUND_OR_WRONG_TYPE', 404, origin);
      }

      const existingConfig = (existing.config_json as Record<string, unknown> | null) ?? {};
      const existingSecret =
        typeof existingConfig.webhook_secret === 'string'
          ? (existingConfig.webhook_secret as string)
          : undefined;

      // Rotaciona se requested OR se canal legado sem secret ainda.
      const shouldRotate = body.rotate_secret === true || !existingSecret;
      const finalSecret = shouldRotate ? crypto.randomUUID() : (existingSecret as string);

      // Merge: existing config preservado, sobrescreve com novos campos, garante secret.
      const mergedConfig: Record<string, unknown> = {
        ...existingConfig,
        ...configJson,
        webhook_secret: finalSecret,
      };

      const { data, error } = await admin
        .from('channels_crmecoup')
        .update({
          config_json: mergedConfig,
          provider: 'Gupshup',
          updated_at: new Date().toISOString(),
        })
        .eq('id', body.channel_id)
        .eq('org_id', body.org_id)
        .eq('type', 'whatsapp_gupshup')
        .select()
        .single();

      if (error) {
        console.error('❌ [gupshup-channel-save] update error', error);
        return errorResponse(error.message, 500, origin);
      }
      const webhookUrl = buildWebhookUrl(finalSecret);
      console.log(
        `✅ [gupshup-channel-save] UPDATE ok channel=${body.channel_id} rotated=${shouldRotate}`,
      );
      return jsonResponse(
        { ok: true, channel: data, mode: 'update', webhook_url: webhookUrl, rotated: shouldRotate },
        200,
        origin,
      );
    }

    // INSERT — sempre gera webhook_secret novo.
    const webhookSecret = crypto.randomUUID();
    configJson.webhook_secret = webhookSecret;

    const { data, error } = await admin
      .from('channels_crmecoup')
      .insert({
        org_id: body.org_id,
        type: 'whatsapp_gupshup',
        provider: 'Gupshup',
        is_active: true,
        config_json: configJson,
      })
      .select()
      .single();

    if (error) {
      console.error('❌ [gupshup-channel-save] insert error', error);
      return errorResponse(error.message, 500, origin);
    }
    const webhookUrl = buildWebhookUrl(webhookSecret);
    console.log(`✅ [gupshup-channel-save] INSERT ok channel=${data?.id}`);
    return jsonResponse(
      { ok: true, channel: data, mode: 'create', webhook_url: webhookUrl },
      200,
      origin,
    );
  } catch (err) {
    console.error('[gupshup-channel-save] fatal', err);
    return errorResponse(sanitizeError(err), 500, req.headers.get('origin'));
  }
});

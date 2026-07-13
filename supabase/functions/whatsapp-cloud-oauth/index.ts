import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { verifyJWT, checkOrgAccess } from '../_shared/auth.ts';
import { encryptApiKey } from '../_shared/crypto.ts';
import {
  GRAPH_VERSION,
  generatePin,
  subscribeWebhook,
  registerPhone,
  listWabaPhoneNumbers,
  fetchPhoneCoexistenceInfo,
  type WabaPhoneNumber,
} from '../_shared/wacl.ts';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface OAuthBody {
  code: string;
  phone_number_id?: string;
  waba_id: string;
  business_id?: string;
  org_id?: string;       // explicit org (super-admin or multi-org users)
  sync_smb_data?: boolean; // default false (espelha IGNORE_SYNC=true do HTML de referência)
}

// ---------------------------------------------------------------------------
// Helpers (specific to OAuth flow — shared helpers in _shared/wacl.ts)
// ---------------------------------------------------------------------------

/**
 * Troca o authorization code do Embedded Signup por um Business Integration
 * System User token (default never-expire, doc Meta 2026). Canônico:
 * GET oauth/access_token com client_id+client_secret+code, sem parâmetro de
 * redirecionamento (o code do popup do JS SDK não tem callback; TTL do code
 * é de apenas 30 segundos, trocar imediatamente).
 * App dedicado WhatsApp (META_WA_*): NÃO reutilizar META_APP_ID/META_APP_SECRET,
 * que pertencem ao app do Instagram OAuth (decisão D1 da fase 95).
 */
async function exchangeCodeForToken(code: string): Promise<string> {
  const appId = Deno.env.get('META_WA_APP_ID');
  const appSecret = Deno.env.get('META_WA_APP_SECRET');
  if (!appId || !appSecret) {
    throw new Error('META_WA_APP_ID and META_WA_APP_SECRET must be configured as Supabase secrets');
  }

  const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/oauth/access_token`);
  url.searchParams.set('client_id', appId);
  url.searchParams.set('client_secret', appSecret);
  url.searchParams.set('code', code);

  const resp = await fetch(url.toString(), { method: 'GET' });
  if (!resp.ok) {
    const t = await resp.text();
    throw new Error(`Token exchange failed (${resp.status}): ${t}`);
  }
  const data = await resp.json();
  if (!data.access_token) {
    throw new Error('No access_token in Graph API response');
  }
  return data.access_token;
}

/**
 * Dispara a sincronização one-time de contatos e histórico (coexistência).
 * Ordem exigida pela doc: smb_app_state_sync (contatos) ANTES de history.
 * Só pode rodar 1x por onboarding, dentro da janela de 24h; repetir exige
 * offboard do cliente. Resultado chega assíncrono via webhook (fields
 * smb_app_state_sync e history), não na resposta HTTP.
 */
async function requestSmbAppDataSync(phoneNumberId: string, accessToken: string): Promise<void> {
  for (const syncType of ['smb_app_state_sync', 'history'] as const) {
    const resp = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${phoneNumberId}/smb_app_data`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ messaging_product: 'whatsapp', sync_type: syncType }),
      },
    );
    if (!resp.ok) {
      const t = await resp.text();
      throw new Error(`smb_app_data ${syncType} failed (${resp.status}): ${t}`);
    }
    console.log(`[wacl-oauth] smb_app_data ${syncType} solicitado`);
  }
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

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
    // --- Auth ---
    const auth = await verifyJWT(req);
    if (auth.error || !auth.supabaseAdmin) return errorResponse(auth.error, 401, origin);
    const admin = auth.supabaseAdmin;
    // deno check: auth.supabaseAdmin e tipado como possivelmente null;
    // apos o guard de auth.error acima esta sempre setado. Guard defensivo.
    if (!admin) return new Response(JSON.stringify({ error: "auth: missing admin client" }), { status: 500, headers: { "Content-Type": "application/json" } });

    // --- Parse body ---
    const body = await req.json() as OAuthBody;
    if (!body.code || !body.waba_id) {
      return errorResponse('code and waba_id are required', 400, origin);
    }

    // --- Resolve org ---
    let orgId = body.org_id;
    if (!orgId) {
      const { data: mb } = await admin
        .from('memberships_crmecoup')
        .select('org_id, role')
        .eq('user_id', auth.user.id)
        .in('role', ['owner', 'admin'])
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();
      if (!mb) {
        return errorResponse('No organization found for user (owner or admin role required)', 403, origin);
      }
      orgId = mb.org_id;
    } else {
      const orgCheck = await checkOrgAccess(admin, auth.user.id, orgId);
      if (orgCheck.error) return errorResponse(orgCheck.error, 403, origin);
      if (!['owner', 'admin'].includes(orgCheck.membership!.role)) {
        return errorResponse('Only owners and admins can connect WhatsApp Cloud channels', 403, origin);
      }
    }

    // --- Step 1: Exchange code for access_token ---
    console.log('[wacl-oauth] exchanging code for access_token...');
    const finalAccessToken = await exchangeCodeForToken(body.code);
    console.log('[wacl-oauth] access_token obtained');

    // --- Step 1b: Resolver phone_number_id via /{waba_id}/phone_numbers ---
    // Coexistência: o postMessage do FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING
    // traz só waba_id; o número é resolvido aqui (decisão D4 da fase 95).
    const phones = await listWabaPhoneNumbers(body.waba_id, finalAccessToken);
    let resolvedPhone: WabaPhoneNumber | undefined;
    if (body.phone_number_id) {
      resolvedPhone = phones.find((p) => p.id === body.phone_number_id);
      if (!resolvedPhone) {
        return errorResponse(
          `phone_number_id ${body.phone_number_id} nao pertence ao WABA ${body.waba_id}`,
          400,
          origin,
        );
      }
    } else {
      if (phones.length === 0) {
        return errorResponse(
          'Nenhum numero de telefone encontrado no WABA. Complete o cadastro do numero no fluxo da Meta e tente novamente.',
          400,
          origin,
        );
      }
      if (phones.length > 1) {
        console.warn(`[wacl-oauth] WABA ${body.waba_id} tem ${phones.length} numeros; usando o primeiro`);
      }
      resolvedPhone = phones[0];
    }
    // Fallback defensivo (finding F-01 do revisor): a LISTA às vezes omite
    // is_on_biz_app; sem essa confirmação um número em coexistência corre o
    // risco de cair no fluxo normal (registerPhone), então checa o node único
    // antes de decidir. Non-fatal: pior caso é chamada redundante e segura.
    if (resolvedPhone.is_on_biz_app === undefined) {
      const coexInfo = await fetchPhoneCoexistenceInfo(resolvedPhone.id, finalAccessToken);
      resolvedPhone = { ...resolvedPhone, ...coexInfo };
    }
    const phoneNumberId = resolvedPhone.id;
    const isCoexistence = resolvedPhone.is_on_biz_app === true || resolvedPhone.platform_type === 'SMB_APP';
    console.log(`[wacl-oauth] phone resolvido: ${phoneNumberId} coexistence=${isCoexistence} platform_type=${resolvedPhone.platform_type}`);

    // --- Step 2: token já é Business Integration System User token ---
    // O Embedded Signup atual entrega business token (default never-expire).
    // Upgrade manual de System User (TODO 31-09) não é mais necessário.

    // --- Step 3: verify_token (UUID) e PIN ---
    // Coexistência: número já registrado no WhatsApp Business App; PIN não se aplica.
    const verifyToken = crypto.randomUUID();
    const pin = isCoexistence ? null : generatePin();

    // App WA dedicado, ja validado em exchangeCodeForToken (D1); reaproveita
    // aqui pra nao ler o env 2x.
    const waAppId = Deno.env.get('META_WA_APP_ID')!;
    const waAppSecret = Deno.env.get('META_WA_APP_SECRET')!;

    // --- Step 4: Subscribe webhook (non-fatal) ---
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const callbackUrl = `${supabaseUrl}/functions/v1/whatsapp-cloud-webhook`;
    let subscribeError: string | null = null;
    let manualSetupRequired = true;
    try {
      const appCreds = { id: waAppId, secret: waAppSecret };
      const result = await subscribeWebhook(body.waba_id, finalAccessToken, verifyToken, callbackUrl, appCreds);
      manualSetupRequired = result.manual_setup_required;
      console.log('[wacl-oauth] webhook subscribed, manual_setup_required=', manualSetupRequired);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error('[wacl-oauth] subscribe webhook failed (non-fatal):', msg);
      subscribeError = msg;
    }

    // --- Step 5: Register phone com PIN (só fluxo não-coexistência; non-fatal) ---
    let registerError: string | null = null;
    let registerSkippedCoexistence = false;
    if (isCoexistence) {
      registerSkippedCoexistence = true;
      console.log('[wacl-oauth] coexistencia detectada (is_on_biz_app/platform_type): skip registerPhone');
    } else {
      try {
        await registerPhone(phoneNumberId, finalAccessToken, pin!);
        console.log('[wacl-oauth] phone registered OK');
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error('[wacl-oauth] phone register failed (non-fatal):', msg);
        registerError = msg;
      }
    }

    // --- Step 5b: sync opcional de contatos/histórico (default OFF, D8) ---
    let smbSyncRequestedAt: string | null = null;
    let smbSyncError: string | null = null;
    if (body.sync_smb_data === true && isCoexistence) {
      try {
        await requestSmbAppDataSync(phoneNumberId, finalAccessToken);
        smbSyncRequestedAt = new Date().toISOString();
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error('[wacl-oauth] smb_app_data sync failed (non-fatal):', msg);
        smbSyncError = msg;
      }
    }

    // --- Step 6: metadata do numero (ja veio na resolucao, sem GET extra) ---
    const phoneInfo = {
      display_phone_number: resolvedPhone.display_phone_number || '',
      verified_name: resolvedPhone.verified_name || '',
      quality_rating: resolvedPhone.quality_rating || 'UNKNOWN',
    };
    console.log('[wacl-oauth] phone info:', phoneInfo.display_phone_number, phoneInfo.verified_name);

    // --- Step 7: Encrypt token, PIN and app_secret ---
    const tokenEncrypted = await encryptApiKey(finalAccessToken);
    const pinEncrypted = pin ? await encryptApiKey(pin) : null;
    const appSecretEncrypted = await encryptApiKey(waAppSecret);

    // --- Step 8: Upsert channel ---
    // Check for existing channel with same phone_number_id (reconnect flow)
    const { data: existingChannel } = await admin
      .from('channels_crmecoup')
      .select('id, config_json')
      .eq('org_id', orgId)
      .eq('type', 'whatsapp_cloud')
      .filter('config_json->>phone_number_id', 'eq', phoneNumberId)
      .maybeSingle();

    const configJson = {
      phone_number_id: phoneNumberId,
      waba_id: body.waba_id,
      business_id: body.business_id || null,
      display_phone_number: phoneInfo.display_phone_number,
      verified_name: phoneInfo.verified_name,
      quality_rating: phoneInfo.quality_rating,
      access_token_encrypted: tokenEncrypted,
      is_token_encrypted: true,
      webhook_verify_token: verifyToken,
      phone_pin_encrypted: pinEncrypted,
      app_id: waAppId,
      app_secret_encrypted: appSecretEncrypted,
      // Business Integration System User token: default never-expire (doc Meta).
      // whatsapp-cloud-refresh-tokens pula canais com token_type business (D7).
      token_type: 'business',
      connect_method: 'embedded_signup',
      api_version: GRAPH_VERSION,
      messaging_limit_tier: 'TIER_1K',
      subscribed_at: new Date().toISOString(),
      subscribe_error: subscribeError,
      register_error: registerError,
      coexistence: isCoexistence,
      register_skipped_coexistence: registerSkippedCoexistence,
      smb_sync_requested_at: smbSyncRequestedAt,
      smb_sync_error: smbSyncError,
      last_sync_at: new Date().toISOString(),
      connected_at: new Date().toISOString(),
    };

    let channelId: string;
    if (existingChannel) {
      const { data: updated, error: updErr } = await admin
        .from('channels_crmecoup')
        .update({
          is_active: true,
          provider: 'Meta Cloud API',
          config_json: { ...existingChannel.config_json, ...configJson },
        })
        .eq('id', existingChannel.id)
        .select('id')
        .single();
      if (updErr) throw updErr;
      channelId = updated.id;
      console.log('[wacl-oauth] channel updated (reconnect):', channelId);
    } else {
      const { data: created, error: createErr } = await admin
        .from('channels_crmecoup')
        .insert({
          org_id: orgId,
          type: 'whatsapp_cloud',
          provider: 'Meta Cloud API',
          is_active: true,
          config_json: configJson,
        })
        .select('id')
        .single();
      if (createErr) throw createErr;
      channelId = created.id;
      console.log('[wacl-oauth] channel created:', channelId);
    }

    // --- Step 9: Audit log (best-effort, non-fatal) ---
    try {
      await admin.from('admin_audit_log_crmecoup').insert({
        actor_user_id: auth.user.id,
        target_org_id: orgId,
        action: 'whatsapp_cloud_connected',
        after_jsonb: {
          channel_id: channelId,
          phone_number_id: phoneNumberId,
          waba_id: body.waba_id,
          display_phone_number: phoneInfo.display_phone_number,
          subscribe_ok: !subscribeError,
          register_ok: !registerError,
        },
      });
    } catch (e: unknown) {
      console.warn('[wacl-oauth] audit log insert failed (non-fatal):', e instanceof Error ? e.message : String(e));
    }

    // --- Step 10: Trigger templates sync async (best-effort) ---
    // whatsapp-cloud-templates-sync will be implemented in 31-07.
    // TODO(31-07): remove this guard once the function is deployed.
    admin.functions.invoke('whatsapp-cloud-templates-sync', {
      body: { channel_id: channelId },
    }).catch((e: unknown) =>
      console.warn('[wacl-oauth] templates sync invoke failed (non-fatal, function may not exist yet):', e instanceof Error ? e.message : String(e))
    );

    return jsonResponse({
      success: true,
      channel_id: channelId,
      phone_number_id: phoneNumberId,
      display_phone_number: phoneInfo.display_phone_number,
      verified_name: phoneInfo.verified_name,
      quality_rating: phoneInfo.quality_rating,
      subscribe_error: subscribeError,
      register_error: registerError,
      register_skipped_coexistence: registerSkippedCoexistence,
      status: 'connected',
    }, 200, origin);

  } catch (err: unknown) {
    console.error('[wacl-oauth] fatal error:', err instanceof Error ? err.message : String(err));
    return errorResponse(sanitizeError(err), 500, origin);
  }
});

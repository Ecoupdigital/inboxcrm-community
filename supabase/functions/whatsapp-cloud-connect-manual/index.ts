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
  fetchPhoneInfo,
} from '../_shared/wacl.ts';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ManualConnectBody {
  access_token: string;        // System User Token (preferencial) ou User Token long-lived
  phone_number_id: string;
  waba_id: string;
  business_id?: string;        // recomendado pra display/audit
  app_id?: string;             // opcional, salva no config_json
  app_secret?: string;         // opcional. Se fornecido junto com app_id, registra webhook automaticamente no app do user
  org_id?: string;             // explicit org (super-admin ou multi-org)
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
    const body = await req.json() as ManualConnectBody;
    if (!body.access_token || !body.phone_number_id || !body.waba_id) {
      return errorResponse('access_token, phone_number_id, and waba_id are required', 400, origin);
    }

    // Basic shape validation
    if (body.access_token.length < 20) {
      return errorResponse('access_token looks invalid (too short)', 400, origin);
    }
    if (!/^[0-9]+$/.test(body.phone_number_id)) {
      return errorResponse('phone_number_id must be numeric', 400, origin);
    }
    if (!/^[0-9]+$/.test(body.waba_id)) {
      return errorResponse('waba_id must be numeric', 400, origin);
    }
    if (body.business_id && !/^[0-9]+$/.test(body.business_id)) {
      return errorResponse('business_id must be numeric', 400, origin);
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

    // --- Step 1: Validate token by calling Graph API (strict: throws on 401/403/404) ---
    console.log('[wacl-manual] validating token via Graph API...');
    let phoneInfo;
    try {
      phoneInfo = await fetchPhoneInfo(body.phone_number_id, body.access_token, { strict: true });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error('[wacl-manual] token validation failed:', msg);
      return errorResponse(`Token invalido ou phone_number_id incorreto: ${msg}`, 400, origin);
    }
    console.log('[wacl-manual] token OK:', phoneInfo.display_phone_number, phoneInfo.verified_name);

    // --- Step 2: Generate verify_token + PIN ---
    const verifyToken = crypto.randomUUID();
    const pin = generatePin();

    // --- Step 3: Subscribe webhook (non-fatal) ---
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const callbackUrl = `${supabaseUrl}/functions/v1/whatsapp-cloud-webhook`;
    let subscribeError: string | null = null;
    let manualSetupRequired = true;
    try {
      const appCreds = body.app_id && body.app_secret
        ? { id: body.app_id, secret: body.app_secret }
        : undefined;
      const result = await subscribeWebhook(body.waba_id, body.access_token, verifyToken, callbackUrl, appCreds);
      manualSetupRequired = result.manual_setup_required;
      console.log('[wacl-manual] webhook subscribed, manual_setup_required=', manualSetupRequired);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error('[wacl-manual] subscribe webhook failed (non-fatal):', msg);
      subscribeError = msg;
    }

    // --- Step 4: Register phone with PIN (non-fatal) ---
    let registerError: string | null = null;
    try {
      await registerPhone(body.phone_number_id, body.access_token, pin);
      console.log('[wacl-manual] phone registered OK');
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error('[wacl-manual] phone register failed (non-fatal):', msg);
      registerError = msg;
    }

    // --- Step 5: Encrypt token + PIN + (optional) app_secret ---
    const tokenEncrypted = await encryptApiKey(body.access_token);
    const pinEncrypted = await encryptApiKey(pin);
    const appSecretEncrypted = body.app_secret ? await encryptApiKey(body.app_secret) : null;

    // --- Step 6: Upsert channel ---
    const { data: existingChannel } = await admin
      .from('channels_crmecoup')
      .select('id, config_json')
      .eq('org_id', orgId)
      .eq('type', 'whatsapp_cloud')
      .filter('config_json->>phone_number_id', 'eq', body.phone_number_id)
      .maybeSingle();

    const configJson = {
      phone_number_id: body.phone_number_id,
      waba_id: body.waba_id,
      business_id: body.business_id || null,
      app_id: body.app_id || null,
      display_phone_number: phoneInfo.display_phone_number,
      verified_name: phoneInfo.verified_name,
      quality_rating: phoneInfo.quality_rating,
      access_token_encrypted: tokenEncrypted,
      is_token_encrypted: true,
      webhook_verify_token: verifyToken,
      phone_pin_encrypted: pinEncrypted,
      app_secret_encrypted: appSecretEncrypted,
      api_version: GRAPH_VERSION,
      messaging_limit_tier: 'TIER_1K',
      subscribed_at: new Date().toISOString(),
      subscribe_error: subscribeError,
      register_error: registerError,
      manual_webhook_setup_required: manualSetupRequired,
      last_sync_at: new Date().toISOString(),
      connected_at: new Date().toISOString(),
      connect_method: 'manual',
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
      console.log('[wacl-manual] channel updated (reconnect):', channelId);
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
      console.log('[wacl-manual] channel created:', channelId);
    }

    // --- Step 7: Audit log (best-effort) ---
    try {
      await admin.from('admin_audit_log_crmecoup').insert({
        actor_user_id: auth.user.id,
        target_org_id: orgId,
        action: 'whatsapp_cloud_connected_manual',
        after_jsonb: {
          channel_id: channelId,
          phone_number_id: body.phone_number_id,
          waba_id: body.waba_id,
          business_id: body.business_id || null,
          display_phone_number: phoneInfo.display_phone_number,
          subscribe_ok: !subscribeError,
          register_ok: !registerError,
        },
      });
    } catch (e: unknown) {
      console.warn('[wacl-manual] audit log insert failed (non-fatal):', e instanceof Error ? e.message : String(e));
    }

    // --- Step 8: Trigger templates sync async (best-effort) ---
    admin.functions.invoke('whatsapp-cloud-templates-sync', {
      body: { channel_id: channelId },
    }).catch((e: unknown) =>
      console.warn('[wacl-manual] templates sync invoke failed (non-fatal):', e instanceof Error ? e.message : String(e))
    );

    return jsonResponse({
      success: true,
      channel_id: channelId,
      display_phone_number: phoneInfo.display_phone_number,
      verified_name: phoneInfo.verified_name,
      quality_rating: phoneInfo.quality_rating,
      subscribe_error: subscribeError,
      register_error: registerError,
      manual_webhook_setup_required: manualSetupRequired,
      webhook_callback_url: callbackUrl,
      webhook_verify_token: Deno.env.get('META_WHATSAPP_GLOBAL_VERIFY_TOKEN') || '',
      status: 'connected',
    }, 200, origin);

  } catch (err: unknown) {
    console.error('[wacl-manual] fatal error:', err instanceof Error ? err.message : String(err));
    return errorResponse(sanitizeError(err), 500, origin);
  }
});

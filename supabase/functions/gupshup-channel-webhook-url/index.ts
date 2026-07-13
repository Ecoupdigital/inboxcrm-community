/**
 * gupshup-channel-webhook-url — Compoe webhook URL com webhook_secret embarcado.
 *
 * Server-side role gate (owner/admin/reseller_admin/super_admin) pra prevenir
 * viewer ler secret via RLS direto e forjar POSTs no webhook (priv-esc fix N-P0-2).
 *
 * Auth: user JWT obrigatorio (sem service_role / cron path — sempre acao de usuario).
 * Fase 53-01 — GP-53-01.
 */
import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { verifyJWT } from '../_shared/auth.ts';

interface RequestBody {
  channel_id: string;
}

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

function buildWebhookUrl(secret: string): string | null {
  const base = Deno.env.get('SUPABASE_URL');
  if (!base || base.trim().length === 0) {
    console.error('[gupshup-channel-webhook-url] SUPABASE_URL env var ausente');
    return null;
  }
  return `${base.replace(/\/$/, '')}/functions/v1/gupshup-webhook/${secret}`;
}

serve(async (req) => {
  const origin = req.headers.get('origin');
  const corsH = getCorsHeaders(origin);
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsH });
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405, origin);

  try {
    // verifyJWT (NAO verifyJWTOrCron — sempre user-action, sem internal invocation legitima).
    const auth = await verifyJWT(req);
    if (auth.error || !auth.user || !auth.supabaseAdmin) {
      return errorResponse(auth.error || 'Auth failed', 401, origin);
    }
    const admin = auth.supabaseAdmin;
    // deno check: auth.supabaseAdmin e tipado como possivelmente null;
    // apos o guard de auth.error acima esta sempre setado. Guard defensivo.
    if (!admin) return new Response(JSON.stringify({ error: "auth: missing admin client" }), { status: 500, headers: { "Content-Type": "application/json" } });
    const userId = auth.user.id;

    let body: RequestBody;
    try {
      body = await req.json();
    } catch {
      return errorResponse('Invalid JSON', 400, origin);
    }
    if (!body.channel_id || !UUID_RE.test(body.channel_id)) {
      return errorResponse('channel_id (UUID) required', 400, origin);
    }

    // 1) SELECT channel (service-role bypassa RLS, valida org via membership a seguir)
    const { data: channel, error: chErr } = await admin
      .from('channels_crmecoup')
      .select('id, org_id, type, config_json')
      .eq('id', body.channel_id)
      .eq('type', 'whatsapp_gupshup')
      .maybeSingle();

    if (chErr) {
      console.error('[gupshup-channel-webhook-url] channel lookup error', chErr);
      return errorResponse('INTERNAL', 500, origin);
    }
    if (!channel) {
      return errorResponse('CHANNEL_NOT_FOUND_OR_WRONG_TYPE', 404, origin);
    }

    // 2) Role gate — mirror gupshup-channel-save (owner/admin) + reseller_admin + super_admin bypass
    const { data: membership, error: memErr } = await admin
      .from('memberships_crmecoup')
      .select('role')
      .eq('org_id', channel.org_id)
      .eq('user_id', userId)
      .maybeSingle();

    if (memErr) {
      return errorResponse(`Membership check failed: ${memErr.message}`, 500, origin);
    }

    const role = membership?.role ?? null;
    let allowed = role === 'owner' || role === 'admin' || role === 'reseller_admin';

    if (!allowed) {
      const { data: superAdmin } = await admin
        .from('super_admins_crmecoup')
        .select('id')
        .eq('user_id', userId)
        .eq('is_active', true)
        .maybeSingle();
      if (superAdmin) allowed = true;
    }

    if (!allowed) {
      console.warn(
        `[gupshup-channel-webhook-url] 403 user=${userId} channel=${body.channel_id} role=${role}`,
      );
      return errorResponse('INSUFFICIENT_ROLE', 403, origin);
    }

    // 3) Extract secret + compose URL
    const cfg = (channel.config_json as Record<string, unknown> | null) ?? {};
    const secret = typeof cfg.webhook_secret === 'string' ? cfg.webhook_secret : null;
    if (!secret) {
      // Canal legado sem secret — frontend deve recriar/rotacionar via gupshup-channel-save.
      return jsonResponse(
        { webhook_url: null, legacy_no_secret: true },
        200,
        origin,
      );
    }

    const webhookUrl = buildWebhookUrl(secret);
    if (!webhookUrl) {
      return errorResponse('SERVER_MISCONFIGURED_SUPABASE_URL', 500, origin);
    }

    // 4) Audit log (info level)
    console.log(
      `[gupshup-channel-webhook-url] ok user=${userId} channel=${body.channel_id} role=${role || 'super_admin'}`,
    );

    return jsonResponse({ webhook_url: webhookUrl }, 200, origin);
  } catch (err) {
    console.error('[gupshup-channel-webhook-url] fatal', err);
    return errorResponse(sanitizeError(err), 500, req.headers.get('origin'));
  }
});

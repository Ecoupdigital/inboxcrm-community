import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { verifyJWTOrCron } from '../_shared/auth.ts';
import { decryptApiKey } from '../_shared/crypto.ts';
import { checkRateLimitPg, rateLimitExceededResponse } from '../_shared/rate-limit-pg.ts';

interface SyncBody {
  channel_id: string;
}

interface GupshupTemplate {
  id: string;
  elementName?: string;
  templateName?: string;
  languageCode?: string;
  language?: string;
  category: string;
  status: string;
  data?: string;
  containerMeta?: string;
  components?: Array<Record<string, unknown>>;
  qualityScore?: { score?: string };
  quality?: { score?: string };
}

const PARTNER_ENDPOINT = (appId: string) => `https://partner.gupshup.io/partner/app/${appId}/templates`;
const APP_API_ENDPOINT = (appId: string) => `https://api.gupshup.io/wa/app/${appId}/template`;

const VALID_CATEGORIES = ['MARKETING', 'UTILITY', 'AUTHENTICATION'];
const VALID_STATUSES = ['APPROVED', 'PENDING', 'REJECTED', 'PAUSED', 'FLAGGED', 'DISABLED'];

async function fetchPartnerTemplates(appId: string, partnerToken: string): Promise<GupshupTemplate[] | null> {
  try {
    const resp = await fetch(PARTNER_ENDPOINT(appId), {
      headers: { 'Authorization': partnerToken, 'Accept': 'application/json' },
    });
    if (!resp.ok) {
      console.warn(`[gupshup-templates-sync] partner fetch failed: ${resp.status}`);
      return null;
    }
    const data = await resp.json();
    if (Array.isArray(data?.templates)) return data.templates as GupshupTemplate[];
    if (Array.isArray(data)) return data as GupshupTemplate[];
    return null;
  } catch (err) {
    console.warn('[gupshup-templates-sync] partner fetch error:', err);
    return null;
  }
}

async function fetchAppApiTemplates(appId: string, apiKey: string): Promise<GupshupTemplate[] | null> {
  try {
    const resp = await fetch(APP_API_ENDPOINT(appId), {
      headers: { 'apikey': apiKey, 'Accept': 'application/json' },
    });
    if (!resp.ok) {
      console.warn(`[gupshup-templates-sync] app api fetch failed: ${resp.status}`);
      return null;
    }
    const data = await resp.json();
    if (Array.isArray(data?.templates)) return data.templates as GupshupTemplate[];
    return null;
  } catch (err) {
    console.warn('[gupshup-templates-sync] app api fetch error:', err);
    return null;
  }
}

function parseComponents(t: GupshupTemplate): Record<string, unknown> {
  // Partner API: array `components`
  // App API legacy: `containerMeta` (JSON string) + `data` (plain text body)
  if (t.components) return { components: t.components };
  if (t.containerMeta) {
    try {
      const parsed = JSON.parse(t.containerMeta);
      return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : { raw: t.containerMeta };
    } catch {
      // fallthrough
    }
  }
  if (t.data) return { body: t.data };
  return {};
}

serve(async (req) => {
  const origin = req.headers.get('origin');
  const corsH = getCorsHeaders(origin);
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsH });
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405, origin);

  try {
    const auth = await verifyJWTOrCron(req);
    if (auth.error || !auth.supabaseAdmin) return errorResponse(auth.error, 401, origin);
    const admin = auth.supabaseAdmin;
    // deno check: auth.supabaseAdmin e tipado como possivelmente null;
    // apos o guard de auth.error acima esta sempre setado. Guard defensivo.
    if (!admin) return new Response(JSON.stringify({ error: "auth: missing admin client" }), { status: 500, headers: { "Content-Type": "application/json" } });
    // verifyJWTOrCron always returns supabaseAdmin on success
    if (!admin) return errorResponse('Server misconfigured', 500, origin);

    let payload: SyncBody;
    try {
      payload = await req.json() as SyncBody;
    } catch {
      return errorResponse('Invalid JSON', 400, origin);
    }
    if (!payload.channel_id) return errorResponse('channel_id required', 400, origin);

    // Lookup channel
    const { data: channel, error: chErr } = await admin
      .from('channels_crmecoup')
      .select('id, org_id, config_json')
      .eq('id', payload.channel_id)
      .eq('type', 'whatsapp_gupshup')
      .eq('is_active', true)
      .maybeSingle();
    if (chErr) {
      console.error('[gupshup-templates-sync] channel lookup error:', chErr);
      return errorResponse('Channel lookup failed', 500, origin);
    }
    if (!channel) return errorResponse('Channel not found', 404, origin);

    // Role gate: user JWT path requires owner/admin/reseller_admin.
    // service_role / cron sources bypass role check (internal callers).
    const userId = (auth as { user?: { id?: string } }).user?.id;
    if (userId) {
      const { data: membership } = await admin
        .from('memberships_crmecoup')
        .select('role')
        .eq('org_id', channel.org_id)
        .eq('user_id', userId)
        .maybeSingle();
      const role = membership?.role;
      if (!role || !['owner', 'admin', 'reseller_admin'].includes(role)) {
        // Allow super_admin fallback
        const { data: superAdmin } = await admin
          .from('super_admins_crmecoup')
          .select('id')
          .eq('user_id', userId)
          .eq('is_active', true)
          .maybeSingle();
        if (!superAdmin) {
          return errorResponse('Forbidden: requires owner/admin/reseller_admin', 403, origin);
        }
      }
    }

    // Rate limit: 10 req/min/org (operacao cara — chama API externa + N upserts)
    const rl = await checkRateLimitPg(
      admin,
      channel.org_id,
      'gupshup-templates-sync',
      { limit: 10, windowSeconds: 60 }
    );
    if (!rl.allowed) return rateLimitExceededResponse(rl, corsH);

    const config = (channel.config_json as Record<string, unknown>) || {};
    const appId = config.app_id as string | undefined;
    const apiKeyEncrypted = config.api_key_encrypted as string | undefined;
    const partnerTokenEncrypted = config.partner_token_encrypted as string | undefined;
    if (!appId || !apiKeyEncrypted) {
      return errorResponse('Channel missing app_id or api_key_encrypted', 400, origin);
    }

    // 52-05 P1-4: try/catch resilientes em decryptApiKey
    // api_key e mandatorio: falha → 502 CHANNEL_MISCONFIGURED
    let apiKey: string;
    try {
      apiKey = await decryptApiKey(apiKeyEncrypted);
    } catch (e) {
      console.error('❌ [gupshup-templates-sync] failed to decrypt api_key (canal misconfigurado):', e instanceof Error ? e.message : e);
      return errorResponse('CHANNEL_MISCONFIGURED: API key decryption failed. Recadastre o canal.', 502, origin);
    }

    // partner_token e opcional: falha → fallback graceful pra App API
    let partnerToken: string | null = null;
    if (partnerTokenEncrypted) {
      try {
        partnerToken = await decryptApiKey(partnerTokenEncrypted);
      } catch (e) {
        console.warn('⚠️ [gupshup-templates-sync] failed to decrypt partner_token (chave rotacionada?), fallback App API:', e instanceof Error ? e.message : e);
        partnerToken = null;
      }
    }

    // Try Partner API first (richer payload), fallback App API.
    let templates: GupshupTemplate[] | null = null;
    let source: 'partner' | 'app_api' | null = null;
    if (partnerToken) {
      templates = await fetchPartnerTemplates(appId, partnerToken);
      if (templates) source = 'partner';
    }
    if (!templates) {
      templates = await fetchAppApiTemplates(appId, apiKey);
      if (templates) source = 'app_api';
    }
    if (!templates) {
      return errorResponse('Failed to fetch templates from both Partner API and App API', 502, origin);
    }

    // Upsert
    const statusBreakdown: Record<string, number> = {
      APPROVED: 0, PENDING: 0, REJECTED: 0, PAUSED: 0, FLAGGED: 0, DISABLED: 0,
    };
    let synced = 0;
    let skipped = 0;
    const nowIso = new Date().toISOString();

    for (const t of templates) {
      const name = t.elementName || t.templateName || '';
      const lang = t.languageCode || t.language || 'en';
      const status = (t.status || 'PENDING').toUpperCase();
      const category = (t.category || 'UTILITY').toUpperCase();

      if (!name) { skipped++; continue; }
      if (!VALID_CATEGORIES.includes(category)) { skipped++; continue; }
      if (!VALID_STATUSES.includes(status)) { skipped++; continue; }

      const components = parseComponents(t);
      const quality = t.qualityScore?.score || t.quality?.score || null;

      const { error: upErr } = await admin
        .from('gupshup_templates_crmecoup')
        .upsert({
          org_id: channel.org_id,
          channel_id: channel.id,
          gupshup_template_id: t.id,
          name,
          language: lang,
          category,
          status,
          components_json: components,
          quality_rating: quality,
          last_synced_at: nowIso,
          updated_at: nowIso,
        }, { onConflict: 'channel_id,name,language' });

      if (!upErr) {
        synced++;
        statusBreakdown[status] = (statusBreakdown[status] || 0) + 1;
      } else {
        console.warn('[gupshup-templates-sync] upsert failed:', upErr, 'template:', name);
      }
    }

    // Update channel last_sync_at (mirror whatsapp-cloud-templates-sync pattern)
    await admin
      .from('channels_crmecoup')
      .update({ config_json: { ...config, last_sync_at: nowIso } })
      .eq('id', channel.id);

    return jsonResponse({
      ok: true,
      synced,
      skipped,
      total_received: templates.length,
      status_breakdown: statusBreakdown,
      source,
    }, 200, origin);
  } catch (err) {
    console.error('[gupshup-templates-sync] fatal:', err);
    return errorResponse(sanitizeError(err), 500, req.headers.get('origin'));
  }
});

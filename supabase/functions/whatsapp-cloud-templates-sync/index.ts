/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { verifyJWTOrCron } from '../_shared/auth.ts';
import { decryptApiKey } from '../_shared/crypto.ts';
import { extractVariableNames } from '../_shared/wacl-templates.ts';

const GRAPH_VERSION = 'v25.0';
const PAGE_LIMIT = 100;

interface MetaTemplate {
  id: string;
  name: string;
  language: string;
  category: string;
  status: string;
  components: any[];
  quality_score?: any;
  rejected_reason?: string;
}

async function syncOneChannel(admin: any, channel: any): Promise<{ count: number; error?: string }> {
  const cfg = channel.config_json as any;
  if (!cfg?.access_token_encrypted || !cfg?.waba_id) {
    return { count: 0, error: 'missing token or waba_id' };
  }
  const accessToken = await decryptApiKey(cfg.access_token_encrypted);

  let url: string | null = `https://graph.facebook.com/${GRAPH_VERSION}/${cfg.waba_id}/message_templates?limit=${PAGE_LIMIT}&fields=id,name,language,category,status,components,quality_score,rejected_reason`;
  let total = 0;

  while (url) {
    const resp = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!resp.ok) {
      const t = await resp.text();
      return { count: total, error: `meta_api_${resp.status}: ${t}` };
    }
    const data = await resp.json() as { data: MetaTemplate[]; paging?: { next?: string } };
    for (const tmpl of data.data || []) {
      const { count: varCount, names: varNames } = extractVariableNames(tmpl.components);
      const { error: upErr } = await admin
        .from('whatsapp_cloud_templates_crmecoup')
        .upsert({
          org_id: channel.org_id,
          channel_id: channel.id,
          meta_template_id: tmpl.id,
          name: tmpl.name,
          language: tmpl.language,
          category: tmpl.category,
          status: tmpl.status,
          components: tmpl.components,
          variable_count: varCount,
          variable_names: varNames,
          rejection_reason: tmpl.rejected_reason || null,
          quality_score: tmpl.quality_score || null,
          last_synced_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }, { onConflict: 'channel_id,name,language' });
      if (!upErr) total++;
      else console.error('[wacl-templates-sync] upsert err:', upErr, 'template:', tmpl.name);
    }
    url = data.paging?.next || null;
  }

  await admin
    .from('channels_crmecoup')
    .update({ config_json: { ...cfg, last_sync_at: new Date().toISOString() } })
    .eq('id', channel.id);

  return { count: total };
}

serve(async (req) => {
  const corsH = getCorsHeaders(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsH });
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405, req.headers.get('origin'));

  try {
    const auth = await verifyJWTOrCron(req);
    if (auth.error || !auth.supabaseAdmin) return errorResponse(auth.error, 401, req.headers.get('origin'));
    const admin = auth.supabaseAdmin;
    // deno check: auth.supabaseAdmin e tipado como possivelmente null;
    // apos o guard de auth.error acima esta sempre setado. Guard defensivo.
    if (!admin) return new Response(JSON.stringify({ error: "auth: missing admin client" }), { status: 500, headers: { "Content-Type": "application/json" } });

    let body: { channel_id?: string } = {};
    try { body = await req.json(); } catch { /* cron sem body */ }

    // SEC (cross-org): verifyJWTOrCron aceita QUALQUER JWT autenticado. Caller JWT precisa
    // ser admin da org do canal; sem isso, um user de outra org passaria channel_id alheio e
    // dispararia sync usando as credenciais Meta daquela org (e sobrescreveria templates dela).
    // Espelha gupshup-templates-sync. Callers internos (cron/service_role) bypassam.
    async function assertOrgAdmin(orgId: string): Promise<boolean> {
      if (auth.source !== 'jwt' || !auth.user) return true; // cron/service_role
      const { data: m } = await admin
        .from('memberships_crmecoup')
        .select('role')
        .eq('org_id', orgId)
        .eq('user_id', auth.user.id)
        .maybeSingle();
      return !!m && ['owner', 'admin', 'reseller_admin'].includes((m as { role?: string }).role ?? '');
    }

    if (body.channel_id) {
      const { data: channel } = await admin
        .from('channels_crmecoup')
        .select('*')
        .eq('id', body.channel_id)
        .eq('type', 'whatsapp_cloud')
        .maybeSingle();
      if (!channel) return errorResponse('Channel not found', 404, req.headers.get('origin'));
      if (!(await assertOrgAdmin(channel.org_id))) {
        return errorResponse('Forbidden: requires owner/admin/reseller_admin in channel org', 403, req.headers.get('origin'));
      }
      const r = await syncOneChannel(admin, channel);
      return jsonResponse({ success: !r.error, count: r.count, error: r.error || null }, 200, req.headers.get('origin'));
    }

    // Sync global (todos os canais de todas as orgs) = operação de cron. Um JWT comum não pode
    // disparar sync de todas as orgs.
    if (auth.source === 'jwt') {
      return errorResponse('Forbidden: global sync is cron-only (informe channel_id)', 403, req.headers.get('origin'));
    }

    const { data: channels } = await admin
      .from('channels_crmecoup')
      .select('*')
      .eq('type', 'whatsapp_cloud')
      .eq('is_active', true);

    const results: Array<{ channel_id: string; count: number; error?: string }> = [];
    for (const ch of channels || []) {
      const r = await syncOneChannel(admin, ch);
      results.push({ channel_id: ch.id, count: r.count, error: r.error });
    }

    return jsonResponse({ success: true, total_channels: results.length, results }, 200, req.headers.get('origin'));
  } catch (err) {
    console.error('[wacl-templates-sync] fatal:', err);
    return errorResponse(sanitizeError(err), 500, req.headers.get('origin'));
  }
});

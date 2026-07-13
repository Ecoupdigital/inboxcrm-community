/**
 * gupshup-template-delete — Exclui um message template WhatsApp no Gupshup + remove a linha local.
 *
 * A App API (apikey) NÃO documenta o DELETE (a doc só expõe GET lista + GET por id e o
 * DELETE oficial é Partner API). Por analogia direta com o CREATE/GET (que usam o path
 * singular /wa/app/{appId}/template), tentamos os candidatos App API em ordem e, se houver
 * partner_token no canal, caímos pro DELETE Partner documentado. Reportamos cada tentativa
 * (raw) pra iterar contrato sem redeploy.
 *
 * Identificação: `elementName` (= name do template) e, no fallback, elementName + templateId.
 * Só apaga a linha local depois de um 2xx do provedor. Nome APPROVED apagado fica bloqueado
 * ~30 dias na Meta (regra da Meta, não nossa).
 *
 * Auth aceita: user JWT (owner/admin da org), service role JWT (interno), CRON_SECRET.
 */

import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { verifyJWTOrCron, checkOrgAccess } from '../_shared/auth.ts';
import { decryptApiKey } from '../_shared/crypto.ts';

interface DeleteTemplateBody {
  channel_id: string;
  template_id: string; // UUID LOCAL da linha em gupshup_templates_crmecoup
}

serve(async (req) => {
  const origin = req.headers.get('origin');
  const corsH = getCorsHeaders(origin);
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsH });
  if (!['POST', 'DELETE'].includes(req.method)) {
    return errorResponse('Method not allowed', 405, origin);
  }

  try {
    const auth = await verifyJWTOrCron(req);
    if (auth.error || !auth.supabaseAdmin) return errorResponse(auth.error, 401, origin);
    const admin = auth.supabaseAdmin;

    let payload: DeleteTemplateBody;
    try {
      payload = (await req.json()) as DeleteTemplateBody;
    } catch {
      return errorResponse('Invalid JSON body', 400, origin);
    }
    if (!payload.channel_id) return errorResponse('channel_id required', 400, origin);
    if (!payload.template_id) return errorResponse('template_id required', 400, origin);

    // -------- Canal whatsapp_gupshup ativo --------
    const { data: channel, error: chErr } = await admin
      .from('channels_crmecoup')
      .select('id, org_id, config_json')
      .eq('id', payload.channel_id)
      .eq('type', 'whatsapp_gupshup')
      .eq('is_active', true)
      .maybeSingle();
    if (chErr || !channel) {
      return errorResponse(`Channel not found or inactive: ${payload.channel_id}`, 404, origin);
    }

    // -------- Org access (JWT user exige owner/admin) --------
    if (auth.source === 'jwt' && auth.user) {
      const orgCheck = await checkOrgAccess(admin, auth.user.id, channel.org_id);
      if (orgCheck.error) return errorResponse(orgCheck.error, 403, origin);
      if (!['owner', 'admin'].includes(orgCheck.membership?.role ?? '')) {
        return errorResponse('Só owner/admin pode excluir templates', 403, origin);
      }
    }

    // -------- Linha local (name + gupshup_template_id) --------
    const { data: row, error: rowErr } = await admin
      .from('gupshup_templates_crmecoup')
      .select('id, name, gupshup_template_id')
      .eq('id', payload.template_id)
      .eq('channel_id', channel.id)
      .maybeSingle();
    if (rowErr || !row) {
      return errorResponse(`Template not found: ${payload.template_id}`, 404, origin);
    }

    // -------- Config + decrypt --------
    const cfg = (channel.config_json || {}) as Record<string, string>;
    const appId = cfg.app_id;
    if (!cfg.api_key_encrypted) return errorResponse('Channel config missing api_key_encrypted', 400, origin);
    if (!appId) return errorResponse('Channel config missing app_id', 400, origin);

    let apiKey: string;
    try {
      apiKey = await decryptApiKey(cfg.api_key_encrypted);
    } catch (e) {
      console.error('[gupshup-template-delete] decrypt apikey failed:', e);
      return errorResponse('Failed to decrypt channel api_key', 500, origin);
    }
    let partnerToken: string | null = null;
    if (cfg.partner_token_encrypted) {
      try {
        partnerToken = await decryptApiKey(cfg.partner_token_encrypted);
      } catch (e) {
        console.warn('[gupshup-template-delete] decrypt partner_token failed (ignorado):', e);
      }
    }

    const elementName = encodeURIComponent(row.name);
    const templateId = row.gupshup_template_id ? encodeURIComponent(row.gupshup_template_id) : null;

    // Candidatos em ordem: App API (apikey) singular por elementName, depois por elementName+id,
    // e por fim Partner API (se houver token).
    const candidates: Array<{ url: string; headers: Record<string, string>; label: string }> = [
      {
        url: `https://api.gupshup.io/wa/app/${appId}/template/${elementName}`,
        headers: { apikey: apiKey },
        label: 'app_api:elementName',
      },
    ];
    if (templateId) {
      candidates.push({
        url: `https://api.gupshup.io/wa/app/${appId}/template/${elementName}/${templateId}`,
        headers: { apikey: apiKey },
        label: 'app_api:elementName+id',
      });
    }
    if (partnerToken) {
      candidates.push({
        url: `https://partner.gupshup.io/partner/app/${appId}/template/${elementName}`,
        headers: { Authorization: partnerToken },
        label: 'partner_api:elementName',
      });
    }

    const attempts: Array<{ label: string; status: number; raw: unknown }> = [];
    let deleted = false;
    for (const c of candidates) {
      console.log(`[gupshup-template-delete] DELETE ${c.label} ${c.url}`);
      let resp: Response;
      try {
        resp = await fetch(c.url, { method: 'DELETE', headers: c.headers });
      } catch (e) {
        attempts.push({ label: c.label, status: 0, raw: String(e) });
        continue;
      }
      const text = await resp.text();
      let raw: unknown = null;
      try { raw = JSON.parse(text); } catch { /* provider nem sempre é JSON */ }
      attempts.push({ label: c.label, status: resp.status, raw: raw ?? text.slice(0, 500) });
      // Gupshup às vezes responde 200 com {"status":"error"}; tratar isso como falha.
      const providerErrored = raw && typeof raw === 'object' &&
        String((raw as Record<string, unknown>).status || '').toLowerCase() === 'error';
      if (resp.ok && !providerErrored) {
        deleted = true;
        break;
      }
      console.warn(`[gupshup-template-delete] ${c.label} -> ${resp.status}`);
    }

    if (!deleted) {
      return jsonResponse(
        {
          error: 'Gupshup não confirmou a exclusão do template',
          code: 'GUPSHUP_DELETE_FAILED',
          attempts,
          hint: 'Exclusão pode exigir Partner API (partner.gupshup.io, Partner Token) dependendo do app.',
        },
        502,
        origin
      );
    }

    // -------- Remove a linha local --------
    const { error: delErr } = await admin
      .from('gupshup_templates_crmecoup')
      .delete()
      .eq('id', row.id)
      .eq('channel_id', channel.id);
    if (delErr) {
      console.error('[gupshup-template-delete] provider ok mas delete local falhou:', delErr);
      return jsonResponse(
        {
          error: 'Template excluído no Gupshup, mas falhou apagar localmente. Sincronize para reconciliar.',
          code: 'LOCAL_DELETE_FAILED',
          attempts,
        },
        500,
        origin
      );
    }

    return jsonResponse({ success: true, name: row.name, attempts }, 200, origin);
  } catch (err) {
    console.error('[gupshup-template-delete] fatal:', err);
    return errorResponse(sanitizeError(err), 500, req.headers.get('origin'));
  }
});

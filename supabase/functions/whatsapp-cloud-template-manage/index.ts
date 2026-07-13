/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (Meta Graph API); ver convencao do projeto */
/**
 * whatsapp-cloud-template-manage — Cria/edita/apaga message templates WhatsApp Cloud (Meta
 * Graph API v25.0) e mantém a linha local em whatsapp_cloud_templates_crmecoup sincronizada
 * com a resposta da Meta (sem depender do sync para aparecer na lista).
 *
 * Roteamento: OPTIONS=CORS; POST lê body.action (default 'create'); PATCH=edit; DELETE=delete
 * (aliases; o frontend usa sempre POST + action). Auth: verifyJWTOrCron + checkOrgAccess +
 * role owner/admin (espelho gupshup-template-create). Token do canal nunca sai do backend.
 *
 * Fase 96 — templates canal oficial (núcleo + carousel).
 */

import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { verifyJWTOrCron, checkOrgAccess } from '../_shared/auth.ts';
import { decryptApiKey } from '../_shared/crypto.ts';
import { checkRateLimitPg, rateLimitExceededResponse } from '../_shared/rate-limit-pg.ts';
import { extractVariableNames, validateTemplateDefinition, TemplateDefinition } from '../_shared/wacl-templates.ts';

const GRAPH_VERSION = 'v25.0';

interface ManageBody {
  action?: 'create' | 'edit' | 'delete';
  channel_id?: string;
  template_id?: string; // uuid da linha local (edit/delete)
  template?: TemplateDefinition & { category?: string; components?: any[]; message_send_ttl_seconds?: number };
}

function metaErrorFromResponse(status: number, raw: unknown, respText: string): { error: string; code: string; provider_raw: unknown } {
  let msg = respText.slice(0, 1000);
  const errObj = (raw as any)?.error;
  if (errObj) {
    msg = errObj.error_user_msg || errObj.message || msg;
  }
  return { error: `Meta recusou: ${msg}`, code: 'META_ERROR', provider_raw: raw ?? respText.slice(0, 1000) };
}

serve(async (req) => {
  const origin = req.headers.get('origin');
  const corsH = getCorsHeaders(origin);
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsH });
  if (!['POST', 'PATCH', 'DELETE'].includes(req.method)) {
    return errorResponse('Method not allowed', 405, origin);
  }

  try {
    // -------- Auth --------
    const auth = await verifyJWTOrCron(req);
    if (auth.error || !auth.supabaseAdmin) return errorResponse(auth.error, 401, origin);
    const admin = auth.supabaseAdmin;
    if (!admin) {
      return new Response(JSON.stringify({ error: 'auth: missing admin client' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // -------- Parse body --------
    let body: ManageBody;
    try {
      body = (await req.json()) as ManageBody;
    } catch {
      return errorResponse('Invalid JSON body', 400, origin);
    }

    const action: string = body.action || (req.method === 'PATCH' ? 'edit' : req.method === 'DELETE' ? 'delete' : 'create');
    if (!['create', 'edit', 'delete'].includes(action)) {
      return errorResponse(`action inválida: ${action}`, 400, origin);
    }

    // -------- Lookup canal whatsapp_cloud ativo --------
    if (!body.channel_id) return errorResponse('channel_id required', 400, origin);
    const { data: channel, error: chErr } = await admin
      .from('channels_crmecoup')
      .select('id, org_id, config_json')
      .eq('id', body.channel_id)
      .eq('type', 'whatsapp_cloud')
      .eq('is_active', true)
      .maybeSingle();

    if (chErr || !channel) {
      return errorResponse(`Channel not found or inactive: ${body.channel_id}`, 404, origin);
    }

    // -------- Org access (apenas para JWT user; exige owner/admin) --------
    if (auth.source === 'jwt' && auth.user) {
      const orgCheck = await checkOrgAccess(admin, auth.user.id, channel.org_id);
      if (orgCheck.error) return errorResponse(orgCheck.error, 403, origin);
      if (!['owner', 'admin'].includes(orgCheck.membership?.role ?? '')) {
        return errorResponse('Só owner/admin pode gerenciar templates', 403, origin);
      }
    }

    // -------- Rate limit --------
    const rl = await checkRateLimitPg(
      admin,
      channel.org_id,
      `whatsapp-cloud-template-manage:${channel.id}`,
      { limit: 30, windowSeconds: 60, failOpen: true }
    );
    if (!rl.allowed) return rateLimitExceededResponse(rl, corsH);

    // -------- Decrypt token + waba_id --------
    const cfg = (channel.config_json || {}) as Record<string, any>;
    if (!cfg.access_token_encrypted) {
      return errorResponse('Channel missing access_token_encrypted in config_json', 500, origin);
    }
    let accessToken: string;
    try {
      accessToken = await decryptApiKey(cfg.access_token_encrypted);
    } catch (e) {
      console.error('[wacl-template-manage] decrypt failed:', e);
      return errorResponse('Failed to decrypt channel access_token', 500, origin);
    }
    if (!cfg.waba_id) {
      return errorResponse('Channel missing waba_id in config_json', 400, origin);
    }

    // ==========================================================================
    // CREATE
    // ==========================================================================
    if (action === 'create') {
      if (!body.template) return jsonResponse({ error: 'template required', code: 'VALIDATION' }, 400, origin);

      const validationErrors = validateTemplateDefinition(body.template);
      if (validationErrors.length) {
        return jsonResponse({ error: validationErrors.join('; '), code: 'VALIDATION' }, 400, origin);
      }

      // Pré-check de duplicata local (channel_id, name, language é a chave única)
      const { data: existing } = await admin
        .from('whatsapp_cloud_templates_crmecoup')
        .select('id')
        .eq('channel_id', channel.id)
        .eq('name', body.template.name)
        .eq('language', body.template.language)
        .maybeSingle();
      if (existing) {
        return jsonResponse({ error: 'Já existe um template com esse nome e idioma neste canal', code: 'VALIDATION' }, 400, origin);
      }

      const createPayload: Record<string, any> = {
        name: body.template.name,
        language: body.template.language,
        category: body.template.category,
        components: body.template.components,
      };
      if (body.template.parameter_format !== undefined) createPayload.parameter_format = body.template.parameter_format;
      if (body.template.message_send_ttl_seconds !== undefined) createPayload.message_send_ttl_seconds = body.template.message_send_ttl_seconds;

      const graphResp = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${cfg.waba_id}/message_templates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify(createPayload),
      });
      const respText = await graphResp.text();
      let respJson: any = null;
      try { respJson = JSON.parse(respText); } catch { /* manter null */ }

      if (!graphResp.ok) {
        const errPayload = metaErrorFromResponse(graphResp.status, respJson, respText);
        console.error('[wacl-template-manage] create Meta error:', errPayload.code, graphResp.status);
        return jsonResponse(errPayload, graphResp.status >= 500 ? 502 : 400, origin);
      }

      const data = respJson as { id: string; status: string; category: string };
      const finalCategory = data.category || body.template.category;
      const { count: varCount, names: varNames } = extractVariableNames(body.template.components || []);

      const { data: row, error: upErr } = await admin
        .from('whatsapp_cloud_templates_crmecoup')
        .upsert({
          org_id: channel.org_id,
          channel_id: channel.id,
          meta_template_id: data.id,
          name: body.template.name,
          language: body.template.language,
          category: finalCategory,
          status: data.status || 'PENDING',
          components: body.template.components,
          variable_count: varCount,
          variable_names: varNames,
          rejection_reason: null,
          last_synced_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }, { onConflict: 'channel_id,name,language' })
        .select()
        .single();

      if (upErr) {
        console.error('[wacl-template-manage] upsert local err:', upErr);
        return errorResponse(`Template criado na Meta mas falhou ao salvar localmente: ${upErr.message}`, 500, origin);
      }

      return jsonResponse({
        success: true,
        meta: { id: data.id, status: data.status, category: finalCategory },
        template: row,
        provider_raw: data,
      }, 200, origin);
    }

    // ==========================================================================
    // EDIT
    // ==========================================================================
    if (action === 'edit') {
      if (!body.template_id) return jsonResponse({ error: 'template_id required', code: 'VALIDATION' }, 400, origin);

      const { data: row } = await admin
        .from('whatsapp_cloud_templates_crmecoup')
        .select('id, meta_template_id, name, language, category, status')
        .eq('id', body.template_id)
        .eq('channel_id', channel.id)
        .maybeSingle();

      if (!row) return errorResponse('Template não encontrado', 404, origin);

      if (!['APPROVED','REJECTED','PAUSED'].includes(row.status)) {
        return jsonResponse({
          error: `Só templates APPROVED, REJECTED ou PAUSED podem ser editados (status atual: ${row.status})`,
          code: 'VALIDATION',
        }, 400, origin);
      }

      const editTemplate = body.template;
      if (editTemplate?.components) {
        const validationErrors = validateTemplateDefinition({
          name: row.name,
          language: row.language,
          category: editTemplate.category || row.category,
          parameter_format: editTemplate.parameter_format,
          components: editTemplate.components,
        } as TemplateDefinition);
        if (validationErrors.length) {
          return jsonResponse({ error: validationErrors.join('; '), code: 'VALIDATION' }, 400, origin);
        }
      }

      const patch: Record<string, any> = {};
      if (editTemplate?.category !== undefined) patch.category = editTemplate.category;
      if (editTemplate?.components !== undefined) patch.components = editTemplate.components;
      if (editTemplate?.message_send_ttl_seconds !== undefined) patch.message_send_ttl_seconds = editTemplate.message_send_ttl_seconds;

      if (Object.keys(patch).length === 0) {
        return jsonResponse({ error: 'Nada para editar', code: 'VALIDATION' }, 400, origin);
      }

      const graphResp = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${row.meta_template_id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify(patch),
      });
      const respText = await graphResp.text();
      let respJson: any = null;
      try { respJson = JSON.parse(respText); } catch { /* manter null */ }

      if (!graphResp.ok) {
        const errPayload = metaErrorFromResponse(graphResp.status, respJson, respText);
        console.error('[wacl-template-manage] edit Meta error:', errPayload.code, graphResp.status);
        return jsonResponse(errPayload, graphResp.status >= 500 ? 502 : 400, origin);
      }

      // Sucesso: re-upsert via GET (mesmo shape do sync)
      const getUrl = `https://graph.facebook.com/${GRAPH_VERSION}/${row.meta_template_id}?fields=id,name,language,category,status,components,quality_score,rejected_reason`;
      const getResp = await fetch(getUrl, { headers: { Authorization: `Bearer ${accessToken}` } });

      let updatedRow: any = null;
      if (getResp.ok) {
        const tmpl = await getResp.json() as {
          id: string; name: string; language: string; category: string; status: string;
          components: any[]; quality_score?: any; rejected_reason?: string;
        };
        const { count: varCount, names: varNames } = extractVariableNames(tmpl.components);
        const { data: upserted, error: upErr } = await admin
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
          }, { onConflict: 'channel_id,name,language' })
          .select()
          .single();
        if (upErr) console.error('[wacl-template-manage] edit re-upsert err:', upErr);
        updatedRow = upserted;
      } else {
        console.warn(`[wacl-template-manage] edit GET refresh falhou (status=${getResp.status}); atualizando localmente só o que foi enviado`);
        const { count: varCount, names: varNames } = extractVariableNames(patch.components || []);
        const localUpdate: Record<string, any> = {
          status: 'PENDING',
          updated_at: new Date().toISOString(),
        };
        if (patch.category !== undefined) localUpdate.category = patch.category;
        if (patch.components !== undefined) {
          localUpdate.components = patch.components;
          localUpdate.variable_count = varCount;
          localUpdate.variable_names = varNames;
        }
        const { data: upserted } = await admin
          .from('whatsapp_cloud_templates_crmecoup')
          .update(localUpdate)
          .eq('id', row.id)
          .select()
          .single();
        updatedRow = upserted;
      }

      return jsonResponse({ success: true, template: updatedRow, provider_raw: respJson }, 200, origin);
    }

    // ==========================================================================
    // DELETE
    // ==========================================================================
    if (action === 'delete') {
      if (!body.template_id) return jsonResponse({ error: 'template_id required', code: 'VALIDATION' }, 400, origin);

      const { data: row } = await admin
        .from('whatsapp_cloud_templates_crmecoup')
        .select('id, meta_template_id, name')
        .eq('id', body.template_id)
        .eq('channel_id', channel.id)
        .maybeSingle();

      if (!row) return errorResponse('Template não encontrado', 404, origin);

      // Deleta por hsm_id+name (forma por ID: apaga só este template, não todas as línguas
      // do mesmo nome). Nome de template APPROVED deletado fica bloqueado 30 dias na Meta
      // (aviso ao usuário é responsabilidade da UI, 96-02).
      const deleteUrl = `https://graph.facebook.com/${GRAPH_VERSION}/${cfg.waba_id}/message_templates?hsm_id=${encodeURIComponent(row.meta_template_id)}&name=${encodeURIComponent(row.name)}`;
      const graphResp = await fetch(deleteUrl, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const respText = await graphResp.text();
      let respJson: any = null;
      try { respJson = JSON.parse(respText); } catch { /* manter null */ }

      if (!graphResp.ok) {
        const errPayload = metaErrorFromResponse(graphResp.status, respJson, respText);
        console.error('[wacl-template-manage] delete Meta error:', errPayload.code, graphResp.status);
        return jsonResponse(errPayload, graphResp.status >= 500 ? 502 : 400, origin);
      }

      const { error: delErr } = await admin
        .from('whatsapp_cloud_templates_crmecoup')
        .delete()
        .eq('id', row.id);
      if (delErr) {
        console.error('[wacl-template-manage] delete local err:', delErr);
        return errorResponse(`Template apagado na Meta mas falhou ao remover localmente: ${delErr.message}`, 500, origin);
      }

      return jsonResponse({ success: true, provider_raw: respJson }, 200, origin);
    }

    return errorResponse(`action '${action}' não suportada`, 400, origin);
  } catch (err) {
    console.error('[wacl-template-manage] fatal:', err);
    return errorResponse(sanitizeError(err), 500, req.headers.get('origin'));
  }
});

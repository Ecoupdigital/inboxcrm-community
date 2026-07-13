/**
 * gupshup-template-create — Cria/submete um message template WhatsApp no Gupshup (App API).
 *
 * O CRM tinha só sync (pull) + send de templates. Esta função fecha o ciclo: submete um
 * template novo pro app Gupshup do canal, que vai pra fila de aprovação da Meta. Depois de
 * APPROVED, aparece no sync (gupshup-templates-sync) e pode ser enviado (gupshup-template-send).
 *
 * Endpoint Gupshup (App API): POST https://api.gupshup.io/wa/app/{appId}/templates
 *   headers: apikey: <APP_API_KEY>, Content-Type: application/x-www-form-urlencoded
 *   body (form): elementName, languageCode, category, templateType, vertical, content,
 *                example, enableSample, allowTemplateCategoryChange, [header], [footer], [buttons]
 *   variáveis no content são posicionais: {{1}}, {{2}}, ... e o `example` traz o texto com
 *   valores de amostra inline (obrigatório pela Meta).
 *
 * Auth aceita: user JWT (owner/admin da org), service role JWT (interno), CRON_SECRET.
 * Retorna a resposta CRUA do Gupshup (raw) além do status, pra iterar contrato sem redeploy.
 *
 * Fase 87 — canal oficial (Gupshup BSP) + template de primeira mensagem.
 */

import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { verifyJWTOrCron, checkOrgAccess } from '../_shared/auth.ts';
import { decryptApiKey } from '../_shared/crypto.ts';

interface CreateTemplateBody {
  channel_id: string;
  elementName: string;                 // nome do template (lowercase + underscore)
  content: string;                     // corpo com {{1}}, {{2}}...
  example: string;                     // corpo com valores de amostra inline (obrigatório)
  languageCode?: string;               // default pt_BR
  category?: string;                   // UTILITY | MARKETING | AUTHENTICATION (default UTILITY)
  templateType?: string;               // TEXT | IMAGE | VIDEO | DOCUMENT (default TEXT)
  vertical?: string;                   // rótulo de uso (default 'onboarding')
  header?: string;                     // opcional
  footer?: string;                     // opcional
  buttons?: unknown;                   // opcional (JSON array Gupshup)
  exampleHeader?: string;              // opcional
  allowTemplateCategoryChange?: boolean; // default true (Meta pode reclassificar)
  enableSample?: boolean;              // default true
}

// Candidatos de endpoint na App API (apikey). A criação oficial documentada é SÓ na
// Partner API (POST partner.gupshup.io/partner/app/{appId}/templates, Partner Token);
// aqui tentamos os paths plausíveis da App API em ordem e reportamos cada tentativa.
const APP_ENDPOINT_CANDIDATES = (appId: string) => [
  `https://api.gupshup.io/wa/app/${appId}/template`,   // singular — espelha o GET que funciona no sync
  `https://api.gupshup.io/wa/app/${appId}/templates`,  // plural — espelho do path Partner
];

function isValidElementName(name: string): boolean {
  // Meta/Gupshup: lowercase, dígitos e underscore, até 512 chars.
  return /^[a-z0-9_]{1,512}$/.test(name);
}

serve(async (req) => {
  const origin = req.headers.get('origin');
  const corsH = getCorsHeaders(origin);
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsH });
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405, origin);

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
    let payload: CreateTemplateBody;
    try {
      payload = (await req.json()) as CreateTemplateBody;
    } catch {
      return errorResponse('Invalid JSON body', 400, origin);
    }

    if (!payload.channel_id) return errorResponse('channel_id required', 400, origin);
    if (!payload.elementName) return errorResponse('elementName required', 400, origin);
    if (!isValidElementName(payload.elementName)) {
      return errorResponse('elementName deve ser lowercase, dígitos e underscore (até 512)', 400, origin);
    }
    if (!payload.content) return errorResponse('content required', 400, origin);
    if (!payload.example) return errorResponse('example required (amostra obrigatória pela Meta)', 400, origin);

    // -------- Lookup canal whatsapp_gupshup ativo --------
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

    // -------- Org access (apenas para JWT user; exige owner/admin) --------
    if (auth.source === 'jwt' && auth.user) {
      const orgCheck = await checkOrgAccess(admin, auth.user.id, channel.org_id);
      if (orgCheck.error) return errorResponse(orgCheck.error, 403, origin);
      if (!['owner', 'admin'].includes(orgCheck.membership?.role ?? '')) {
        return errorResponse('Só owner/admin pode criar templates', 403, origin);
      }
    }

    // -------- Config + decrypt api_key --------
    const cfg = (channel.config_json || {}) as Record<string, string>;
    const apiKeyEncrypted = cfg.api_key_encrypted;
    const appId = cfg.app_id;
    if (!apiKeyEncrypted) return errorResponse('Channel config missing api_key_encrypted', 400, origin);
    if (!appId) return errorResponse('Channel config missing app_id', 400, origin);

    let apiKey: string;
    try {
      apiKey = await decryptApiKey(apiKeyEncrypted);
    } catch (e) {
      console.error('[gupshup-template-create] decrypt failed:', e);
      return errorResponse('Failed to decrypt channel api_key', 500, origin);
    }

    // -------- Monta form body --------
    const params = new URLSearchParams();
    params.set('elementName', payload.elementName);
    params.set('languageCode', payload.languageCode || 'pt_BR');
    params.set('category', payload.category || 'UTILITY');
    params.set('templateType', payload.templateType || 'TEXT');
    params.set('vertical', payload.vertical || 'onboarding');
    params.set('content', payload.content);
    params.set('example', payload.example);
    params.set('enableSample', String(payload.enableSample ?? true));
    params.set('allowTemplateCategoryChange', String(payload.allowTemplateCategoryChange ?? true));
    if (payload.header) params.set('header', payload.header);
    if (payload.footer) params.set('footer', payload.footer);
    if (payload.exampleHeader) params.set('exampleHeader', payload.exampleHeader);
    if (payload.buttons) params.set('buttons', JSON.stringify(payload.buttons));

    // -------- POST Gupshup (tenta candidatos em ordem; para no primeiro 2xx) --------
    const attempts: Array<{ endpoint: string; status: number; raw: unknown }> = [];
    for (const endpoint of APP_ENDPOINT_CANDIDATES(appId)) {
      console.log(`[gupshup-template-create] POST ${endpoint} elementName=${payload.elementName}`);
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          apikey: apiKey,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params.toString(),
      });
      const respText = await resp.text();
      let respJson: unknown = null;
      try {
        respJson = JSON.parse(respText);
      } catch {
        // Gupshup nem sempre retorna JSON
      }
      attempts.push({ endpoint, status: resp.status, raw: respJson ?? respText.slice(0, 500) });

      if (resp.ok) {
        console.log(`[gupshup-template-create] ok em ${endpoint}:`, respText.slice(0, 500));
        return jsonResponse(
          {
            success: true,
            elementName: payload.elementName,
            endpoint,
            provider_raw: respJson ?? respText,
            attempts,
          },
          200,
          origin
        );
      }
      console.warn(`[gupshup-template-create] ${endpoint} → ${resp.status}`);
    }

    return jsonResponse(
      {
        error: 'Gupshup rejeitou o template em todos os endpoints da App API',
        code: 'GUPSHUP_ERROR',
        attempts,
        hint: 'Criação de template é oficialmente Partner API (partner.gupshup.io, Partner Token) ou dashboard.',
      },
      400,
      origin
    );
  } catch (err) {
    console.error('[gupshup-template-create] fatal:', err);
    return errorResponse(sanitizeError(err), 500, req.headers.get('origin'));
  }
});

// supabase/functions/contacts-export/index.ts
/**
 * POST /functions/v1/contacts-export
 * Enfileira job de export APENAS de contatos da org.
 *
 * Espelha export-org-data mas com escopo 'contacts':
 *   - valida JWT + role (owner/admin)
 *   - rate-limit 3/h/org
 *   - dedupe: se já existe job queued/processing pra esse kind+org, retorna existente
 *   - insere row em export_jobs_crmecoup com manifest_json: { kind: 'contacts', format }
 *   - worker lê manifest_json.kind para decidir o que exportar
 *
 * Body:   { org_id: string, format?: 'csv' | 'xlsx' }
 * 202:    { job_id, status, message }
 * 400:    { error: 'org_id is required' }
 * 401:    { error: 'Invalid or expired JWT' }
 * 403:    { error: '...' }
 * 429:    { error: 'Too many requests...' }
 * 500:    { error: <sanitized> }
 *
 * Ref: Fase 72-05 Plano 3
 */

import 'https://deno.land/x/xhr@0.1.0/mod.ts';
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { verifyJWT, checkOrgAccess } from '../_shared/auth.ts';
import { getCorsHeaders, handleCors, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { checkRateLimitPg, rateLimitExceededResponse } from '../_shared/rate-limit-pg.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';

// 3 exports de contatos por hora por org. Usa o limiter DB-backed (GLOBAL entre isolates),
// não o in-memory (per-isolate, contornável) — endpoint de exfiltração merece limite real.

serve(async (req) => {
  const origin = req.headers.get('origin');
  const corsHeaders = getCorsHeaders(origin);

  const preflight = handleCors(req);
  if (preflight) return preflight;

  if (req.method !== 'POST') {
    return errorResponse('Method not allowed', 405, origin);
  }

  try {
    // --- AUTH: JWT ---
    const auth = await verifyJWT(req);
    if (auth.error || !auth.supabaseAdmin) return errorResponse(auth.error, 401, origin);

    // --- BODY ---
    const body = await req.json().catch(() => ({}));
    const orgId = body.org_id;
    const format = body.format === 'xlsx' ? 'xlsx' : 'csv';

    if (!orgId) return errorResponse('org_id is required', 400, origin);

    // --- AUTH: membership na org ---
    const orgAccess = await checkOrgAccess(auth.supabaseAdmin, auth.user.id, orgId);
    if (orgAccess.error) return errorResponse(orgAccess.error, 403, origin);

    // --- AUTH: role = owner ou admin ---
    const role = orgAccess.membership?.role;
    if (role !== 'owner' && role !== 'admin') {
      return errorResponse(
        'Only owner or admin can request contacts export',
        403,
        origin
      );
    }

    // --- RATE LIMIT (por org, GLOBAL via rate-limit-pg) ---
    const rl = await checkRateLimitPg(auth.supabaseAdmin, orgId, 'contacts-export', { limit: 3, windowSeconds: 3600 });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl, corsHeaders);
    }

    // --- DEDUPE: verifica job contacts queued/processing do mesmo kind ---
    // Filtramos pelo manifest_json.kind='contacts' via contains
    const { data: pendingJobs } = await auth.supabaseAdmin
      .from('export_jobs_crmecoup')
      .select('id, status, created_at, manifest_json')
      .eq('org_id', orgId)
      .in('status', ['queued', 'processing'])
      .order('created_at', { ascending: false })
      .limit(10);

    // Encontrar job de contacts entre os pending
    const pendingContactsJob = (pendingJobs || []).find(
      (j: Record<string, unknown>) => (j.manifest_json as Record<string, unknown>)?.kind === 'contacts'
    );

    if (pendingContactsJob) {
      return jsonResponse(
        {
          job_id: pendingContactsJob.id,
          status: pendingContactsJob.status,
          message:
            'Export de contatos já em processamento. Aguarde a conclusão antes de solicitar outro.',
        },
        202,
        origin
      );
    }

    // --- ENFILEIRAR ---
    const manifest = { kind: 'contacts', format };

    const { data: job, error: insertError } = await auth.supabaseAdmin
      .from('export_jobs_crmecoup')
      .insert({
        org_id: orgId,
        requested_by: auth.user.id,
        status: 'queued',
        manifest_json: manifest,
      })
      .select('id, status')
      .single();

    if (insertError) {
      console.error('[contacts-export] insert error:', insertError);
      return errorResponse(sanitizeError(insertError), 500, origin);
    }

    console.log(
      `[contacts-export] job ${job.id} queued for org ${orgId} by user ${auth.user.id} (format=${format})`
    );

    return jsonResponse(
      {
        job_id: job.id,
        status: job.status,
        message:
          'Export de contatos enfileirado. Você será notificado quando estiver pronto (geralmente < 2 min).',
        format,
      },
      202,
      origin
    );
  } catch (e) {
    console.error('[contacts-export] unexpected:', e);
    return errorResponse(sanitizeError(e), 500, origin);
  }
});

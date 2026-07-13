// supabase/functions/export-org-data/index.ts
/**
 * POST /functions/v1/export-org-data
 * Enfileira job LGPD de export de dados da org (Art. 18 LGPD).
 *
 * Fluxo sincrono: valida JWT + role (owner/admin) + rate-limit,
 * insere row em `export_jobs_crmecoup` com status='queued' e retorna 202
 * com { job_id, status }. Worker (`export-org-data-worker`) processa
 * depois em background via cron.
 *
 * Body:   { org_id: string }
 * 202:    { job_id, status, message }
 * 400:    { error: 'org_id is required' | ... }
 * 401:    { error: 'Invalid or expired JWT' }
 * 403:    { error: 'not a member of this organization' | 'Only owner or admin can request data export' }
 * 429:    { error: 'Too many requests...' }  (3 requests / 1h / org, in-memory)
 * 500:    { error: <sanitized> }
 *
 * Dedupe: se ja existe job 'queued'|'processing' pra mesma org,
 * retorna o existente em vez de criar duplicata.
 *
 * Ref: WL-21-06 / RESEARCH 2.5 + 3.5
 */

import 'https://deno.land/x/xhr@0.1.0/mod.ts';
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { verifyJWT, checkOrgAccess } from '../_shared/auth.ts';
import { getCorsHeaders, handleCors, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { checkRateLimitPg, rateLimitExceededResponse } from '../_shared/rate-limit-pg.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';

// 3 export requests per hour per org. Usa o limiter DB-backed (GLOBAL entre isolates),
// não o in-memory (per-isolate, contornável) — export de dados é exfiltração-sensível.

serve(async (req) => {
  const origin = req.headers.get('origin');
  const corsHeaders = getCorsHeaders(origin);

  const preflight = handleCors(req);
  if (preflight) return preflight;

  if (req.method !== 'POST') {
    return errorResponse('Method not allowed', 405, origin);
  }

  try {
    // --- AUTH: JWT valido ---
    const auth = await verifyJWT(req);
    if (auth.error || !auth.supabaseAdmin) return errorResponse(auth.error, 401, origin);

    // --- BODY ---
    const body = await req.json().catch(() => ({}));
    const orgId = body.org_id;
    if (!orgId) return errorResponse('org_id is required', 400, origin);

    // --- AUTH: membership na org ---
    const orgAccess = await checkOrgAccess(auth.supabaseAdmin, auth.user.id, orgId);
    if (orgAccess.error) return errorResponse(orgAccess.error, 403, origin);

    // --- AUTH: role = owner ou admin ---
    const role = orgAccess.membership?.role;
    if (role !== 'owner' && role !== 'admin') {
      return errorResponse(
        'Only owner or admin can request data export',
        403,
        origin
      );
    }

    // --- RATE LIMIT (por org, GLOBAL via rate-limit-pg) ---
    const rl = await checkRateLimitPg(auth.supabaseAdmin, orgId, 'export-org-data', { limit: 3, windowSeconds: 3600 });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl, corsHeaders);
    }

    // --- DEDUPE: se ja existe job em queued/processing, retorna-lo ---
    const { data: pending } = await auth.supabaseAdmin
      .from('export_jobs_crmecoup')
      .select('id, status, created_at')
      .eq('org_id', orgId)
      .in('status', ['queued', 'processing'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (pending) {
      return jsonResponse(
        {
          job_id: pending.id,
          status: pending.status,
          message: 'Export ja em processamento. Aguarde a conclusao antes de solicitar outro.',
        },
        202,
        origin
      );
    }

    // --- ENFILEIRAR ---
    const { data: job, error: insertError } = await auth.supabaseAdmin
      .from('export_jobs_crmecoup')
      .insert({
        org_id: orgId,
        requested_by: auth.user.id,
        status: 'queued',
      })
      .select('id, status')
      .single();

    if (insertError) {
      console.error('[export-org-data] insert error:', insertError);
      return errorResponse(sanitizeError(insertError), 500, origin);
    }

    console.log(`[export-org-data] job ${job.id} queued for org ${orgId} by user ${auth.user.id}`);

    return jsonResponse(
      {
        job_id: job.id,
        status: job.status,
        message: 'Export enfileirado. Voce sera notificado quando estiver pronto (geralmente < 2 min).',
      },
      202,
      origin
    );
  } catch (e) {
    console.error('[export-org-data] unexpected:', e);
    return errorResponse(sanitizeError(e), 500, origin);
  }
});

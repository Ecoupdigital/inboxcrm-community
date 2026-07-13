// supabase/functions/resend-webhook/index.ts
// ============================================================================
// Fase 23 (Plano 23-08): Resend webhook receiver
// ============================================================================
// Processa email.bounced (hard) e email.complained.
// Ao receber, busca a org pelo email do destinatario (via auth.users +
// memberships_crmecoup role IN ('owner','reseller_admin')) e seta
// organizations_crmecoup.email_invalid = true. Monitoring-only: NAO suspende
// a conta automaticamente — flag para manual review do super_admin.
//
// Svix signature verification (spec https://docs.svix.com/receiving/verifying-payloads/how-manual):
//   secret = base64_decode(RESEND_WEBHOOK_SECRET.substring('whsec_'.length))
//   signed_content = svix_id + '.' + svix_timestamp + '.' + body
//   expected = base64(HMAC-SHA256(secret, signed_content))
//   header format: 'v1,<sig1> v1,<sig2> ...' (space-delimited)
//   compare constant-time
//   reject if |now - svix_timestamp| > 5 min (timestamp skew)
//
// verify_jwt = false (configurado em supabase/config.toml)
// ============================================================================

import 'https://deno.land/x/xhr@0.1.0/mod.ts';
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { handleCors, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';

const MAX_TIMESTAMP_SKEW_SECONDS = 300; // 5 min

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

function b64decode(s: string): Uint8Array {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
function b64encode(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

async function verifySvixSignature(
  secretWithPrefix: string,
  id: string,
  timestamp: string,
  body: string,
  signatureHeader: string,
): Promise<boolean> {
  const secret = secretWithPrefix.startsWith('whsec_')
    ? secretWithPrefix.slice('whsec_'.length)
    : secretWithPrefix;

  let keyBytes: Uint8Array;
  try {
    keyBytes = b64decode(secret);
  } catch {
    console.error('[resend-webhook] RESEND_WEBHOOK_SECRET not valid base64');
    return false;
  }

  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes as BufferSource,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signedContent = `${id}.${timestamp}.${body}`;
  const sig = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signedContent)),
  );
  const expectedB64 = b64encode(sig);
  const expectedBytes = b64decode(expectedB64);

  // header format: 'v1,sig1 v1,sig2 ...'
  const entries = signatureHeader.split(/\s+/).map((s) => s.trim()).filter(Boolean);
  for (const entry of entries) {
    const idx = entry.indexOf(',');
    if (idx < 0) continue;
    const version = entry.slice(0, idx);
    const value = entry.slice(idx + 1);
    if (version !== 'v1' || !value) continue;
    try {
      const provided = b64decode(value);
      if (timingSafeEqualBytes(provided, expectedBytes)) return true;
    } catch {
      // ignore malformed entry
    }
  }
  return false;
}

interface ResendEventPayload {
  type?: string;
  data?: Record<string, unknown>;
}

serve(async (req) => {
  const origin = req.headers.get('origin');
  const preflight = handleCors(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405, origin);

  try {
    const secret = Deno.env.get('RESEND_WEBHOOK_SECRET');
    if (!secret) {
      console.error('[resend-webhook] RESEND_WEBHOOK_SECRET missing');
      return errorResponse('Server misconfigured', 500, origin);
    }

    const svixId = req.headers.get('svix-id') || '';
    const svixTs = req.headers.get('svix-timestamp') || '';
    const svixSig = req.headers.get('svix-signature') || '';
    if (!svixId || !svixTs || !svixSig) {
      return errorResponse('Missing svix headers', 401, origin);
    }

    // Timestamp skew check (reject replay attacks)
    const now = Math.floor(Date.now() / 1000);
    const ts = parseInt(svixTs, 10);
    if (Number.isNaN(ts) || Math.abs(now - ts) > MAX_TIMESTAMP_SKEW_SECONDS) {
      console.warn(
        `[resend-webhook] timestamp skew too large (now=${now} ts=${ts} delta=${now - ts}s)`,
      );
      return errorResponse('Timestamp too old or future', 401, origin);
    }

    const body = await req.text();
    const valid = await verifySvixSignature(secret, svixId, svixTs, body, svixSig);
    if (!valid) {
      console.warn('[resend-webhook] invalid signature');
      return errorResponse('Invalid signature', 401, origin);
    }

    let payload: ResendEventPayload = {};
    try {
      payload = JSON.parse(body);
    } catch {
      return errorResponse('Invalid JSON', 400, origin);
    }

    const eventType = payload.type || '';
    const data = (payload.data || {}) as Record<string, unknown>;

    // Apenas tratamos bounced (hard) e complained
    const bounceType = (data as { bounce_type?: string }).bounce_type;
    const isHardBounce = eventType === 'email.bounced' && bounceType === 'hard';
    const isComplained = eventType === 'email.complained';

    if (!isHardBounce && !isComplained) {
      return jsonResponse(
        {
          ok: true,
          ignored: true,
          reason: `${eventType || 'unknown'} not actionable`,
        },
        200,
        origin,
      );
    }

    // Extract recipients. Resend payload pode ter data.to como array OU string.
    const rawTo = (data as { to?: unknown }).to;
    const recipients: string[] = Array.isArray(rawTo)
      ? (rawTo.filter((x) => typeof x === 'string') as string[])
      : typeof rawTo === 'string'
        ? [rawTo]
        : [];

    if (recipients.length === 0) {
      return jsonResponse(
        { ok: true, ignored: true, reason: 'no recipients in payload' },
        200,
        origin,
      );
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !serviceRoleKey) {
      console.error('[resend-webhook] Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
      return errorResponse('Server misconfigured', 500, origin);
    }
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });

    // Para cada recipient: achar user -> achar orgs com role owner|reseller_admin
    // -> flag organizations_crmecoup.email_invalid = true
    const flaggedOrgs: string[] = [];
    for (const email of recipients) {
      const target = email.toLowerCase();

      // listUsers nao suporta filter direto; pega primeira pagina (1000) e procura.
      // Para volumes maiores, alternativa seria query direta em auth.users via service_role.
      const { data: usersResult } = await admin.auth.admin.listUsers({
        page: 1,
        perPage: 1000,
      });
      const u = usersResult?.users?.find(
        (x) => (x.email || '').toLowerCase() === target,
      );
      if (!u) {
        console.log(`[resend-webhook] no user matches email ${target} — skipping`);
        continue;
      }

      const { data: memberships, error: membErr } = await admin
        .from('memberships_crmecoup')
        .select('org_id, role')
        .eq('user_id', u.id)
        .in('role', ['owner', 'reseller_admin']);
      if (membErr) {
        console.error('[resend-webhook] membership lookup failed', membErr);
        continue;
      }

      for (const m of (memberships || []) as Array<{ org_id: string }>) {
        const { error: updErr } = await admin
          .from('organizations_crmecoup')
          .update({ email_invalid: true })
          .eq('id', m.org_id);
        if (!updErr) {
          flaggedOrgs.push(m.org_id);
        } else {
          console.error(
            `[resend-webhook] failed to flag org ${m.org_id}:`,
            updErr.message,
          );
        }
      }
    }

    console.log(
      `[resend-webhook] ${eventType} flagged ${flaggedOrgs.length} orgs (recipients=${recipients.length})`,
    );
    return jsonResponse(
      { ok: true, event: eventType, flagged_orgs: flaggedOrgs },
      200,
      origin,
    );
  } catch (e) {
    console.error('[resend-webhook] handler error', e);
    return errorResponse(sanitizeError(e), 500, origin);
  }
});

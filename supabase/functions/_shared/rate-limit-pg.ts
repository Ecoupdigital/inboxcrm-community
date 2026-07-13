// supabase/functions/_shared/rate-limit-pg.ts
/**
 * Rate limiter persistente via Postgres.
 *
 * Complementa o rate-limiter.ts in-memory em Edge Functions publicas.
 * Chama a stored function `check_rate_limit(org_id, endpoint, limit, window_seconds)`
 * que faz UPSERT atomico no rate_limit_counters_crmecoup.
 *
 * Usar APOS verifyJWT + checkOrgAccess (precisa de orgId valido).
 *
 * Exemplo:
 *   const rl = await checkRateLimitPg(auth.supabaseAdmin, orgId, 'ai-chat-completion', { limit: 120 });
 *   if (!rl.allowed) {
 *     return rateLimitExceededResponse(rl, corsHeaders);
 *   }
 *
 * Ref: RESEARCH 2.3 / Phase 21 WL-21-05
 */

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: Date;
  retryAfter: number;
  headers: Record<string, string>;
}

export interface RateLimitConfig {
  /** Limite por janela */
  limit: number;
  /** Janela em segundos (default 60) */
  windowSeconds?: number;
  /** Se true e falhar (DB indisponivel), permite o request. Default true (fail-open em erro de infra). */
  failOpen?: boolean;
}

/**
 * Verificar rate limit para (orgId, endpoint).
 * Retorna { allowed, remaining, resetAt, retryAfter, headers }.
 */
export async function checkRateLimitPg(
  supabaseAdmin: SupabaseClient,
  orgId: string,
  endpoint: string,
  config: RateLimitConfig
): Promise<RateLimitResult> {
  const windowSeconds = config.windowSeconds ?? 60;
  const failOpen = config.failOpen ?? true;

  try {
    const { data, error } = await supabaseAdmin.rpc('check_rate_limit', {
      p_org_id: orgId,
      p_endpoint: endpoint,
      p_limit: config.limit,
      p_window_seconds: windowSeconds,
    });

    if (error) {
      console.error('[rate-limit-pg] RPC error:', error);
      if (failOpen) {
        return buildAllowed(config.limit, config.limit - 1, new Date(Date.now() + windowSeconds * 1000));
      }
      throw new Error(`check_rate_limit failed: ${error.message}`);
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row) {
      console.error('[rate-limit-pg] empty response from RPC');
      if (failOpen) {
        return buildAllowed(config.limit, config.limit - 1, new Date(Date.now() + windowSeconds * 1000));
      }
      throw new Error('check_rate_limit returned no rows');
    }

    const allowed = Boolean(row.allowed);
    const remaining = Number(row.remaining);
    const resetAt = new Date(row.reset_at);

    return allowed
      ? buildAllowed(config.limit, remaining, resetAt)
      : buildDenied(config.limit, resetAt);
  } catch (e) {
    console.error('[rate-limit-pg] unexpected error:', e);
    if (failOpen) {
      return buildAllowed(config.limit, config.limit - 1, new Date(Date.now() + windowSeconds * 1000));
    }
    throw e;
  }
}

function buildAllowed(limit: number, remaining: number, resetAt: Date): RateLimitResult {
  const retryAfter = Math.max(0, Math.ceil((resetAt.getTime() - Date.now()) / 1000));
  return {
    allowed: true,
    remaining,
    resetAt,
    retryAfter,
    headers: {
      'X-RateLimit-Limit': String(limit),
      'X-RateLimit-Remaining': String(remaining),
      'X-RateLimit-Reset': String(Math.ceil(resetAt.getTime() / 1000)),
    },
  };
}

function buildDenied(limit: number, resetAt: Date): RateLimitResult {
  const retryAfter = Math.max(1, Math.ceil((resetAt.getTime() - Date.now()) / 1000));
  return {
    allowed: false,
    remaining: 0,
    resetAt,
    retryAfter,
    headers: {
      'X-RateLimit-Limit': String(limit),
      'X-RateLimit-Remaining': '0',
      'X-RateLimit-Reset': String(Math.ceil(resetAt.getTime() / 1000)),
      'Retry-After': String(retryAfter),
    },
  };
}

/**
 * Helper: response 429 padronizado.
 */
export function rateLimitExceededResponse(
  rl: RateLimitResult,
  corsHeaders: Record<string, string>
): Response {
  return new Response(
    JSON.stringify({
      error: 'Too many requests. Please retry later.',
      retry_after_seconds: rl.retryAfter,
    }),
    {
      status: 429,
      headers: {
        ...corsHeaders,
        ...rl.headers,
        'Content-Type': 'application/json',
      },
    }
  );
}

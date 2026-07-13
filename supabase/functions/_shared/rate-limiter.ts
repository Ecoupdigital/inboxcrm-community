/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
/**
 * In-memory Rate Limiter for Supabase Edge Functions (Deno).
 *
 * Uses a sliding window counter stored in a Map.
 * Rate limiting is per-isolate (not global across instances).
 * This provides burst protection — for precise global limits, use external store.
 *
 * Usage:
 *   const limiter = createRateLimiter({ windowMs: 60_000, maxRequests: 20 });
 *   const result = limiter.check('org_abc123');
 *   if (!result.allowed) {
 *     return new Response('Too Many Requests', { status: 429, headers: result.headers });
 *   }
 */

interface RateLimiterConfig {
  /** Time window in milliseconds (e.g., 60_000 for 1 minute) */
  windowMs: number;
  /** Max requests per key per window */
  maxRequests: number;
}

interface RateLimitEntry {
  count: number;
  windowStart: number;
}

interface RateLimitResult {
  allowed: boolean;
  /** Remaining requests in current window */
  remaining: number;
  /** Timestamp (ms) when the window resets */
  resetAt: number;
  /** Headers to include in the response */
  headers: Record<string, string>;
}

export function createRateLimiter(config: RateLimiterConfig) {
  const store = new Map<string, RateLimitEntry>();

  // Periodic cleanup: remove expired entries every 5 minutes
  // to prevent memory leaks from accumulated keys
  const CLEANUP_INTERVAL = 5 * 60 * 1000;
  let lastCleanup = Date.now();

  function cleanup() {
    const now = Date.now();
    if (now - lastCleanup < CLEANUP_INTERVAL) return;
    lastCleanup = now;

    for (const [key, entry] of store.entries()) {
      if (now - entry.windowStart > config.windowMs * 2) {
        store.delete(key);
      }
    }
  }

  return {
    check(key: string): RateLimitResult {
      cleanup();

      const now = Date.now();
      const entry = store.get(key);

      if (!entry || now - entry.windowStart >= config.windowMs) {
        // New window
        store.set(key, { count: 1, windowStart: now });
        const resetAt = now + config.windowMs;
        return {
          allowed: true,
          remaining: config.maxRequests - 1,
          resetAt,
          headers: rateLimitHeaders(config.maxRequests, config.maxRequests - 1, resetAt),
        };
      }

      // Existing window
      entry.count += 1;
      const resetAt = entry.windowStart + config.windowMs;
      const remaining = Math.max(0, config.maxRequests - entry.count);

      if (entry.count > config.maxRequests) {
        return {
          allowed: false,
          remaining: 0,
          resetAt,
          headers: rateLimitHeaders(config.maxRequests, 0, resetAt),
        };
      }

      return {
        allowed: true,
        remaining,
        resetAt,
        headers: rateLimitHeaders(config.maxRequests, remaining, resetAt),
      };
    },

    /** For testing: reset all entries */
    reset() {
      store.clear();
    },
  };
}

function rateLimitHeaders(limit: number, remaining: number, resetAt: number): Record<string, string> {
  return {
    'X-RateLimit-Limit': String(limit),
    'X-RateLimit-Remaining': String(remaining),
    'X-RateLimit-Reset': String(Math.ceil(resetAt / 1000)),
    'Retry-After': String(Math.ceil((resetAt - Date.now()) / 1000)),
  };
}

/**
 * Extract client IP from request headers.
 * Supabase Edge Functions set various forwarding headers.
 */
export function getClientIp(req: Request): string {
  return (
    req.headers.get('x-real-ip') ||
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('cf-connecting-ip') ||
    'unknown'
  );
}

/**
 * Extract org_id from request body (for AI endpoints).
 * Falls back to 'unknown_org' if not found.
 */
export async function getOrgKey(req: Request): Promise<{ orgId: string; body: any }> {
  const body = await req.json();
  const orgId = body.org_id || body.orgId || 'unknown_org';
  return { orgId, body };
}

/**
 * Helper: generate a 429 Too Many Requests response.
 */
export function tooManyRequestsResponse(
  result: RateLimitResult,
  corsHeaders: Record<string, string>
): Response {
  return new Response(
    JSON.stringify({
      error: 'Too many requests. Please retry later.',
      retry_after_seconds: Math.ceil((result.resetAt - Date.now()) / 1000),
    }),
    {
      status: 429,
      headers: {
        ...corsHeaders,
        ...result.headers,
        'Content-Type': 'application/json',
      },
    }
  );
}

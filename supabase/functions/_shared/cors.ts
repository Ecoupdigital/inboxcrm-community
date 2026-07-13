/**
 * Shared CORS headers for all Edge Functions.
 *
 * ALLOWED_ORIGINS controls which domains can call the API from browsers.
 * - Precedencia: CORS_ALLOWED_ORIGINS (secret) > lista default (que inclui
 *   o SUPABASE_URL da propria instancia + domain dev/prod conhecidos).
 * - Instancias standalone nao precisam configurar nada aqui: SUPABASE_URL
 *   e autoinjetado pelo Supabase em toda edge function. Para dominios
 *   custom do frontend, setar o secret CORS_ALLOWED_ORIGINS (ver INSTALL.md).
 * - Webhooks (uazapi, instagram, automation) are server-to-server and don't need CORS,
 *   but we keep it for consistency and the preflight handler.
 */

// SUPABASE_URL e autoinjetado pelo Supabase em toda edge function.
// Fallback literal cobre ambientes de teste local sem env (ex: deno test).
const DEFAULT_ORIGIN =
  Deno.env.get('SUPABASE_URL') ?? 'https://YOUR_PROJECT_REF.supabase.co';

function getAllowedOrigins(): string[] {
  // Defaults sempre presentes; CORS_ALLOWED_ORIGINS ADICIONA (nao substitui).
  // Substituir quebrava instancias com secret parcial (ex: so localhost) e
  // bloqueava o dominio real do frontend (your-instance.example.com).
  const defaults = [
    DEFAULT_ORIGIN,
    'https://inbox-deal-flow.vercel.app',  // Vercel deployment
    'https://app.inboxdealflow.com',       // Production custom domain (legacy)
    'https://inboxcrm.com.br',             // Production custom domain (Fase 23)
    'https://www.inboxcrm.com.br',         // Production www variant (Fase 23)
    'https://app.ecoupdigital.com.br',     // Staging/alternate domain
    'https://your-instance.example.com',          // Instancia B2B ExampleCorp (Fase 105)
    'http://localhost:5173',
    'http://localhost:5174',
    'http://localhost:5175',
    'http://localhost:5176',
    'http://localhost:3000',
    'http://localhost:4173',               // vite preview default (smoke-test/CI)
    'http://localhost:8080',               // Vite default
    'http://localhost:8081',
    'http://localhost:8082',
    'http://localhost:8083',               // Vite fallback ports (Fase 23 gap fix)
    'http://localhost:8084',
    'http://localhost:8085',
    // 127.0.0.1 NAO e 'localhost' para CORS: mesmo host, origins diferentes (fase 66 bug 13).
    // Ambiente de auditoria/E2E roda em http://127.0.0.1:8080 (VIS-ADMIN-01).
    'http://127.0.0.1:5173',
    'http://127.0.0.1:5174',
    'http://127.0.0.1:5175',
    'http://127.0.0.1:5176',
    'http://127.0.0.1:3000',
    'http://127.0.0.1:4173',               // vite preview default (smoke-test/CI)
    'http://127.0.0.1:8080',
    'http://127.0.0.1:8081',
    'http://127.0.0.1:8082',
    'http://127.0.0.1:8083',
    'http://127.0.0.1:8084',
    'http://127.0.0.1:8085',
  ];
  const envOrigins = Deno.env.get('CORS_ALLOWED_ORIGINS');
  if (!envOrigins) return defaults;
  const extra = envOrigins.split(',').map(o => o.trim()).filter(Boolean);
  return [...new Set([...defaults, ...extra])];
}

/**
 * Returns CORS headers with the correct Access-Control-Allow-Origin.
 * If the request origin is in the allowed list, reflects it back.
 * Otherwise, returns the first allowed origin (restrictive default).
 */
export function getCorsHeaders(requestOrigin?: string | null): Record<string, string> {
  const allowed = getAllowedOrigins();
  const origin = requestOrigin && allowed.includes(requestOrigin)
    ? requestOrigin
    : allowed[0];

  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-hub-signature-256',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Vary': 'Origin',
  };
}

/**
 * Legacy constant for backward compatibility during migration.
 * Prefer getCorsHeaders(req.headers.get('origin')) for proper origin reflection.
 */
export const corsHeaders = getCorsHeaders();

/**
 * Handle CORS preflight request.
 * Usage: if (handleCors(req)) return handleCors(req);
 * Returns Response for OPTIONS, null otherwise.
 */
export function handleCors(req: Request): Response | null {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: getCorsHeaders(req.headers.get('origin')) });
  }
  return null;
}

/**
 * Create a JSON error response with CORS headers.
 */
export function errorResponse(message: string, status: number, requestOrigin?: string | null): Response {
  return new Response(
    JSON.stringify({ error: message }),
    {
      status,
      headers: { ...getCorsHeaders(requestOrigin), 'Content-Type': 'application/json' },
    }
  );
}

/**
 * Create a JSON success response with CORS headers.
 */
export function jsonResponse(data: unknown, status = 200, requestOrigin?: string | null): Response {
  return new Response(
    JSON.stringify(data),
    {
      status,
      headers: { ...getCorsHeaders(requestOrigin), 'Content-Type': 'application/json' },
    }
  );
}

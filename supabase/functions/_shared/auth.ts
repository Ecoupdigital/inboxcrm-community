/**
 * Shared authentication middleware for Supabase Edge Functions.
 *
 * Usage patterns:
 *
 * 1. Public endpoint (user-facing, requires JWT):
 *    const auth = await verifyJWT(req);
 *    if (auth.error) return errorResponse(auth.error, 401);
 *    const orgAccess = await checkOrgAccess(auth.supabaseAdmin, auth.user.id, orgId);
 *    if (orgAccess.error) return errorResponse(orgAccess.error, 403);
 *
 * 2. Internal endpoint (cron/worker, requires CRON_SECRET):
 *    const cronAuth = requireCronSecret(req);
 *    if (cronAuth.error) return errorResponse(cronAuth.error, 401);
 *
 * 3. Hybrid endpoint (accepts JWT or CRON_SECRET):
 *    const auth = await verifyJWTOrCron(req);
 *    if (auth.error) return errorResponse(auth.error, 401);
 */

import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

// =====================================================
// TYPES
// =====================================================

export interface AuthUser {
  id: string;
  email?: string;
  role?: string;
  app_metadata?: Record<string, unknown>;
  user_metadata?: Record<string, unknown>;
}

export interface AuthResult {
  user: AuthUser;
  error: null;
  supabase: SupabaseClient;  // Client authenticated as the user (for RLS)
  supabaseAdmin: SupabaseClient;  // Service role client (bypasses RLS)
}

export interface AuthError {
  user: null;
  error: string;
  supabase: null;
  supabaseAdmin: null;
  // `source` so existe nos resultados de sucesso da union de verifyJWTOrCron.
  // Declarado aqui como opcional-undefined para que `auth.source` (lido apos o
  // guard `if (auth.error) return`) seja type-valido em toda a union sem cast.
  // O guard de truthiness nao elimina AuthError (error: string inclui ''),
  // mas em runtime os call sites sempre retornam no erro antes de ler source.
  source?: undefined;
}

export interface CronAuthResult {
  error: null;
  supabaseAdmin: SupabaseClient;
}

export interface CronAuthError {
  error: string;
  supabaseAdmin: null;
}

export interface OrgAccessResult {
  error: null;
  membership: { role: string; org_id: string };
}

export interface OrgAccessError {
  error: string;
  membership: null;
}

// =====================================================
// JWT VERIFICATION
// =====================================================

/**
 * Verify JWT from Authorization header and return authenticated user.
 * Creates two Supabase clients:
 *   - supabase: authenticated as the user (respects RLS)
 *   - supabaseAdmin: service role (bypasses RLS, for admin operations)
 *
 * FAIL-CLOSED: Returns error if no valid JWT present.
 */
export async function verifyJWT(req: Request): Promise<AuthResult | AuthError> {
  const authHeader = req.headers.get('Authorization');

  if (!authHeader) {
    return { user: null, error: 'Missing Authorization header', supabase: null, supabaseAdmin: null };
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !serviceRoleKey) {
    return { user: null, error: 'Server misconfigured: missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY', supabase: null, supabaseAdmin: null };
  }

  // Create user-context client (respects RLS)
  const supabase = createClient(supabaseUrl, supabaseAnonKey || serviceRoleKey, {
    global: {
      headers: { Authorization: authHeader },
    },
    auth: { persistSession: false },
  });

  // Verify the JWT and get user
  const { data: { user }, error: userError } = await supabase.auth.getUser();

  if (userError || !user) {
    return {
      user: null,
      error: `Invalid or expired JWT: ${userError?.message || 'no user'}`,
      supabase: null,
      supabaseAdmin: null
    };
  }

  // Create admin client (bypasses RLS)
  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  return {
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      app_metadata: user.app_metadata,
      user_metadata: user.user_metadata,
    },
    error: null,
    supabase,
    supabaseAdmin,
  };
}

// =====================================================
// ORG ACCESS CHECK
// =====================================================

/**
 * Check if user has an active membership in the specified organization.
 * Must be called AFTER verifyJWT succeeds.
 *
 * FAIL-CLOSED: Returns error if membership not found.
 */
export async function checkOrgAccess(
  supabaseAdmin: SupabaseClient,
  userId: string,
  orgId: string
): Promise<OrgAccessResult | OrgAccessError> {
  if (!orgId) {
    return { error: 'org_id is required', membership: null };
  }

  const { data: membership, error: memberError } = await supabaseAdmin
    .from('memberships_crmecoup')
    .select('role, org_id')
    .eq('user_id', userId)
    .eq('org_id', orgId)
    .maybeSingle();

  if (memberError) {
    return { error: `Membership check failed: ${memberError.message}`, membership: null };
  }

  if (!membership) {
    // Check if user is super admin — they can access any org
    const { data: superAdmin } = await supabaseAdmin
      .from('super_admins_crmecoup')
      .select('id')
      .eq('user_id', userId)
      .eq('is_active', true)
      .maybeSingle();

    if (superAdmin) {
      // Return virtual owner membership for super admins
      return { error: null, membership: { role: 'owner', org_id: orgId } };
    }

    return { error: 'Access denied: not a member of this organization', membership: null };
  }

  return { error: null, membership };
}

// =====================================================
// CRON SECRET VERIFICATION
// =====================================================

/**
 * Verify CRON_SECRET for internal endpoints (cron jobs, workers).
 *
 * FAIL-CLOSED:
 *   - If CRON_SECRET env var is NOT set -> DENY (prevents misconfigured deploys)
 *   - If CRON_SECRET is set but header doesn't match -> DENY
 *   - Only allows access if both are set AND match
 */
export function requireCronSecret(req: Request): CronAuthResult | CronAuthError {
  const cronSecret = Deno.env.get('CRON_SECRET');

  // FAIL-CLOSED: If CRON_SECRET is not configured, deny all access
  if (!cronSecret) {
    return { error: 'Server misconfigured: CRON_SECRET not set', supabaseAdmin: null };
  }

  const providedSecret = req.headers.get('x-cron-secret');

  if (!providedSecret || providedSecret !== cronSecret) {
    return { error: 'Unauthorized: invalid or missing cron secret', supabaseAdmin: null };
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !serviceRoleKey) {
    return { error: 'Server misconfigured: missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY', supabaseAdmin: null };
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  return { error: null, supabaseAdmin };
}

// =====================================================
// HYBRID AUTH (JWT or CRON_SECRET or service role JWT)
// =====================================================

/**
 * Decode JWT payload (base64url) without verifying signature.
 * Used to peek at claims (e.g. role) before deciding auth path.
 */
function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    // base64url -> base64 (replace + add padding)
    let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4 !== 0) b64 += '=';
    return JSON.parse(atob(b64));
  } catch {
    return null;
  }
}

/**
 * Accept either user JWT, service role JWT (internal), or CRON_SECRET (internal).
 * Useful for endpoints that can be called by users AND by other edge functions
 * via supabase.functions.invoke() (which sends service role JWT).
 *
 * Priority: user JWT → service role JWT → CRON_SECRET.
 * FAIL-CLOSED: Denies if none is valid.
 *
 * Service role auth: token must EQUAL Deno.env.get('SUPABASE_SERVICE_ROLE_KEY').
 * This makes forgery impossible (matches our secret bytes exactly).
 */
export async function verifyJWTOrCron(
  req: Request
): Promise<
  | (AuthResult & { source: 'jwt' })
  | (CronAuthResult & { source: 'cron'; user: null })
  | (CronAuthResult & { source: 'service_role'; user: null })
  | AuthError
> {
  const authHeader = req.headers.get('Authorization');

  if (authHeader) {
    const token = authHeader.replace(/^Bearer\s+/i, '');
    const payload = decodeJwtPayload(token);

    // Path 1: Service role JWT (internal call from another edge function or DB function)
    if (payload?.role === 'service_role') {
      const expectedKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
      if (expectedKey && token === expectedKey) {
        const supabaseUrl = Deno.env.get('SUPABASE_URL');
        if (!supabaseUrl) {
          return { user: null, error: 'Server misconfigured: missing SUPABASE_URL', supabase: null, supabaseAdmin: null };
        }
        const supabaseAdmin = createClient(supabaseUrl, expectedKey, {
          auth: { persistSession: false },
        });
        return { error: null, supabaseAdmin, source: 'service_role', user: null } as CronAuthResult & { source: 'service_role'; user: null };
      }
      // Has role:service_role claim but doesn't match our key — reject (forged or wrong key)
    }

    // Path 2: User JWT (only if NOT a service_role token, to avoid getUser() failing on it)
    if (!payload || payload.role !== 'service_role') {
      const jwtResult = await verifyJWT(req);
      if (!jwtResult.error) {
        return { ...jwtResult, source: 'jwt' } as AuthResult & { source: 'jwt' };
      }
    }
  }

  // Path 3: CRON_SECRET
  const cronResult = requireCronSecret(req);
  if (!cronResult.error) {
    return { ...cronResult, source: 'cron', user: null } as CronAuthResult & { source: 'cron'; user: null };
  }

  return {
    user: null,
    error: 'Unauthorized: valid JWT or CRON_SECRET required',
    supabase: null,
    supabaseAdmin: null
  };
}

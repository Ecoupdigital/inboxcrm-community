import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { verifyJWTOrCron, checkOrgAccess } from '../_shared/auth.ts';
import { getCorsHeaders, handleCors, errorResponse } from '../_shared/cors.ts';
import { encryptApiKey } from '../_shared/crypto.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { checkRateLimitPg, rateLimitExceededResponse } from '../_shared/rate-limit-pg.ts';

interface SaveAIConfigRequest {
  org_id: string;
  provider: 'openai' | 'claude' | 'gemini';
  api_key: string;
  model_name: string;
  default_temperature?: number;
  default_max_tokens?: number;
  embedding_model?: string; // only for openai: text-embedding-3-small | text-embedding-3-large | text-embedding-ada-002
}

const VALID_PROVIDERS = ['openai', 'claude', 'gemini'] as const;

serve(async (req) => {
  const origin = req.headers.get('origin');
  const corsH = getCorsHeaders(origin);

  // CORS preflight
  const preflight = handleCors(req);
  if (preflight) return preflight;

  // POST only
  if (req.method !== 'POST') {
    return new Response(
      JSON.stringify({ error: 'Method not allowed. Use POST.' }),
      {
        status: 405,
        headers: { ...corsH, 'Content-Type': 'application/json', 'Allow': 'POST, OPTIONS' },
      }
    );
  }

  try {
    // Auth
    const auth = await verifyJWTOrCron(req);
    if (auth.error || !auth.supabaseAdmin) {
      return errorResponse(auth.error, 401, origin);
    }

    // Parse body
    const body: SaveAIConfigRequest = await req.json();
    const { org_id, provider, api_key, model_name, default_temperature, default_max_tokens, embedding_model } = body;

    // Validate required fields
    if (!org_id || !provider || !api_key || !model_name) {
      return errorResponse('Missing required fields: org_id, provider, api_key, model_name', 400, origin);
    }

    // Validate provider enum
    if (!VALID_PROVIDERS.includes(provider as typeof VALID_PROVIDERS[number])) {
      return errorResponse(`Invalid provider. Must be one of: ${VALID_PROVIDERS.join(', ')}`, 400, origin);
    }

    // Org access check (only for user JWT, not service role/cron)
    if (auth.user) {
      const orgAccess = await checkOrgAccess(auth.supabaseAdmin, auth.user.id, org_id);
      if (orgAccess.error) {
        return errorResponse(orgAccess.error, 403, origin);
      }
    }

    // Rate limit
    const rl = await checkRateLimitPg(auth.supabaseAdmin, org_id, 'save-ai-config', { limit: 10, windowSeconds: 60 });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl, corsH);
    }

    // Validate API key format per provider
    if (provider === 'openai') {
      if (!api_key.startsWith('sk-') || api_key.length < 20) {
        return errorResponse('Invalid API key format for provider: OpenAI keys must start with sk- and be at least 20 characters', 400, origin);
      }
    } else if (provider === 'claude') {
      if (api_key.length < 20) {
        return errorResponse('Invalid API key format for provider: Claude keys must be at least 20 characters', 400, origin);
      }
    } else if (provider === 'gemini') {
      if (api_key.length < 20) {
        return errorResponse('Invalid API key format for provider: Gemini keys must be at least 20 characters', 400, origin);
      }
    }

    // Encrypt the key server-side
    const encrypted = await encryptApiKey(api_key);

    // Clamp temperature: 0 to 2
    const clampedTemp = Math.min(Math.max(Number(default_temperature ?? 0.7), 0), 2);

    // Clamp max_tokens: >= 1
    const clampedMaxTokens = Math.max(Math.floor(Number(default_max_tokens ?? 1000)), 1);

    // Validate embedding_model if provided
    const VALID_EMBEDDING_MODELS = ['text-embedding-3-small', 'text-embedding-3-large', 'text-embedding-ada-002'];
    const resolvedEmbeddingModel = provider === 'openai' && embedding_model && VALID_EMBEDDING_MODELS.includes(embedding_model)
      ? embedding_model
      : null;

    // Upsert into DB (update if provider already exists for this org)
    const { data, error } = await auth.supabaseAdmin
      .from('ai_configurations_crmecoup')
      .upsert({
        org_id,
        provider,
        api_key_encrypted: encrypted,
        model_name,
        embedding_model: resolvedEmbeddingModel,
        default_temperature: clampedTemp,
        default_max_tokens: clampedMaxTokens,
        is_active: true,
        is_key_encrypted: true,
      }, { onConflict: 'org_id,provider' })
      .select('id, provider, model_name, embedding_model, is_active, is_key_encrypted, created_at')
      .single();

    if (error) {
      console.error('[save-ai-config] DB upsert error:', error);
      return errorResponse(sanitizeError(error), 500, origin);
    }

    return new Response(
      JSON.stringify({ success: true, config: data }),
      {
        status: 201,
        headers: { ...corsH, 'Content-Type': 'application/json' },
      }
    );
  } catch (err) {
    console.error('[save-ai-config] Unexpected error:', err);
    return new Response(
      JSON.stringify({ error: sanitizeError(err) }),
      {
        status: 500,
        headers: { ...corsH, 'Content-Type': 'application/json' },
      }
    );
  }
});

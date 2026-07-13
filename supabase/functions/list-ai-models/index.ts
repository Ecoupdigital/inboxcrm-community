import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { verifyJWTOrCron, checkOrgAccess } from '../_shared/auth.ts';
import { getCorsHeaders, handleCors, errorResponse } from '../_shared/cors.ts';
import { decryptApiKey } from '../_shared/crypto.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { checkRateLimitPg, rateLimitExceededResponse } from '../_shared/rate-limit-pg.ts';

// =====================================================
// TYPES
// =====================================================

interface ListAIModelsRequest {
  org_id: string;
  provider: 'openai' | 'claude' | 'gemini';
}

interface ModelInfo {
  id: string;
  name: string;
  description?: string;
  context_window?: number;
  source: 'api' | 'static';
}

// =====================================================
// STATIC MODEL LISTS
// =====================================================

const OPENAI_STATIC_MODELS: ModelInfo[] = [
  { id: 'gpt-4.1', name: 'GPT-4.1', description: 'Modelo mais capaz, multimodal (recomendado)', context_window: 1047576, source: 'static' },
  { id: 'gpt-4.1-mini', name: 'GPT-4.1 Mini', description: 'Rapido e economico', context_window: 1047576, source: 'static' },
  { id: 'gpt-4.1-nano', name: 'GPT-4.1 Nano', description: 'Ultra economico para tarefas simples', context_window: 1047576, source: 'static' },
  { id: 'o4-mini', name: 'o4-mini', description: 'Raciocinio avancado, economico', context_window: 200000, source: 'static' },
  { id: 'gpt-4o', name: 'GPT-4o', description: 'Multimodal rapido (anterior)', context_window: 128000, source: 'static' },
  { id: 'gpt-4o-mini', name: 'GPT-4o Mini', description: 'Economico (anterior)', context_window: 128000, source: 'static' },
];

const CLAUDE_MODELS: ModelInfo[] = [
  { id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6', description: 'Melhor equilibrio velocidade/inteligencia (recomendado)', context_window: 1000000, source: 'static' },
  { id: 'claude-opus-4-7', name: 'Claude Opus 4.7', description: 'Maximo: raciocinio complexo e coding agentico', context_window: 1000000, source: 'static' },
  { id: 'claude-haiku-4-5', name: 'Claude Haiku 4.5', description: 'Mais rapido e economico', context_window: 200000, source: 'static' },
  { id: 'claude-3-5-sonnet-20241022', name: 'Claude 3.5 Sonnet (legacy)', description: 'Versao anterior, migrar para 4.6', context_window: 200000, source: 'static' },
  { id: 'claude-3-5-haiku-20241022', name: 'Claude 3.5 Haiku (legacy)', description: 'Versao anterior, migrar para Haiku 4.5', context_window: 200000, source: 'static' },
];

const GEMINI_MODELS: ModelInfo[] = [
  { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', description: 'Rapido e economico com function calling (recomendado)', context_window: 1000000, source: 'static' },
  { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', description: 'Maxima capacidade', context_window: 1000000, source: 'static' },
  { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash', description: 'Rapido, suporta function calling', context_window: 1000000, source: 'static' },
  { id: 'gemini-1.5-flash', name: 'Gemini 1.5 Flash (legacy)', description: 'Versao anterior', context_window: 1000000, source: 'static' },
  { id: 'gemini-1.5-pro', name: 'Gemini 1.5 Pro (legacy)', description: 'Versao anterior', context_window: 2000000, source: 'static' },
];

const VALID_PROVIDERS = ['openai', 'claude', 'gemini'] as const;

// =====================================================
// OPENAI API FETCH
// =====================================================

async function fetchOpenAIModels(apiKey: string): Promise<ModelInfo[]> {
  const response = await fetch('https://api.openai.com/v1/models', {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
  });

  if (!response.ok) {
    throw new Error(`OpenAI API returned ${response.status}`);
  }

  const data = await response.json();

  // Filter relevant models: gpt-*, o3*, o4*, 4.1*
  const filtered = data.data
    .filter((m: { id: string }) =>
      m.id.startsWith('gpt-') ||
      m.id.includes('o3') ||
      m.id.includes('o4') ||
      m.id.includes('4.1') ||
      m.id.includes('4o')
    )
    .map((m: { id: string }) => ({
      id: m.id,
      name: m.id,
      source: 'api' as const,
    }))
    .sort((a: ModelInfo, b: ModelInfo) => a.id.localeCompare(b.id));

  return filtered;
}

// =====================================================
// MAIN HANDLER
// =====================================================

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
    const body: ListAIModelsRequest = await req.json();
    const { org_id, provider } = body;

    // Validate required fields
    if (!org_id || !provider) {
      return errorResponse('Missing required fields: org_id, provider', 400, origin);
    }

    // Validate provider
    if (!VALID_PROVIDERS.includes(provider as typeof VALID_PROVIDERS[number])) {
      return errorResponse(`Invalid provider. Must be one of: ${VALID_PROVIDERS.join(', ')}`, 400, origin);
    }

    // Org access check (only for user JWT)
    if (auth.user) {
      const orgAccess = await checkOrgAccess(auth.supabaseAdmin, auth.user.id, org_id);
      if (orgAccess.error) {
        return errorResponse(orgAccess.error, 403, origin);
      }
    }

    // Rate limit
    const rl = await checkRateLimitPg(auth.supabaseAdmin, org_id, 'list-ai-models', { limit: 20, windowSeconds: 60 });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl, corsH);
    }

    // Provider-specific logic
    let models: ModelInfo[];
    let source: 'api' | 'static' | 'mixed' = 'static';

    if (provider === 'openai') {
      // Try to fetch from OpenAI API if org has an active config
      const { data: aiConfig } = await auth.supabaseAdmin
        .from('ai_configurations_crmecoup')
        .select('api_key_encrypted')
        .eq('org_id', org_id)
        .eq('provider', 'openai')
        .eq('is_active', true)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (aiConfig?.api_key_encrypted) {
        try {
          const apiKey = await decryptApiKey(aiConfig.api_key_encrypted);
          models = await fetchOpenAIModels(apiKey);
          source = 'api';
        } catch (fetchErr) {
          console.warn('[list-ai-models] OpenAI API fetch failed, falling back to static list:', fetchErr);
          models = OPENAI_STATIC_MODELS;
          source = 'static';
        }
      } else {
        models = OPENAI_STATIC_MODELS;
        source = 'static';
      }
    } else if (provider === 'claude') {
      models = CLAUDE_MODELS;
      source = 'static';
    } else {
      // gemini
      models = GEMINI_MODELS;
      source = 'static';
    }

    return new Response(
      JSON.stringify({ success: true, provider, models, source }),
      {
        status: 200,
        headers: { ...corsH, 'Content-Type': 'application/json' },
      }
    );
  } catch (err) {
    console.error('[list-ai-models] Unexpected error:', err);
    return new Response(
      JSON.stringify({ error: sanitizeError(err) }),
      {
        status: 500,
        headers: { ...corsH, 'Content-Type': 'application/json' },
      }
    );
  }
});

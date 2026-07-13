/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
// =====================================================
// AI EMBEDDINGS - Supabase Edge Function
// Gera embeddings de textos para busca semântica
// =====================================================

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { verifyJWT, checkOrgAccess } from '../_shared/auth.ts';
import { getCorsHeaders, handleCors, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { decryptApiKey } from '../_shared/crypto.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { createRateLimiter, tooManyRequestsResponse } from '../_shared/rate-limiter.ts';
import { checkRateLimitPg, rateLimitExceededResponse } from '../_shared/rate-limit-pg.ts';

// =====================================================
// EMBEDDING MODEL CONFIGURATION
// =====================================================

const EMBEDDING_MODELS = {
  'text-embedding-3-small': { dimensions: 1536, maxInput: 8191, costPer1kTokens: 0.00002 },
  'text-embedding-3-large': { dimensions: 1536, maxInput: 8191, costPer1kTokens: 0.00013 },  // truncated to 1536 via API param
  'text-embedding-ada-002': { dimensions: 1536, maxInput: 8191, costPer1kTokens: 0.0001 },
} as const;

type EmbeddingModel = keyof typeof EMBEDDING_MODELS;
const DEFAULT_EMBEDDING_MODEL: EmbeddingModel = 'text-embedding-3-small';

function isValidEmbeddingModel(model: string): model is EmbeddingModel {
  return model in EMBEDDING_MODELS;
}

interface EmbeddingRequest {
  org_id: string;
  text: string;
  provider?: 'openai' | 'cohere'; // Cohere como alternativa
  save_to_knowledge_base?: boolean;
  title?: string;
  source_type?: 'manual' | 'file' | 'url';
  source_reference?: string;
  metadata?: Record<string, any>;
}

const rateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 30 });

// =====================================================
// PROVIDER IMPLEMENTATIONS
// =====================================================

async function createOpenAIEmbedding(
  apiKey: string,
  text: string,
  model: EmbeddingModel
): Promise<{ embedding: number[]; tokensUsed: number; cost: number }> {
  const modelConfig = EMBEDDING_MODELS[model];

  const requestBody: Record<string, unknown> = {
    model,
    input: text,
  };

  // text-embedding-3-large precisa do param dimensions para truncar a 1536
  // text-embedding-3-small ja retorna 1536 por default
  // ada-002 nao aceita param dimensions (retorna 1536 fixo)
  if (model === 'text-embedding-3-large') {
    requestBody.dimensions = 1536;
  }

  const response = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: JSON.stringify(requestBody),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(`OpenAI Embeddings API error: ${error.error?.message || 'Unknown error'}`);
  }

  const data = await response.json();

  const tokensUsed = data.usage.total_tokens;
  const cost = tokensUsed * modelConfig.costPer1kTokens / 1000;

  return {
    embedding: data.data[0].embedding,
    tokensUsed,
    cost,
  };
}

// =====================================================
// MAIN HANDLER
// =====================================================

serve(async (req) => {
  // Handle CORS
  const corsResponse = handleCors(req);
  if (corsResponse) return corsResponse;
  const corsH = getCorsHeaders(req.headers.get('origin'));

  try {
    // --- AUTH CHECK ---
    const auth = await verifyJWT(req);
    if (auth.error || !auth.supabaseAdmin) {
      return errorResponse(auth.error, 401);
    }

    const supabase = auth.supabaseAdmin;
    // deno check: auth.supabaseAdmin e tipado como possivelmente null;
    // apos o guard de auth.error acima esta sempre setado. Guard defensivo.
    if (!supabase) return new Response(JSON.stringify({ error: "auth: missing admin client" }), { status: 500, headers: { "Content-Type": "application/json" } });

    const requestData: EmbeddingRequest = await req.json();
    const {
      org_id,
      text,
      provider = 'openai',
      save_to_knowledge_base = false,
      title,
      source_type = 'manual',
      source_reference,
      metadata = {},
    } = requestData;

    // Validações
    if (!org_id || !text) {
      return errorResponse('Missing required fields: org_id, text', 400);
    }

    // --- ORG ACCESS CHECK ---
    const orgAccess = await checkOrgAccess(auth.supabaseAdmin, auth.user.id, org_id);
    if (orgAccess.error) {
      return errorResponse(orgAccess.error, 403);
    }

    // --- RATE LIMIT LAYER 1 (in-memory, per-isolate burst) ---
    const rateLimitResult = rateLimiter.check(org_id);
    if (!rateLimitResult.allowed) {
      return tooManyRequestsResponse(rateLimitResult, corsH);
    }

    // --- RATE LIMIT LAYER 2 (persistent, cross-isolate via Postgres) — Phase 21 WL-21-05 ---
    const rlPg = await checkRateLimitPg(auth.supabaseAdmin, org_id, 'ai-embeddings', {
      limit: 300, // permissivo: embeddings costumam ser batchable
      windowSeconds: 60,
    });
    if (!rlPg.allowed) {
      return rateLimitExceededResponse(rlPg, corsH);
    }

    if (text.length > 8000) {
      return new Response(
        JSON.stringify({ error: 'Text too long. Maximum 8000 characters.' }),
        { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    // Buscar configuração de AI da organização (usar OpenAI para embeddings)
    const { data: aiConfig, error: configError } = await supabase
      .from('ai_configurations_crmecoup')
      .select('api_key_encrypted, embedding_model')
      .eq('org_id', org_id)
      .eq('provider', 'openai')
      .eq('is_active', true)
      .single();

    if (configError || !aiConfig) {
      return new Response(
        JSON.stringify({ error: 'No active OpenAI configuration found for organization' }),
        { status: 404, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    // Decrypt API key (backward compatible with plaintext)
    const apiKey = await decryptApiKey(aiConfig.api_key_encrypted);

    // Resolver modelo de embedding configurado para esta org
    const embeddingModel: EmbeddingModel = (
      aiConfig.embedding_model && isValidEmbeddingModel(aiConfig.embedding_model)
        ? aiConfig.embedding_model
        : DEFAULT_EMBEDDING_MODEL
    );

    console.log(`[ai-embeddings] model=${embeddingModel} org=${org_id}`);

    // Gerar embedding
    const startTime = Date.now();
    let result;

    try {
      if (provider === 'openai') {
        result = await createOpenAIEmbedding(
          apiKey,
          text,
          embeddingModel
        );
      } else {
        // Cohere ou outros providers futuros - retornar 400 direto (bad request, nao server error)
        return new Response(
          JSON.stringify({ error: `Provider "${provider}" is not yet supported for embeddings. Use "openai".` }),
          { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } }
        );
      }
    } catch (providerError: any) {
      return new Response(
        JSON.stringify({ error: sanitizeError(providerError) }),
        { status: 502, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    const latency = Date.now() - startTime;

    // Salvar na base de conhecimento se solicitado
    let knowledgeBaseId = null;
    if (save_to_knowledge_base) {
      if (!title) {
        return new Response(
          JSON.stringify({ error: 'Title is required when save_to_knowledge_base is true' }),
          { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } }
        );
      }

      const { data: kbEntry, error: kbError } = await supabase
        .from('knowledge_base_crmecoup')
        .insert({
          org_id,
          title,
          content: text,
          embedding: JSON.stringify(result.embedding), // Postgres aceita array como JSON
          metadata_json: metadata,
          source_type,
          source_reference,
          embedding_model: embeddingModel,
        })
        .select('id')
        .single();

      if (kbError) {
        console.error('Error saving to knowledge base:', kbError);
      } else {
        knowledgeBaseId = kbEntry.id;
      }
    }

    // Log de execução
    await supabase.from('ai_execution_logs_crmecoup').insert({
      org_id,
      provider: 'openai',
      model: embeddingModel,
      prompt: text.substring(0, 500), // Primeiros 500 caracteres
      response: 'Embedding generated',
      tokens_used: result.tokensUsed,
      latency_ms: latency,
      cost_usd: result.cost,
    });

    // Retornar resposta
    return new Response(
      JSON.stringify({
        success: true,
        embedding: result.embedding,
        dimensions: result.embedding.length,
        tokens_used: result.tokensUsed,
        cost_usd: result.cost,
        latency_ms: latency,
        knowledge_base_id: knowledgeBaseId,
      }),
      { status: 200, headers: { ...corsH, 'Content-Type': 'application/json' } }
    );

  } catch (error: any) {
    console.error('Error in ai-embeddings:', error);
    return new Response(
      JSON.stringify({ error: sanitizeError(error) }),
      { status: 500, headers: { ...corsH, 'Content-Type': 'application/json' } }
    );
  }
});

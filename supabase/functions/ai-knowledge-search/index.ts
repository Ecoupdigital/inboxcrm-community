/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
// =====================================================
// AI KNOWLEDGE SEARCH - Supabase Edge Function
// Busca semântica na base de conhecimento usando embeddings
// =====================================================

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { verifyJWTOrCron, checkOrgAccess } from '../_shared/auth.ts';
import { getCorsHeaders, handleCors, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { decryptApiKey } from '../_shared/crypto.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { createRateLimiter, tooManyRequestsResponse } from '../_shared/rate-limiter.ts';
import { checkRateLimitPg, rateLimitExceededResponse } from '../_shared/rate-limit-pg.ts';

interface KnowledgeSearchRequest {
  org_id: string;
  query: string;
  match_threshold?: number; // 0-1, default 0.7
  match_count?: number; // default 5
  include_embedding?: boolean; // Se deve incluir o embedding no resultado
}

const rateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 30 });

// =====================================================
// EMBEDDING MODEL CONFIGURATION
// =====================================================

const VALID_EMBEDDING_MODELS = ['text-embedding-3-small', 'text-embedding-3-large', 'text-embedding-ada-002'] as const;
type EmbeddingModel = typeof VALID_EMBEDDING_MODELS[number];
const DEFAULT_EMBEDDING_MODEL: EmbeddingModel = 'text-embedding-3-small';

function isValidEmbeddingModel(model: string): model is EmbeddingModel {
  return (VALID_EMBEDDING_MODELS as readonly string[]).includes(model);
}

// =====================================================
// HELPER: Gerar embedding da query
// =====================================================

async function generateQueryEmbedding(
  apiKey: string,
  query: string,
  model: EmbeddingModel
): Promise<number[]> {
  const requestBody: Record<string, unknown> = {
    model,
    input: query,
  };

  // text-embedding-3-large precisa do param dimensions para truncar a 1536
  // ada-002 nao aceita param dimensions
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
  return data.data[0].embedding;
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
    // --- AUTH CHECK (accepts user JWT, service role JWT, or CRON_SECRET) ---
    const auth = await verifyJWTOrCron(req);
    if (auth.error || !auth.supabaseAdmin) {
      return errorResponse(auth.error, 401);
    }

    const supabase = auth.supabaseAdmin;
    // deno check: auth.supabaseAdmin e tipado como possivelmente null;
    // apos o guard de auth.error acima esta sempre setado. Guard defensivo.
    if (!supabase) return new Response(JSON.stringify({ error: "auth: missing admin client" }), { status: 500, headers: { "Content-Type": "application/json" } });

    const requestData: KnowledgeSearchRequest = await req.json();
    const {
      org_id,
      query,
      match_threshold = 0.7,
      match_count = 5,
      include_embedding = false,
    } = requestData;

    // Validações
    if (!org_id || !query) {
      return errorResponse('Missing required fields: org_id, query', 400);
    }

    // --- ORG ACCESS CHECK (only for user JWT — service role / cron bypass) ---
    if (auth.source === 'jwt' && auth.user) {
      const orgAccess = await checkOrgAccess(auth.supabaseAdmin, auth.user.id, org_id);
      if (orgAccess.error) {
        return errorResponse(orgAccess.error, 403);
      }
    }

    // --- RATE LIMIT LAYER 1 (in-memory, per-isolate burst) ---
    const rateLimitResult = rateLimiter.check(org_id);
    if (!rateLimitResult.allowed) {
      return tooManyRequestsResponse(rateLimitResult, corsH);
    }

    // --- RATE LIMIT LAYER 2 (persistent, cross-isolate via Postgres) — Phase 21 WL-21-05 ---
    const rlPg = await checkRateLimitPg(auth.supabaseAdmin, org_id, 'ai-knowledge-search', {
      limit: 120,
      windowSeconds: 60,
    });
    if (!rlPg.allowed) {
      return rateLimitExceededResponse(rlPg, corsH);
    }

    if (match_threshold < 0 || match_threshold > 1) {
      return new Response(
        JSON.stringify({ error: 'match_threshold must be between 0 and 1' }),
        { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    if (match_count < 1 || match_count > 50) {
      return new Response(
        JSON.stringify({ error: 'match_count must be between 1 and 50' }),
        { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    // Buscar configuração de AI da organização (OpenAI para embeddings)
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

    console.log(`[ai-knowledge-search] model=${embeddingModel} org=${org_id}`);

    // Gerar embedding da query
    const startTime = Date.now();
    let queryEmbedding: number[];

    try {
      queryEmbedding = await generateQueryEmbedding(
        apiKey,
        query,
        embeddingModel
      );
    } catch (embeddingError: any) {
      return new Response(
        JSON.stringify({ error: `Failed to generate query embedding: ${embeddingError.message}` }),
        { status: 500, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    // Buscar documentos similares usando a função search_knowledge_base (com filtro por modelo)
    const { data: results, error: searchError } = await supabase
      .rpc('search_knowledge_base', {
        query_embedding: JSON.stringify(queryEmbedding),
        match_threshold,
        match_count,
        filter_org_id: org_id,
        filter_embedding_model: embeddingModel,
      });

    if (searchError) {
      console.error('Knowledge base search error:', searchError);
      return new Response(
        JSON.stringify({ error: `Search failed: ${searchError.message}` }),
        { status: 500, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    const latency = Date.now() - startTime;

    // Contar docs excluidos por mismatch de modelo (honestidade na troca de modelo)
    const { count: excludedByModel } = await supabase
      .from('knowledge_base_crmecoup')
      .select('id', { count: 'exact', head: true })
      .eq('org_id', org_id)
      .not('embedding', 'is', null)
      .neq('embedding_model', embeddingModel);

    if ((excludedByModel ?? 0) > 0) {
      console.warn(`[ai-knowledge-search] ${excludedByModel} doc(s) indexados com outro modelo (${embeddingModel}). Re-index necessario para incluir na busca.`);
    }

    // Formatar resultados
    const formattedResults = results.map((result: any) => ({
      id: result.id,
      title: result.title,
      content: result.content,
      similarity: result.similarity,
      metadata: result.metadata_json,
      ...(include_embedding && { embedding: result.embedding }),
    }));

    // Retornar resposta
    return new Response(
      JSON.stringify({
        success: true,
        query,
        results: formattedResults,
        total_results: formattedResults.length,
        match_threshold,
        embedding_model: embeddingModel,
        excluded_by_model: excludedByModel ?? 0,
        latency_ms: latency,
      }),
      { status: 200, headers: { ...corsH, 'Content-Type': 'application/json' } }
    );

  } catch (error: any) {
    console.error('Error in ai-knowledge-search:', error);
    return new Response(
      JSON.stringify({ error: sanitizeError(error) }),
      { status: 500, headers: { ...corsH, 'Content-Type': 'application/json' } }
    );
  }
});

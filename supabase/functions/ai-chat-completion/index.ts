/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
// =====================================================
// AI CHAT COMPLETION - Supabase Edge Function
// Executa chat completions com OpenAI, Claude ou Gemini
// =====================================================

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { verifyJWTOrCron, checkOrgAccess } from '../_shared/auth.ts';
import { getCorsHeaders, handleCors, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { createRateLimiter, getOrgKey, tooManyRequestsResponse } from '../_shared/rate-limiter.ts';
import { checkRateLimitPg, rateLimitExceededResponse } from '../_shared/rate-limit-pg.ts';
import { decryptApiKey } from '../_shared/crypto.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { calculateCost } from '../_shared/ai-pricing.ts';

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface ChatCompletionRequest {
  org_id: string;
  provider: 'openai' | 'claude' | 'gemini';
  model?: string;
  messages: ChatMessage[];
  temperature?: number;
  max_tokens?: number;
  conversation_id?: string;
  contact_id?: string;
  maintain_context?: boolean;
  response_format?: { type: string };
}

// =====================================================
// PROVIDER IMPLEMENTATIONS
// =====================================================

async function callOpenAI(
  apiKey: string,
  model: string,
  messages: ChatMessage[],
  temperature: number,
  maxTokens: number,
  responseFormat?: { type: string }
): Promise<{ response: string; tokensUsed: number; cost: number }> {
  const startTime = Date.now();

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages,
      temperature,
      max_tokens: maxTokens,
      ...(responseFormat ? { response_format: responseFormat } : {}),
    }),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(`OpenAI API error: ${error.error?.message || 'Unknown error'}`);
  }

  const data = await response.json();
  const latency = Date.now() - startTime;

  // Calcular custo
  const promptTokens = data.usage.prompt_tokens;
  const completionTokens = data.usage.completion_tokens;

  // Validar response
  if (!data.choices || data.choices.length === 0) {
    throw new Error('OpenAI returned no choices');
  }

  const cost = calculateCost(model, promptTokens, completionTokens);

  return {
    response: data.choices[0].message.content,
    tokensUsed: data.usage.total_tokens,
    cost,
  };
}

async function callClaude(
  apiKey: string,
  model: string,
  messages: ChatMessage[],
  temperature: number,
  maxTokens: number
): Promise<{ response: string; tokensUsed: number; cost: number }> {
  const startTime = Date.now();

  // Separar system message das outras mensagens
  const systemMessage = messages.find(m => m.role === 'system');
  const conversationMessages = messages.filter(m => m.role !== 'system');

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      // anthropic-version 2023-06-01 is the ONLY available version (confirmed April 2026).
      // Anthropic uses additive versioning — no newer version exists yet.
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      temperature,
      system: systemMessage?.content || undefined,
      messages: conversationMessages.map(m => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.content,
      })),
    }),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(`Claude API error: ${error.error?.message || 'Unknown error'}`);
  }

  const data = await response.json();
  const latency = Date.now() - startTime;

  // Validar response
  if (!data.content || data.content.length === 0) {
    throw new Error('Claude returned no content');
  }

  // Calcular custo
  const inputTokens = data.usage.input_tokens;
  const outputTokens = data.usage.output_tokens;
  const cost = calculateCost(model, inputTokens, outputTokens);

  // Extrair texto de todos os content blocks
  const responseText = data.content
    .filter((block: any) => block.type === 'text')
    .map((block: any) => block.text)
    .join('');

  return {
    response: responseText,
    tokensUsed: inputTokens + outputTokens,
    cost,
  };
}

async function callGemini(
  apiKey: string,
  model: string,
  messages: ChatMessage[],
  temperature: number,
  maxTokens: number
): Promise<{ response: string; tokensUsed: number; cost: number }> {
  const startTime = Date.now();

  // Converter mensagens para formato Gemini
  const contents = messages
    .filter(m => m.role !== 'system')
    .map(m => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

  const systemInstruction = messages.find(m => m.role === 'system')?.content;

  // Using v1beta because v1 (stable) does NOT support function calling or some newer models.
  // Gemini team recommends v1beta for production use of FC features.
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        contents,
        systemInstruction: systemInstruction ? { parts: [{ text: systemInstruction }] } : undefined,
        generationConfig: {
          temperature,
          maxOutputTokens: maxTokens,
        },
      }),
    }
  );

  if (!response.ok) {
    const error = await response.json();
    throw new Error(`Gemini API error: ${error.error?.message || 'Unknown error'}`);
  }

  const data = await response.json();
  const latency = Date.now() - startTime;

  // Validar response
  if (!data.candidates || data.candidates.length === 0) {
    throw new Error('Gemini returned no candidates');
  }

  const candidate = data.candidates[0];
  const finishReason = candidate.finishReason;

  if (finishReason === 'SAFETY' || finishReason === 'RECITATION' || finishReason === 'BLOCKLIST') {
    throw new Error(`Gemini blocked response: ${finishReason}`);
  }

  // Calcular custo
  const promptTokens = data.usageMetadata?.promptTokenCount || 0;
  const completionTokens = data.usageMetadata?.candidatesTokenCount || 0;
  const cost = calculateCost(model, promptTokens, completionTokens);

  // Extrair texto de todos os parts
  const responseText = candidate.content.parts
    .map((part: any) => part.text)
    .join('');

  return {
    response: responseText,
    tokensUsed: promptTokens + completionTokens,
    cost,
  };
}

// Rate limit: 30 requests per minute per org (basic completion is cheaper)
const orgLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 30 });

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

    // Rate limiting by org_id
    let body: any;
    try {
      const orgResult = await getOrgKey(req);
      body = orgResult.body;
      const rateResult = orgLimiter.check(orgResult.orgId);
      if (!rateResult.allowed) {
        return tooManyRequestsResponse(rateResult, corsH);
      }
    } catch {
      return new Response(
        JSON.stringify({ error: 'Invalid request body' }),
        { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    const requestData: ChatCompletionRequest = body;
    const {
      org_id,
      provider,
      model,
      messages,
      temperature,
      max_tokens,
      conversation_id,
      contact_id,
      maintain_context = true,
      response_format,
    } = requestData;

    // Validações
    if (!org_id || !provider || !messages || messages.length === 0) {
      return errorResponse('Missing required fields: org_id, provider, messages', 400);
    }

    // --- ORG ACCESS CHECK (only for user JWT — service role / cron bypass) ---
    if (auth.source === 'jwt' && auth.user) {
      const orgAccess = await checkOrgAccess(auth.supabaseAdmin, auth.user.id, org_id);
      if (orgAccess.error) {
        return errorResponse(orgAccess.error, 403);
      }
    }

    // --- RATE LIMIT LAYER 2 (persistent, cross-isolate via Postgres) — Phase 21 WL-21-05 ---
    // Layer 1 (in-memory burst) ja chamado acima; layer 2 protege contra ataques multi-isolate.
    const rlPg = await checkRateLimitPg(auth.supabaseAdmin, org_id, 'ai-chat-completion', {
      limit: 120, // permissivo inicial (RESEARCH risco 4)
      windowSeconds: 60,
    });
    if (!rlPg.allowed) {
      return rateLimitExceededResponse(rlPg, corsH);
    }

    // Buscar configuração de AI da organização
    const { data: aiConfig, error: configError } = await supabase
      .from('ai_configurations_crmecoup')
      .select('*')
      .eq('org_id', org_id)
      .eq('provider', provider)
      .eq('is_active', true)
      .single();

    if (configError || !aiConfig) {
      return new Response(
        JSON.stringify({ error: `No active ${provider} configuration found for organization` }),
        { status: 404, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    // Se maintain_context, buscar histórico de conversa
    let contextMessages = messages;
    if (maintain_context && (conversation_id || contact_id)) {
      const { data: history } = await supabase
        .from('ai_conversation_history_crmecoup')
        .select('messages_json')
        .eq('org_id', org_id)
        .eq(conversation_id ? 'conversation_id' : 'contact_id', conversation_id || contact_id)
        .order('created_at', { ascending: false })
        .limit(1)
        .single();

      if (history?.messages_json) {
        // Mesclar histórico com novas mensagens (limitar a últimas 10 mensagens)
        const historyMessages = history.messages_json as ChatMessage[];
        contextMessages = [...historyMessages.slice(-10), ...messages];
      }
    }

    // Usar configurações padrão ou fornecidas
    const finalModel = model || aiConfig.model_name;
    // Clamp numeric parameters to safe ranges (AI-009)
    const finalTemperature = Math.min(Math.max(Number(temperature ?? aiConfig.default_temperature ?? 0.7), 0), 2);
    const finalMaxTokens = Math.max(Math.floor(Number(max_tokens ?? aiConfig.default_max_tokens ?? 4096)), 1);

    // Decrypt API key (backward compatible with plaintext)
    const apiKey = await decryptApiKey(aiConfig.api_key_encrypted);

    // Chamar provider apropriado
    const startTime = Date.now();
    let result;

    try {
      switch (provider) {
        case 'openai':
          result = await callOpenAI(
            apiKey,
            finalModel,
            contextMessages,
            finalTemperature,
            finalMaxTokens,
            response_format
          );
          break;
        case 'claude':
          result = await callClaude(
            apiKey,
            finalModel,
            contextMessages,
            finalTemperature,
            finalMaxTokens
          );
          break;
        case 'gemini':
          result = await callGemini(
            apiKey,
            finalModel,
            contextMessages,
            finalTemperature,
            finalMaxTokens
          );
          break;
        default:
          throw new Error(`Unsupported provider: ${provider}`);
      }
    } catch (providerError: any) {
      // Log erro
      await supabase.from('ai_execution_logs_crmecoup').insert({
        org_id,
        provider,
        model: finalModel,
        prompt: messages[messages.length - 1].content,
        response: null,
        tokens_used: 0,
        latency_ms: Date.now() - startTime,
        cost_usd: 0,
        error_message: providerError.message,
      });

      return new Response(
        JSON.stringify({ error: providerError.message }),
        { status: 500, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    const latency = Date.now() - startTime;

    // Salvar histórico de conversa se maintain_context
    if (maintain_context && (conversation_id || contact_id)) {
      const updatedMessages = [
        ...contextMessages,
        { role: 'assistant' as const, content: result.response },
      ];

      // Fase 68-05 IA-21: usar onConflict com índice parcial correto + logar erro
      const { error: histErr } = await supabase.from('ai_conversation_history_crmecoup').upsert({
        conversation_id: conversation_id || null,
        contact_id: contact_id || null,
        org_id,
        messages_json: updatedMessages.slice(-20), // Manter últimas 20 mensagens
        token_count: result.tokensUsed,
        cost_usd: result.cost,
        updated_at: new Date().toISOString(),
      }, {
        onConflict: conversation_id ? 'conversation_id' : 'contact_id',
      });
      if (histErr) console.error('maintain_context persist failed:', histErr);
    }

    // Log de execução
    await supabase.from('ai_execution_logs_crmecoup').insert({
      org_id,
      provider,
      model: finalModel,
      prompt: messages[messages.length - 1].content,
      response: result.response,
      tokens_used: result.tokensUsed,
      latency_ms: latency,
      cost_usd: result.cost,
    });

    // Retornar resposta
    return new Response(
      JSON.stringify({
        success: true,
        response: result.response,
        tokens_used: result.tokensUsed,
        cost_usd: result.cost,
        latency_ms: latency,
        provider,
        model: finalModel,
      }),
      { status: 200, headers: { ...corsH, 'Content-Type': 'application/json' } }
    );

  } catch (error: any) {
    console.error('Error in ai-chat-completion:', error);
    return new Response(
      JSON.stringify({ error: sanitizeError(error) }),
      { status: 500, headers: { ...corsH, 'Content-Type': 'application/json' } }
    );
  }
});

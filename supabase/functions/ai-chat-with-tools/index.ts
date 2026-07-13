/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
// =====================================================
// AI CHAT WITH TOOLS - Supabase Edge Function
// AI Chat Completion with Function Calling Support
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
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_calls?: any[];
  tool_call_id?: string;
  name?: string;
}

interface AITool {
  id: string;
  name: string;
  description: string;
  parameters_schema: any;
}

// Rate limit: 15 requests per minute per org (expensive — function calling loop)
const orgLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 15 });

// =====================================================
// MAIN HANDLER
// =====================================================

serve(async (req) => {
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

    const {
      org_id,
      provider,
      model,
      messages,
      temperature,
      max_tokens,
      enable_tools = true,
      tool_names = [],
      max_tool_iterations = 5,
      execution_id,
      node_execution_id,
      // Fase 39-02: context propagado pra tools como request_human_handoff
      conversation_id = null,
      contact_id = null,
    } = body;

    // Input validation — return 400, not 500
    if (!org_id) {
      return new Response(
        JSON.stringify({ error: 'Missing required field: org_id' }),
        { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }
    // Defesa-em-profundidade (revisor): org_id e interpolado num .or() de busca de
    // tools adiante; validar formato UUID no parse remove o sink de injecao
    // PostgREST sem depender so do checkOrgAccess upstream. (Padrao de
    // automation-webhook/reseller-impersonate.)
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (typeof org_id !== 'string' || !UUID_RE.test(org_id)) {
      return new Response(
        JSON.stringify({ error: 'Invalid org_id format (expected UUID)' }),
        { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    if (!provider) {
      return new Response(
        JSON.stringify({ error: 'Missing required field: provider' }),
        { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      return new Response(
        JSON.stringify({ error: 'Missing or empty required field: messages (must be non-empty array)' }),
        { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    console.log(`🤖 AI Chat with Tools - Provider: ${provider}, Tools: ${enable_tools}`);

    // --- ORG ACCESS CHECK (only for user JWT — service role / cron bypass) ---
    if (auth.source === 'jwt' && auth.user) {
      const orgAccess = await checkOrgAccess(auth.supabaseAdmin, auth.user.id, org_id);
      if (orgAccess.error) {
        return errorResponse(orgAccess.error, 403);
      }
    }

    // --- RATE LIMIT LAYER 2 (persistent) — Phase 21 WL-21-05 ---
    // Chat-with-tools tem loop de function calling, mais caro que chat-completion.
    const rlPg = await checkRateLimitPg(auth.supabaseAdmin, org_id, 'ai-chat-with-tools', {
      limit: 60,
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
      throw new Error(`No active ${provider} configuration found`);
    }

    // Buscar tools disponíveis se function calling estiver habilitado
    // Fase 43-01: UNION system tools (ai_tools_crmecoup) + custom tools (custom_ai_tools_crmecoup)
    // Fase 43-02: aceitar tools globais (org_id IS NULL) alem das per-org
    // Fase 68-05 IA-24/25: array vazio = ZERO tools; null/ausente = comportamento padrão
    let availableTools: AITool[] = [];
    if (enable_tools) {
      // Semântica zero-tools: se tool_names for array vazio, agente não tem tools
      // (evita prompt-injection de todas as tools da org)
      if (Array.isArray(tool_names) && tool_names.length === 0) {
        availableTools = [];
        console.log(`  📦 0 tools disponíveis (agente configurado sem tools)`);
      } else {
        // Buscar overrides da org para aplicar no caminho direto (sem agente nomeado)
        const { data: orgOverrides } = await supabase
          .from('ai_tool_org_overrides_crmecoup')
          .select('tool_name, is_disabled, description_override')
          .eq('org_id', org_id);
        const overridesMap = new Map<string, { is_disabled: boolean; description_override: string | null }>();
        for (const ov of (orgOverrides ?? [])) {
          overridesMap.set(ov.tool_name, { is_disabled: ov.is_disabled, description_override: ov.description_override });
        }

        const [systemRes, customRes] = await Promise.all([
          supabase
            .from('ai_tools_crmecoup')
            .select('id, name, description, parameters_schema, org_id')
            .or(`org_id.eq.${org_id},org_id.is.null`)
            .eq('is_active', true),
          supabase
            .from('custom_ai_tools_crmecoup')
            .select('id, name, description, input_schema')
            .eq('org_id', org_id)
            .eq('is_active', true),
        ]);

        const systemTools = (systemRes.data ?? []) as Array<{ id: string; name: string; description: string; parameters_schema: any }>;
        const customTools = (customRes.data ?? []) as Array<{ id: string; name: string; description: string; input_schema: any }>;

        // Mapear custom tools para shape AITool (input_schema -> parameters_schema)
        const mappedCustom: AITool[] = customTools.map(ct => ({
          id: ct.id,
          name: ct.name,
          description: ct.description,
          parameters_schema: ct.input_schema ?? { type: 'object', properties: {} },
        }));

        // Dedupe por nome — custom tools tem prioridade (override de system)
        const byName = new Map<string, AITool>();
        for (const t of systemTools) {
          // Aplicar override de description se existir
          const ov = overridesMap.get(t.name);
          if (ov?.is_disabled) continue; // tool desativada para esta org
          byName.set(t.name, {
            id: t.id,
            name: t.name,
            description: ov?.description_override ?? t.description,
            parameters_schema: t.parameters_schema,
          });
        }
        for (const t of mappedCustom) {
          byName.set(t.name, t); // sobrescreve se houver system com mesmo nome
        }
        const allTools = Array.from(byName.values());

        // Filtrar tools específicas se fornecido (tool_names null/undefined = todas)
        availableTools = (tool_names != null && tool_names.length > 0)
          ? allTools.filter(t => tool_names.includes(t.name))
          : allTools;

        console.log(`  📦 ${availableTools.length} tools disponíveis (${systemTools.length} system + ${customTools.length} custom, overrides aplicados)`);
      }
    }

    // Clamp numeric parameters to safe ranges
    const safeTemperature = Math.min(Math.max(Number(temperature ?? aiConfig.default_temperature ?? 0.7), 0), 2);
    const safeMaxTokens = Math.max(Math.floor(Number(max_tokens ?? aiConfig.default_max_tokens ?? 4096)), 1);
    const safeMaxIterations = Math.min(Math.max(Math.floor(Number(max_tool_iterations) || 5), 1), 20);

    // Executar chat com function calling loop
    const result = await executeAIChatWithTools(
      supabase,
      aiConfig,
      messages,
      availableTools,
      {
        org_id,
        execution_id,
        node_execution_id,
        temperature: safeTemperature,
        max_tokens: safeMaxTokens,
        max_iterations: safeMaxIterations,
        conversation_id,
        contact_id,
        model: model || null, // Fase 65-03 (IA-13/IA-15): repassar model do request (agent)
      }
    );

    return new Response(
      JSON.stringify({
        success: true,
        response: result.finalResponse,
        tool_calls: result.toolCalls,
        total_tokens: result.totalTokens,
        total_cost: result.totalCost,
        iterations: result.iterations,
        model_used: result.modelUsed ?? null, // Fase 65-03: observabilidade do model resolvido
      }),
      { headers: { ...corsH, 'Content-Type': 'application/json' } }
    );

  } catch (error: any) {
    console.error('❌ AI Chat with Tools error:', error);
    return new Response(
      JSON.stringify({ error: sanitizeError(error) }),
      { status: 500, headers: { ...corsH, 'Content-Type': 'application/json' } }
    );
  }
});

// =====================================================
// AI CHAT WITH FUNCTION CALLING LOOP
// =====================================================

async function executeAIChatWithTools(
  supabase: any,
  aiConfig: any,
  initialMessages: ChatMessage[],
  availableTools: AITool[],
  options: any
) {
  const conversationMessages = [...initialMessages];
  const toolCalls: any[] = [];
  let totalTokens = 0;
  let totalCost = 0;
  let iterations = 0;
  let finalResponse = '';
  let lastModelUsed: string | undefined = undefined;

  console.log(`🔄 Starting AI chat loop (max ${options.max_iterations} iterations)`);

  while (iterations < options.max_iterations) {
    iterations++;
    console.log(`  📍 Iteration ${iterations}`);

    // Chamar AI provider
    const aiResult = await callAIProvider(
      aiConfig,
      conversationMessages,
      availableTools,
      options
    );

    totalTokens += aiResult.tokensUsed;
    totalCost += aiResult.cost;
    if (aiResult.modelUsed) lastModelUsed = aiResult.modelUsed; // Fase 65-03: capturar model ecoado

    // Verificar se AI quer chamar uma tool
    if (aiResult.toolCalls && aiResult.toolCalls.length > 0) {
      console.log(`  🔧 AI requested ${aiResult.toolCalls.length} tool call(s)`);

      // Adicionar mensagem do assistente com tool_calls
      conversationMessages.push({
        role: 'assistant',
        content: aiResult.response || '',
        tool_calls: aiResult.toolCalls,
      });

      // Executar cada tool call
      for (const toolCall of aiResult.toolCalls) {
        const toolName = toolCall.function.name;
        const toolArgs = JSON.parse(toolCall.function.arguments);

        console.log(`  ⚙️  Executing tool: ${toolName}`);

        try {
          // Chamar ai-function-executor
          const { data: toolResult, error: toolError } = await supabase.functions.invoke('ai-function-executor', {
            body: {
              function_name: toolName,
              arguments: toolArgs,
              org_id: options.org_id,
              execution_id: options.execution_id,
              node_execution_id: options.node_execution_id,
              // Fase 39-02: propagar context pra tools como request_human_handoff
              conversation_id: (options as any).conversation_id ?? null,
              contact_id: (options as any).contact_id ?? null,
            },
          });

          if (toolError) throw toolError;

          console.log(`  ✅ Tool executed successfully`);

          // Registrar tool call
          toolCalls.push({
            tool: toolName,
            arguments: toolArgs,
            result: toolResult.result,
            success: toolResult.success,
          });

          // Adicionar resultado como mensagem de tool
          conversationMessages.push({
            role: 'tool',
            tool_call_id: toolCall.id,
            name: toolName,
            content: JSON.stringify(toolResult.result || { error: toolResult.error }),
          });

        } catch (error: any) {
          console.error(`  ❌ Tool execution failed:`, error);

          // Adicionar erro como resultado
          toolCalls.push({
            tool: toolName,
            arguments: toolArgs,
            error: error.message,
            success: false,
          });

          conversationMessages.push({
            role: 'tool',
            tool_call_id: toolCall.id,
            name: toolName,
            content: JSON.stringify({ error: error.message }),
          });
        }
      }

      // Continuar loop para AI processar resultados das tools
      continue;
    }

    // Se chegou aqui, AI não chamou nenhuma tool - retornar resposta final
    finalResponse = aiResult.response;
    console.log(`  ✅ Final response received (${finalResponse.length} chars)`);
    break;
  }

  if (iterations >= options.max_iterations) {
    console.log(`  ⚠️  Max iterations reached`);
  }

  return {
    finalResponse,
    toolCalls,
    totalTokens,
    totalCost,
    iterations,
    modelUsed: lastModelUsed, // Fase 65-03 (IA-15): model resolvido ecoado do provider
  };
}

// =====================================================
// AI PROVIDER CALLS WITH TOOL SUPPORT
// =====================================================

async function callAIProvider(
  aiConfig: any,
  messages: ChatMessage[],
  availableTools: AITool[],
  options: any
): Promise<{ response: string; toolCalls?: any[]; tokensUsed: number; cost: number; modelUsed?: string }> {
  const provider = aiConfig.provider;
  // Fase 65-03 (IA-13/IA-15): respeitar model do request (agent), igual ao ai-chat-completion:340.
  const model = options.model || aiConfig.model_name;
  const apiKey = await decryptApiKey(aiConfig.api_key_encrypted);

  // Converter tools para formato do provider
  const tools = availableTools.map(tool => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters_schema,
    },
  }));

  console.log(`  🔌 Calling ${provider} (${model}) with ${tools.length} tools`);

  if (provider === 'openai') {
    return await callOpenAIWithTools(apiKey, model, messages, tools, options);
  } else if (provider === 'claude') {
    return await callClaudeWithTools(apiKey, model, messages, tools, options);
  } else if (provider === 'gemini') {
    if (tools.length > 0) {
      console.log(`[ai-chat-with-tools] Gemini function calling via v1beta functionDeclarations`);
      return await callGeminiWithTools(apiKey, model, messages, tools, options);
    }
    // Se nao tem tools, usar versao sem tools (mais simples)
    return await callGeminiWithoutTools(apiKey, model, messages, options);
  } else {
    throw new Error(`Provider ${provider} not supported for function calling`);
  }
}

// =====================================================
// OPENAI WITH FUNCTION CALLING
// =====================================================

async function callOpenAIWithTools(
  apiKey: string,
  model: string,
  messages: ChatMessage[],
  tools: any[],
  options: any
) {
  const body: any = {
    model,
    messages,
    temperature: options.temperature,
    max_tokens: options.max_tokens,
  };

  // Adicionar tools apenas se houver alguma
  if (tools.length > 0) {
    body.tools = tools;
    body.tool_choice = 'auto';
  }

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(`OpenAI API error: ${error.error?.message || 'Unknown error'}`);
  }

  const data = await response.json();

  // Calcular custo
  const promptTokens = data.usage.prompt_tokens;
  const completionTokens = data.usage.completion_tokens;
  const cost = calculateCost(model, promptTokens, completionTokens);

  const message = data.choices[0].message;

  return {
    response: message.content || '',
    toolCalls: message.tool_calls || undefined,
    tokensUsed: data.usage.total_tokens,
    cost,
    modelUsed: data.model || model, // Fase 65-03: eco do model resolvido pelo provider
  };
}

// =====================================================
// CLAUDE WITH FUNCTION CALLING
// =====================================================

async function callClaudeWithTools(
  apiKey: string,
  model: string,
  messages: ChatMessage[],
  tools: any[],
  options: any
) {
  // Separar system message
  const systemMessage = messages.find(m => m.role === 'system');
  const conversationMessages = messages.filter(m => m.role !== 'system');

  const body: any = {
    model,
    max_tokens: options.max_tokens,
    temperature: options.temperature,
    system: systemMessage?.content || undefined,
    messages: conversationMessages.map(m => {
      // Tool results -> tool_result content blocks (Anthropic format)
      if (m.role === 'tool') {
        return {
          role: 'user' as const,
          content: [{
            type: 'tool_result',
            tool_use_id: m.tool_call_id,
            content: m.content,
          }],
        };
      }
      // Assistant with tool_calls -> tool_use content blocks (Anthropic format)
      if (m.role === 'assistant' && m.tool_calls && m.tool_calls.length > 0) {
        const contentBlocks: any[] = [];
        if (m.content) {
          contentBlocks.push({ type: 'text', text: m.content });
        }
        for (const tc of m.tool_calls) {
          // Fase 45-02: try/catch defensivo — history pode ter args parcialmente válidos (JSONB)
          let parsedArgs: any;
          try {
            parsedArgs = typeof tc.function.arguments === 'string'
              ? JSON.parse(tc.function.arguments)
              : (tc.function.arguments ?? {});
          } catch {
            parsedArgs = {};
          }
          contentBlocks.push({
            type: 'tool_use',
            id: tc.id,
            name: tc.function.name,
            input: parsedArgs,
          });
        }
        return {
          role: 'assistant' as const,
          content: contentBlocks,
        };
      }
      // Fase 45-02: skip assistant messages com content vazio E sem tool_calls
      // Anthropic exige que assistant messages tenham conteúdo
      if (m.role === 'assistant' && (!m.content || m.content.trim() === '')) {
        return null;
      }
      // Regular messages
      return {
        role: (m.role === 'assistant' ? 'assistant' : 'user') as 'assistant' | 'user',
        content: m.content || '',
      };
    // Fase 45-02: filtrar nulls (assistant messages com content vazio e sem tool_calls)
    }).filter(Boolean),
  };

  // Adicionar tools no formato Claude
  if (tools.length > 0) {
    body.tools = tools.map(t => ({
      name: t.function.name,
      description: t.function.description,
      input_schema: t.function.parameters,
    }));
  }

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      // anthropic-version 2023-06-01 is the ONLY available version (confirmed April 2026).
      // Anthropic uses additive versioning — no newer version exists yet.
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(`Claude API error: ${error.error?.message || 'Unknown error'}`);
  }

  const data = await response.json();

  // Calcular custo
  const inputTokens = data.usage.input_tokens;
  const outputTokens = data.usage.output_tokens;
  const cost = calculateCost(model, inputTokens, outputTokens);

  // Claude retorna tool_use em content blocks
  let responseText = '';
  let toolCalls: any[] | undefined = undefined;

  for (const block of data.content) {
    if (block.type === 'text') {
      responseText += block.text;
    } else if (block.type === 'tool_use') {
      if (!toolCalls) toolCalls = [];
      toolCalls.push({
        id: block.id,
        type: 'function',
        function: {
          name: block.name,
          arguments: JSON.stringify(block.input),
        },
      });
    }
  }

  return {
    response: responseText,
    toolCalls,
    tokensUsed: inputTokens + outputTokens,
    cost,
    modelUsed: data.model || model, // Fase 65-03: eco do model resolvido pelo provider
  };
}

// =====================================================
// GEMINI WITH FUNCTION CALLING (v1beta — v1 does not support FC yet)
// =====================================================

async function callGeminiWithTools(
  apiKey: string,
  model: string,
  messages: ChatMessage[],
  tools: any[],
  options: any
): Promise<{ response: string; toolCalls?: any[]; tokensUsed: number; cost: number; modelUsed?: string }> {
  // Separar system message
  const systemMessage = messages.find(m => m.role === 'system');

  // Converter mensagens para formato Gemini
  const contents: any[] = [];
  for (const m of messages) {
    if (m.role === 'system') continue;

    if (m.role === 'tool') {
      // Tool result -> functionResponse
      contents.push({
        role: 'user',
        parts: [{
          functionResponse: {
            name: m.name || 'unknown',
            response: { result: m.content },
          },
        }],
      });
    } else if (m.role === 'assistant' && m.tool_calls && m.tool_calls.length > 0) {
      // Assistant with tool calls -> model role with functionCall parts
      const parts: any[] = [];
      if (m.content) {
        parts.push({ text: m.content });
      }
      for (const tc of m.tool_calls) {
        // Fase 45-02: try/catch defensivo — history pode ter args parcialmente válidos (JSONB)
        let parsedArgs: any;
        try {
          parsedArgs = typeof tc.function.arguments === 'string'
            ? JSON.parse(tc.function.arguments)
            : (tc.function.arguments ?? {});
        } catch {
          parsedArgs = {};
        }
        parts.push({
          functionCall: {
            name: tc.function.name,
            args: parsedArgs,
          },
        });
      }
      contents.push({ role: 'model', parts });
    } else if (m.role === 'assistant' && (!m.content || m.content.trim() === '')) {
      // Fase 45-02: skip assistant messages com content vazio e sem tool_calls (Gemini também não aceita)
      continue;
    } else {
      contents.push({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content || '' }],
      });
    }
  }

  const body: any = {
    contents,
    generationConfig: {
      temperature: options.temperature,
      maxOutputTokens: options.max_tokens,
    },
  };

  if (systemMessage?.content) {
    body.systemInstruction = { parts: [{ text: systemMessage.content }] };
  }

  // Converter tools para formato Gemini functionDeclarations
  if (tools.length > 0) {
    body.tools = [{
      functionDeclarations: tools.map(t => ({
        name: t.function.name,
        description: t.function.description,
        parameters: t.function.parameters,
      })),
    }];
  }

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }
  );

  if (!response.ok) {
    const error = await response.json();
    throw new Error(`Gemini API error: ${error.error?.message || 'Unknown error'}`);
  }

  const data = await response.json();

  if (!data.candidates || data.candidates.length === 0) {
    throw new Error('Gemini returned no candidates');
  }

  const candidate = data.candidates[0];
  const finishReason = candidate.finishReason;

  // Check for blocked responses
  if (finishReason === 'SAFETY' || finishReason === 'RECITATION' || finishReason === 'BLOCKLIST') {
    throw new Error(`Gemini blocked response: ${finishReason}`);
  }

  const inputTokens = data.usageMetadata?.promptTokenCount || 0;
  const outputTokens = data.usageMetadata?.candidatesTokenCount || 0;
  const cost = calculateCost(model, inputTokens, outputTokens);

  // Processar response parts — pode conter text E/OU functionCall
  let responseText = '';
  let toolCalls: any[] | undefined = undefined;

  for (const part of candidate.content.parts) {
    if (part.text) {
      responseText += part.text;
    } else if (part.functionCall) {
      if (!toolCalls) toolCalls = [];
      // Gerar ID sintetico para compatibilidade com o loop do executor
      toolCalls.push({
        id: part.functionCall.id || `gemini-tc-${crypto.randomUUID().slice(0, 8)}`,
        type: 'function',
        function: {
          name: part.functionCall.name,
          arguments: JSON.stringify(part.functionCall.args || {}),
        },
      });
    }
  }

  return {
    response: responseText,
    toolCalls,
    tokensUsed: inputTokens + outputTokens,
    cost,
    modelUsed: data.modelVersion || model, // Fase 65-03: eco do model resolvido pelo provider
  };
}

// =====================================================
// GEMINI WITHOUT TOOLS (fallback when tools requested but not supported)
// =====================================================

async function callGeminiWithoutTools(
  apiKey: string,
  model: string,
  messages: ChatMessage[],
  options: any
): Promise<{ response: string; toolCalls?: any[]; tokensUsed: number; cost: number; modelUsed?: string }> {
  // Convert messages to Gemini format
  const systemMessage = messages.find(m => m.role === 'system');
  const conversationMessages = messages
    .filter(m => m.role !== 'system' && m.role !== 'tool')
    .map(m => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content || '' }],
    }));

  const body: any = {
    contents: conversationMessages,
    generationConfig: {
      temperature: options.temperature,
      maxOutputTokens: options.max_tokens,
    },
  };

  if (systemMessage?.content) {
    body.systemInstruction = { parts: [{ text: systemMessage.content }] };
  }

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }
  );

  if (!response.ok) {
    const error = await response.json();
    throw new Error(`Gemini API error: ${error.error?.message || 'Unknown error'}`);
  }

  const data = await response.json();

  if (!data.candidates || data.candidates.length === 0) {
    throw new Error('Gemini returned no candidates');
  }

  const inputTokens = data.usageMetadata?.promptTokenCount || 0;
  const outputTokens = data.usageMetadata?.candidatesTokenCount || 0;
  const cost = calculateCost(model, inputTokens, outputTokens);

  const responseText = data.candidates[0].content.parts
    .map((part: any) => part.text)
    .join('');

  return {
    response: responseText,
    toolCalls: undefined,  // No tools for Gemini
    tokensUsed: inputTokens + outputTokens,
    cost,
    modelUsed: data.modelVersion || model, // Fase 65-03: eco do model resolvido pelo provider
  };
}

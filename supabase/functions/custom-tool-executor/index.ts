/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
// =====================================================
// CUSTOM TOOL EXECUTOR
// Executa custom tools criadas visualmente pelos usuários
// =====================================================

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { verifyJWT, verifyJWTOrCron, checkOrgAccess } from '../_shared/auth.ts';
import { getCorsHeaders, handleCors, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { checkRateLimitPg, rateLimitExceededResponse } from '../_shared/rate-limit-pg.ts';
import { SsrfError, ssrfSafeFetch } from '../_shared/validate-url.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { validateAgainstSchema, type ValidationError } from '../_shared/json-schema-validator.ts';

interface CustomToolExecutionRequest {
  tool_name: string;
  org_id: string;
  arguments: Record<string, any>;
  dry_run?: boolean;
}

interface StepExecutionResult {
  step_id: string;
  status: 'success' | 'failed' | 'skipped';
  output: any;
  error?: string;
  duration_ms: number;
}

// SEC-017: Tables that custom tools must NEVER access
const BLOCKED_TABLES: ReadonlySet<string> = new Set([
  // Credentials & secrets
  'ai_configurations_crmecoup',
  'channels_crmecoup',        // config_json.token (UazAPI), webhook_secret, access_token
  'api_keys_crmecoup',        // key_hash + criação de API key bypassando a RPC gateada (#242)
  'org_webhooks_crmecoup',    // criação de webhook de saída = exfiltração (vetor #242)
  // Authorization & roles
  'memberships_crmecoup',
  'user_permissions_crmecoup',
  'user_roles_crmecoup',
  'role_permissions_crmecoup',
  'permissions_crmecoup',
  'super_admins_crmecoup',
  // System internals
  'organizations_crmecoup',
  // Billing / limites / cotas (write via service role bypassaria enforcement)
  'usage_counters_crmecoup',
  'rate_limit_counters_crmecoup',
  'client_payments_crmecoup',
  'reseller_master_payments_crmecoup',
  'reseller_signup_intents_crmecoup',
  'asaas_subaccount_webhooks_crmecoup',
  // Idempotência de webhook (forja/replay quebraria a dedup) — todas com org_id
  'asaas_webhook_events_crmecoup',
  'uazapi_webhook_events_crmecoup',
  'gupshup_webhook_events_crmecoup',
  // Audit logs (tampering) — audit_log_crmecoup tem partições audit_log_crmecoup_YYYYMM,
  // bloqueadas pelo prefixo em validateTableAccess abaixo.
  'admin_audit_log_crmecoup',
  'reseller_impersonation_log_crmecoup',
  'audit_log_crmecoup',
]);
// Prefixos sensíveis: bloqueia a tabela base E todas as partições (ex: audit_log_crmecoup_202606),
// que de outra forma seriam acessíveis por nome exato fora da denylist.
const BLOCKED_TABLE_PREFIXES: readonly string[] = ['audit_log_'];
// NOTA: denylist é frágil (tabela sensível nova fica exposta por default). Migração futura
// recomendada: ALLOWLIST de tabelas de dados seguras (contacts/deals/conversations/messages/
// activities/tasks/tags/pipelines/stages/custom_fields/...) em vez de denylist.

function validateTableAccess(table: string): void {
  if (!table || typeof table !== 'string') {
    throw new Error('Table name is required and must be a string');
  }
  // Normalize: remove schema prefix if present
  const normalizedTable = table.replace(/^public\./, '');
  if (BLOCKED_TABLES.has(normalizedTable)) {
    console.error(`SEC-017 BLOCKED: Attempt to access restricted table "${table}"`);
    throw new Error(`Access to table "${table}" is not allowed for custom tools`);
  }
  if (BLOCKED_TABLE_PREFIXES.some((p) => normalizedTable.startsWith(p))) {
    console.error(`SEC-017 BLOCKED: Attempt to access restricted table (prefix) "${table}"`);
    throw new Error(`Access to table "${table}" is not allowed for custom tools`);
  }
  // Extra safety: block any table that doesn't end with _crmecoup or _ecoup
  if (!normalizedTable.endsWith('_crmecoup') && !normalizedTable.endsWith('_ecoup')) {
    console.error(`SEC-017 BLOCKED: Table "${table}" does not match expected naming pattern`);
    throw new Error(`Table "${table}" is not a valid application table`);
  }
}

serve(async (req) => {
  // Handle CORS preflight
  const corsResponse = handleCors(req);
  if (corsResponse) return corsResponse;
  const corsH = getCorsHeaders(req.headers.get('origin'));

  let body: CustomToolExecutionRequest | undefined;
  try {
    // --- AUTH CHECK ---
    // Accepts user JWT, service role JWT (internal invocation from ai-function-executor),
    // or CRON_SECRET (background tasks).
    const auth = await verifyJWTOrCron(req);
    if (auth.error || !auth.supabaseAdmin) {
      return errorResponse(auth.error, 401);
    }

    const supabase = auth.supabaseAdmin;
    // deno check: auth.supabaseAdmin e tipado como possivelmente null;
    // apos o guard de auth.error acima esta sempre setado. Guard defensivo.
    if (!supabase) return new Response(JSON.stringify({ error: "auth: missing admin client" }), { status: 500, headers: { "Content-Type": "application/json" } });

    body = await req.json() as CustomToolExecutionRequest;
    const { tool_name, org_id, arguments: toolArgs, dry_run = false } = body;

    // --- ORG ACCESS CHECK ---
    // Skip org check for service role / cron (internal invocations are trusted).
    if (auth.source === 'jwt' && auth.user?.id) {
      const orgAccess = await checkOrgAccess(auth.supabaseAdmin, auth.user.id, org_id);
      if (orgAccess.error) {
        return errorResponse(orgAccess.error, 403);
      }
    }

    // --- RATE LIMIT LAYER 2 (persistent) — Phase 21 WL-21-05 ---
    // Chamada varias vezes por conversa AI (custom tools podem ser invocadas em loops).
    const rlPg = await checkRateLimitPg(auth.supabaseAdmin, org_id, 'custom-tool-executor', {
      limit: 180,
      windowSeconds: 60,
    });
    if (!rlPg.allowed) {
      return rateLimitExceededResponse(rlPg, corsH);
    }

    console.log('🔧 Custom Tool Executor:', { tool_name, org_id, dry_run });

    // 1. Buscar custom tool
    const { data: tool, error: toolError } = await supabase
      .from('custom_ai_tools_crmecoup')
      .select('*')
      .eq('name', tool_name)
      .eq('org_id', org_id)
      .eq('is_active', true)
      .single();

    if (toolError || !tool) {
      throw new Error(`Custom tool "${tool_name}" not found or inactive`);
    }

    console.log(`✅ Tool found: ${tool.display_name} (${tool.steps.length} steps)`);

    // 2. Validar input arguments contra input_schema
    const validationResult = validateInput(toolArgs, tool.input_schema);
    if (!validationResult.valid) {
      throw new Error(`Invalid input: ${validationResult.errors.join(', ')}`);
    }

    // 3. Criar execution log
    const executionId = crypto.randomUUID();
    const startTime = Date.now();

    if (!dry_run) {
      await supabase.from('custom_tool_executions_crmecoup').insert({
        id: executionId,
        tool_id: tool.id,
        org_id,
        input_data: toolArgs,
        status: 'running',
        started_at: new Date().toISOString(),
      });
    }

    // 4. Executar workflow
    const context = { ...toolArgs }; // Contexto inicial
    const stepsExecuted: StepExecutionResult[] = [];

    try {
      const result = await executeWorkflow(
        supabase,
        org_id,
        tool.steps,
        tool.connections,
        context,
        stepsExecuted,
        dry_run
      );

      // 4.1. Finalize output: apply output_template (if any) + validate output_schema (if any)
      // Fase 49-03: Tools sem output_template seguem legacy (retornam stepResult cru).
      // Tools com output_template aplicam template sobre context final.
      // Tools com output_schema NAO-trivial validam payload final; mismatch -> failed.
      const finalized = finalizeOutput(
        {
          output_template: tool.output_template ?? null,
          output_schema: tool.output_schema ?? null,
        },
        result,
        context
      );

      const duration = Date.now() - startTime;

      if (!finalized.ok) {
        // Validation failed: log execution as failed (distinct from step failure)
        if (!dry_run) {
          await supabase.from('custom_tool_executions_crmecoup').update({
            status: 'failed',
            error_message: finalized.error,
            error_details: {
              kind: 'output_validation_failed',
              message: finalized.error,
              validation_errors: finalized.details ?? [],
              timestamp: new Date().toISOString(),
            },
            output_data: finalized.output ?? null,
            steps_executed: stepsExecuted,
            duration_ms: duration,
            completed_at: new Date().toISOString(),
          }).eq('id', executionId);
        }

        console.warn(`⚠️ Output validation failed: ${finalized.error}`, finalized.details);

        return new Response(
          JSON.stringify({
            success: false,
            execution_id: executionId,
            error: finalized.error,
            code: 'OUTPUT_VALIDATION_FAILED',
            details: finalized.details ?? [],
            steps_executed: stepsExecuted,
            duration_ms: duration,
          }),
          { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } }
        );
      }

      const finalResult = finalized.output;

      // 5. Atualizar execution log
      if (!dry_run) {
        await supabase.from('custom_tool_executions_crmecoup').update({
          status: 'success',
          output_data: finalResult,
          steps_executed: stepsExecuted,
          duration_ms: duration,
          completed_at: new Date().toISOString(),
        }).eq('id', executionId);

        // Incrementar contador
        await supabase.rpc('increment_custom_tool_execution', {
          p_org_id: org_id,
          p_tool_name: tool_name,
        });
      }

      console.log(`✅ Execution completed in ${duration}ms`);

      return new Response(
        JSON.stringify({
          success: true,
          execution_id: executionId,
          result: finalResult,
          steps_executed: stepsExecuted,
          duration_ms: duration,
        }),
        { headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    } catch (error: any) {
      const duration = Date.now() - startTime;

      if (!dry_run) {
        await supabase.from('custom_tool_executions_crmecoup').update({
          status: 'failed',
          error_message: error.message,
          error_details: { message: error.message, timestamp: new Date().toISOString() },
          steps_executed: stepsExecuted,
          duration_ms: duration,
          completed_at: new Date().toISOString(),
        }).eq('id', executionId);
      }

      throw error;
    }
  } catch (error: any) {
    const message = error instanceof Error ? error.message : String(error.message || 'Unknown error');
    const isAccessDenied = message.includes('is not allowed for custom tools') ||
                           message.includes('is not a valid application table');

    console.error('Custom Tool Executor Error:', {
      error: message,
      tool_name: body?.tool_name,
      org_id: body?.org_id,
      security_violation: isAccessDenied,
    });

    return new Response(
      JSON.stringify({
        success: false,
        error: isAccessDenied ? message : sanitizeError(error),
        ...(isAccessDenied ? { code: 'TABLE_ACCESS_DENIED' } : {}),
      }),
      {
        status: isAccessDenied ? 403 : 500,
        headers: { ...corsH, 'Content-Type': 'application/json' },
      }
    );
  }
});

// =====================================================
// WORKFLOW EXECUTION
// =====================================================

async function executeWorkflow(
  supabase: any,
  orgId: string,
  steps: any[],
  connections: any[],
  context: Record<string, any>,
  stepsExecuted: StepExecutionResult[],
  dryRun: boolean
): Promise<any> {
  // Encontrar step inicial (sem input connections)
  const stepIds = steps.map((s) => s.id);
  const targetsSet = new Set(connections.map((c) => c.target));
  const initialStep = steps.find((s) => !targetsSet.has(s.id));

  if (!initialStep) {
    throw new Error('No initial step found (step without input connections)');
  }

  console.log(`🚀 Starting workflow from step: ${initialStep.label}`);

  // Executar step inicial e seguir conexões
  return await executeStep(
    supabase,
    orgId,
    initialStep,
    steps,
    connections,
    context,
    stepsExecuted,
    dryRun
  );
}

async function executeStep(
  supabase: any,
  orgId: string,
  step: any,
  allSteps: any[],
  connections: any[],
  context: Record<string, any>,
  stepsExecuted: StepExecutionResult[],
  dryRun: boolean
): Promise<any> {
  const stepStartTime = Date.now();

  console.log(`  ▶️ Executing step: ${step.label} (${step.type})`);

  try {
    // Executar step específico
    const stepResult = await executeStepLogic(supabase, orgId, step, context, dryRun);

    // Log resultado
    stepsExecuted.push({
      step_id: step.id,
      status: 'success',
      output: stepResult,
      duration_ms: Date.now() - stepStartTime,
    });

    // Atualizar contexto
    context[`step_${step.id}_output`] = stepResult;

    // Encontrar próximo step
    const nextConnection = connections.find((c) => c.source === step.id);

    if (!nextConnection) {
      // Último step - retornar resultado
      console.log(`  ✅ Workflow completed`);
      return stepResult;
    }

    // Executar próximo step
    const nextStep = allSteps.find((s) => s.id === nextConnection.target);
    if (!nextStep) {
      throw new Error(`Next step not found: ${nextConnection.target}`);
    }

    return await executeStep(
      supabase,
      orgId,
      nextStep,
      allSteps,
      connections,
      context,
      stepsExecuted,
      dryRun
    );
  } catch (error: any) {
    stepsExecuted.push({
      step_id: step.id,
      status: 'failed',
      output: null,
      error: error.message,
      duration_ms: Date.now() - stepStartTime,
    });

    throw error;
  }
}

// =====================================================
// STEP LOGIC EXECUTORS
// =====================================================

async function executeStepLogic(
  supabase: any,
  orgId: string,
  step: any,
  context: Record<string, any>,
  dryRun: boolean
): Promise<any> {
  // Interpolar variáveis no config
  const config = interpolateConfig(step.config, context);

  switch (step.type) {
    case 'query_database':
      return await executeQueryDatabase(supabase, orgId, config, dryRun);

    case 'insert_record':
      return await executeInsertRecord(supabase, orgId, config, dryRun);

    case 'update_record':
      return await executeUpdateRecord(supabase, orgId, config, dryRun);

    case 'delete_record':
      return await executeDeleteRecord(supabase, orgId, config, dryRun);

    case 'http_request':
      return await executeHttpRequest(config, dryRun);

    case 'transform':
      return executeTransform(config, context);

    case 'validate':
      return executeValidate(config, context);

    case 'condition':
      return executeCondition(config, context);

    case 'loop':
      throw new Error('Step "loop" ainda não implementado');

    case 'send_message':
      return await executeSendMessage(supabase, orgId, config, dryRun);

    case 'date_time':
      return executeDateTime(config);

    case 'math':
      return executeMath(config);

    case 'text':
      return executeText(config);

    case 'generate':
      return await executeAIGenerate(config, dryRun);

    default:
      throw new Error(`Unknown step type: ${step.type}`);
  }
}

// =====================================================
// INDIVIDUAL STEP EXECUTORS (Stubs - implementar depois)
// =====================================================

async function executeQueryDatabase(supabase: any, orgId: string, config: any, dryRun: boolean) {
  const { table, filter, select, limit } = config;
  validateTableAccess(table);  // SEC-017: validate BEFORE dry_run check

  if (dryRun) return { simulated: true, type: 'query_database', table };

  let query = supabase.from(table).select(select).eq('org_id', orgId);

  if (filter) {
    Object.entries(filter).forEach(([key, value]) => {
      query = query.eq(key, value);
    });
  }

  if (limit) query = query.limit(limit);

  const { data, error } = await query;
  if (error) throw error;

  return data;
}

async function executeInsertRecord(supabase: any, orgId: string, config: any, dryRun: boolean) {
  const { table, data: recordData } = config;
  validateTableAccess(table);  // SEC-017: validate BEFORE dry_run check

  if (dryRun) return { simulated: true, type: 'insert_record', table };
  const { data, error } = await supabase
    .from(table)
    .insert({ ...recordData, org_id: orgId })
    .select()
    .single();

  if (error) throw error;
  return data;
}

async function executeUpdateRecord(supabase: any, orgId: string, config: any, dryRun: boolean) {
  const { table, filter, data: updateData } = config;
  validateTableAccess(table);  // SEC-017: validate BEFORE dry_run check

  if (dryRun) return { simulated: true, type: 'update_record', table };
  let query = supabase.from(table).update(updateData).eq('org_id', orgId);

  Object.entries(filter).forEach(([key, value]) => {
    query = query.eq(key, value);
  });

  const { data, error } = await query.select();
  if (error) throw error;

  return data;
}

async function executeDeleteRecord(supabase: any, orgId: string, config: any, dryRun: boolean) {
  const { table, filter } = config;
  validateTableAccess(table);  // SEC-017: validate BEFORE dry_run check

  if (dryRun) return { simulated: true, type: 'delete_record', table };
  let query = supabase.from(table).delete().eq('org_id', orgId);

  Object.entries(filter).forEach(([key, value]) => {
    query = query.eq(key, value);
  });

  const { data, error } = await query;
  if (error) throw error;

  return { deleted: true, count: data?.length || 0 };
}

async function executeHttpRequest(config: any, dryRun: boolean) {
  if (dryRun) return { simulated: true, type: 'http_request' };

  const { method, url, headers, body } = config;

  // SSRF protection: ssrfSafeFetch valida a URL E re-valida cada redirect (antes,
  // validateUrl só checava a URL inicial e o fetch seguia redirect p/ alvo interno).
  let response: Response;
  try {
    response = await ssrfSafeFetch(url, {
      method,
      headers: headers || {},
      body: method !== 'GET' ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if (err instanceof SsrfError) {
      throw new Error(`HTTP request blocked (SSRF protection): ${err.message}`);
    }
    throw err;
  }

  return await response.json();
}

function executeTransform(config: any, context: Record<string, any>) {
  const { mapping } = config;
  const result: Record<string, any> = {};

  Object.entries(mapping).forEach(([key, sourcePath]) => {
    result[key] = getNestedValue(context, sourcePath as string);
  });

  return result;
}

// Fase 68-05 IA-16/23: steps stub falham alto em vez de retornar dados fabricados
// que a IA repetiria ao cliente como se fosse real.
function executeValidate(_config: any, _context: Record<string, any>): never {
  throw new Error('Step "validate" ainda não implementado');
}

function executeCondition(_config: any, _context: Record<string, any>): never {
  throw new Error('Step "condition" ainda não implementado');
}

async function executeSendMessage(_supabase: any, _orgId: string, _config: any, _dryRun: boolean): Promise<never> {
  throw new Error('Step "send_message" ainda não implementado');
}

function executeDateTime(config: any) {
  const { operation, format } = config;

  if (operation === 'now') {
    return new Date().toISOString();
  }

  // TODO: Outras operações
  return new Date().toISOString();
}

function executeMath(config: any) {
  const { operation, operands } = config;

  switch (operation) {
    case 'add':
      return operands.reduce((sum: number, n: number) => sum + n, 0);
    case 'multiply':
      return operands.reduce((prod: number, n: number) => prod * n, 1);
    // TODO: Outras operações
    default:
      return 0;
  }
}

function executeText(config: any) {
  const { operation, inputs } = config;

  switch (operation) {
    case 'concat':
      return inputs.join('');
    // TODO: Outras operações
    default:
      return '';
  }
}

// Fase 68-05 IA-16/23: ai_generate stub falha alto
async function executeAIGenerate(_config: any, _dryRun: boolean): Promise<never> {
  throw new Error('Step "generate" (ai_generate) ainda não implementado');
}

// =====================================================
// HELPER FUNCTIONS
// =====================================================

function validateInput(input: any, schema: any): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  // Verificar required fields
  if (schema.required) {
    schema.required.forEach((field: string) => {
      if (!(field in input)) {
        errors.push(`Missing required field: ${field}`);
      }
    });
  }

  // TODO: Validação mais completa com JSON Schema

  return {
    valid: errors.length === 0,
    errors,
  };
}

// =====================================================
// OUTPUT FINALIZATION (Fase 49-03)
// =====================================================

type FinalizeResult =
  | { ok: true; output: any }
  | { ok: false; error: string; details?: ValidationError[]; output?: any };

/**
 * Aplica output_template (se existir) e valida contra output_schema (se nao-trivial).
 *
 * - Sem template: retorna rawResult (legacy, retrocompat).
 * - Com template: interpola sobre context (que ja contem step_X_output de todos os steps).
 * - Schema trivial ({}, {type:'object'} sem properties/required): pula validacao.
 * - Schema nao-trivial e payload nao-conforme: { ok:false } com lista de erros.
 */
function finalizeOutput(
  tool: { output_template: any | null; output_schema: Record<string, any> | null },
  rawResult: any,
  context: Record<string, any>
): FinalizeResult {
  // 1. Apply template if defined (truthy and non-empty)
  let output: any;
  const hasTemplate =
    tool.output_template !== null &&
    tool.output_template !== undefined &&
    !(typeof tool.output_template === 'object' &&
      !Array.isArray(tool.output_template) &&
      tool.output_template !== null &&
      Object.keys(tool.output_template).length === 0);

  if (hasTemplate) {
    output = interpolateConfig(tool.output_template, context);
  } else {
    output = rawResult; // legacy
  }

  // 2. Validate against schema if defined and non-trivial
  const schema = tool.output_schema;
  const hasSchema =
    schema &&
    typeof schema === 'object' &&
    !Array.isArray(schema) &&
    Object.keys(schema).length > 0 &&
    (schema.type || schema.properties || schema.required || schema.items);

  if (hasSchema) {
    const errors = validateAgainstSchema(output, schema as Record<string, any>);
    if (errors.length > 0) {
      return {
        ok: false,
        error: `output validation failed: ${errors.length} error(s)`,
        details: errors,
        output,
      };
    }
  }

  return { ok: true, output };
}

function interpolateConfig(config: any, context: Record<string, any>): any {
  // Recursively walk the config object and only interpolate string values.
  // This avoids the JSON.stringify-inside-JSON pattern which can break
  // when context values contain quotes, newlines, or other JSON-special chars.
  if (config === null || config === undefined) return config;

  if (typeof config === 'string') {
    // Full-match replacement: if the entire string is {{path}}, replace with the raw value (preserving type)
    const fullMatch = config.match(/^\{\{([^}]+)\}\}$/);
    if (fullMatch) {
      const value = getNestedValue(context, fullMatch[1].trim());
      return value !== undefined ? value : config;
    }
    // Partial replacement: interpolate {{path}} segments within the string
    return config.replace(/\{\{([^}]+)\}\}/g, (match, path) => {
      const value = getNestedValue(context, path.trim());
      return value !== undefined ? String(value) : match;
    });
  }

  if (Array.isArray(config)) {
    return config.map((item) => interpolateConfig(item, context));
  }

  if (typeof config === 'object') {
    const result: Record<string, any> = {};
    for (const [key, value] of Object.entries(config)) {
      result[key] = interpolateConfig(value, context);
    }
    return result;
  }

  // Numbers, booleans, etc. — return as-is
  return config;
}

function getNestedValue(obj: any, path: string): any {
  return path.split('.').reduce((current, key) => current?.[key], obj);
}

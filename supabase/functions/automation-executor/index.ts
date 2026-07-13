/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
// =====================================================
// AUTOMATION EXECUTOR - Supabase Edge Function
// Executa automações baseadas em triggers
// =====================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { verifyJWTOrCron, checkOrgAccess } from '../_shared/auth.ts';
import { getCorsHeaders, handleCors, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { validateUrl, SsrfError } from '../_shared/validate-url.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
// Fase 100-02: interpolação extraída pra módulo puro (fonte única com o vitest de F4).
import { interpolateTemplate, getValueFromContext } from '../_shared/interpolate.ts';
// Fase 97: envio de template pela Meta Cloud oficial (mesma lib pura da Fase 99/campanhas)
import {
  parseTemplateParams,
  resolveMappingToParamValues,
  missingParams,
  buildSendComponents,
} from '../_shared/wacl-template-send.ts';
import { validateNodeConfig } from './_schemas.ts';
// Fase 100-03: helpers puros (COND-03/COND-04/CRMW-04/MSG-01) compartilhados com o vitest.
import { isWithinHourWindow, interpretMoveResult, interpretCampaignDispatch, foldForMatch, matchesDateList, withinDateProximity, roleMatches, compareLoad, keyExistsAtPath } from './_logic.ts';
// Fase 101-01: decisões puras da Onda 1 (has_tag, has_open_deal/is_customer, contact_age,
// message_matches_regex) — o executor faz só o LOADER e chama a decisão pura.
// elapsedExceeds NÃO é importado aqui: é INFRA das ondas 3-4.
import { contactAgeMatches, hasTagDecision, anyDealWithOutcome, safeRegexTest } from './_logic.ts';
// Fase 101-02: decisões puras da Onda 2 (deal_in_stage, deal_value_threshold, days_in_stage,
// days_since_last_deal, tag_added_recently, tag_count) — mesmo padrão (loader + pura).
import { compareNumbers, aggregateValues, decideDealInStage, anyElapsedExceeds, anyWithinWindow } from './_logic.ts';
// Fase 101-03: decisões puras da Onda 3 (sla_waiting, conversation_idle, unread_aging,
// is_returning_contact, has_open_task) — mesmo padrão (loader + pura).
import { decideSlaWaiting, decideConversationIdle, decideUnreadAging, decideReturning, decideHasOpenTask } from './_logic.ts';
// Fase 101-04b: decisões puras da Onda 4 (message_count, unanswered_streak, delivery_failing,
// replied_to_template, frequency_cap, in_active_campaign) — mesmo padrão (loader + pura).
import { messageCountReached, inboundStreakFromLatest, unansweredStreakReached, lastOutboundIsFailed, repliedAfterTemplate, frequencyCapReached, contactInActiveCampaign } from './_logic.ts';
// Fase 100-04 ENG-02: detecção de ciclo (pre-check + guard runtime); compartilhado com o
// validator.ts (F10, Onda 5) — mesmo helper, fonte única.
import { detectCycle } from '../_shared/graph-cycles.ts';
// Fase 100-04 INT-01/INT-06: sandbox JS ("use strict" na directive prologue + bloqueio
// this/Reflect/Proxy) e webhook_http body vazio → '{}' (nunca serializa o context inteiro).
import { buildJsSandboxWrapper, matchDangerousPattern, resolveWebhookBody } from '../_shared/executor-safety.ts';
// Fase 84-04: upsert de contato (node create_contact) reusa os helpers do webhook
// (normalização BR + race protection no UNIQUE(org_id,phone)).
import {
  findOrCreateContact,
} from '../_shared/conversation-helpers.ts';
// Fase 104-01: infra generica de resume por branch (GAP2/GAP3) — o executor e shell
// fino das duas decisões puras. Tipos do estado pausado do nó conversation.
import { selectEdgesForBranch, shouldRouteByBranch } from './_logic.ts';
import type { ConversationResumeState } from './_logic.ts';
// Fase 104-01c: case 'conversation' — decisões puras de resume/match/render/timeout/delay
// e builders de payload interactive por canal (fonte única, red-green em conversationLogic.test.ts).
import {
  decideConversationResume,
  renderButtonsFallbackText,
  conversationButtonDeliveryMode,
  conversationTimeoutMs,
  conversationDelayPlan,
  buildMetaInteractiveButtons,
  buildGupshupQuickReply,
} from './_logic.ts';
import type { ConversationButton } from './_logic.ts';
// Fase 104-02: sanitize pura dos buttons[] do send_message (reusa a mecanica acima).
import { sanitizeSendMessageButtons } from './_logic.ts';
// Fase 107-02c: sanitize pura dos buttons[] (quick_reply) do send_template.
import { sanitizeSendTemplateButtons } from './_logic.ts';
import type { SendTemplateButton } from './_logic.ts';
// Fase 104-05c: consome a fundação da 104-05 — deal actions (recálculo de value),
// field_operations (phone_parse/date_format) e for_each (guard/teto/roteamento).
import {
  computeDealTotal,
  resolveOutcomeUpdates,
  decideLossReason,
  parseInterpolatedNumber,
  parseDateInput,
  formatDateInTimezone,
  resolveLoopCap,
  resolveLoopItems,
  collectForEachBodyNodeIds,
  isForbiddenInLoopBody,
} from './_logic.ts';
import { parsePhone, normalizePhoneNumber } from '../_shared/phone.ts';
// Fase 104-06: persistência do field_operations (fecha field-ops-frageis.md) — as 5 ops puras
// delegam pra applyPureFieldOp, o loop planeja o UPDATE via planFieldOpsPersist/mergeAttrsPatch.
import { PURE_FIELD_OP_TYPES, applyPureFieldOp, planFieldOpsPersist, mergeAttrsPatch } from './_logic.ts';
// Fase 104-06: mapa media_type -> payload.type do gupshup-send (fix do bug 'file' rejeitado).
import { gupshupOutboundType } from '../_shared/media-types.ts';

// Erro com status HTTP explícito. Sem isso, todo throw vira 500 — inclusive erros
// de cliente (ex: invocar automação inativa sem simulate, que é 400, não 500).
class ExecutorHttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ExecutorHttpError';
    this.status = status;
  }
}

interface ExecutionContext {
  trigger_data: any;
  contact?: any;
  message?: any;
  conversation?: any;
  deal?: any;
  user?: any;
  variables: Record<string, any>;
  channel_id?: string;
  channel_type?: string;
  org_id?: string;
  // Fase 101-04b: id da automação em execução, para condições de anti-spam
  // (frequency_cap) que precisam contar execuções da PRÓPRIA automação.
  automation_id?: string;
  // Fase 74-02: dry-run real. Quando true, condições avaliam de verdade mas
  // toda ação com side-effect é curto-circuitada (zero envio/escrita).
  simulate?: boolean;
  // Fase 104: sinais de resume lidos do trigger_data CRU do body (o snapshot restaurado
  // tem precedencia sobre trigger_data e engolia answer_received/timeout_no_answer).
  resume_signal?: { answer_received?: boolean; timeout_no_answer?: boolean; raw_answer?: string | null; interactive_id?: string | null; interactive_title?: string | null };
  conversation_state?: ConversationResumeState;
}

interface AutomationNode {
  id: string;
  node_type: 'trigger' | 'condition' | 'action' | 'delay' | 'utility';
  node_subtype: string;
  config: any;
  label?: string;
}

interface AutomationEdge {
  id: string;
  source_node_id: string;
  target_node_id: string;
  source_handle: string;
  target_handle: string;
  condition_type?: string;
}

Deno.serve(async (req) => {
  // Handle CORS
  const corsResp = handleCors(req);
  if (corsResp) return corsResp;
  const corsH = getCorsHeaders(req.headers.get('origin'));

  try {
    // --- HYBRID AUTH: accepts JWT (user test) or CRON_SECRET (internal trigger) ---
    const auth = await verifyJWTOrCron(req);
    if (auth.error || !auth.supabaseAdmin) {
      return errorResponse(auth.error, 401);
    }
    const supabase = auth.supabaseAdmin;
    // deno check: auth.supabaseAdmin e tipado como possivelmente null;
    // apos o guard de auth.error acima esta sempre setado. Guard defensivo.
    if (!supabase) return new Response(JSON.stringify({ error: "auth: missing admin client" }), { status: 500, headers: { "Content-Type": "application/json" } });

    const body = await req.json();
    const { automation_id, trigger_data, execution_id, org_id } = body;
    let context = body.context;
    // Fase 74-02: dry-run real server-side. Side-effects curto-circuitados,
    // condições/branching avaliam de verdade. Ausente/false = comportamento idêntico.
    const simulate = body.simulate === true;

    if (!automation_id) {
      throw new Error('automation_id is required');
    }

    // Resume entrypoint: se trigger_data traz resume_from_node_id, o fluxo
    // está sendo retomado de um wait_until_time pausado. Não executa trigger;
    // começa do nó seguinte ao resume_from_node_id e restaura contexto do snapshot.
    const resumeFromNodeId: string | undefined = trigger_data?.resume_from_node_id;

    // If request came from a user (not cron), verify org access
    if (auth.source === 'jwt' && auth.user) {
      const targetOrgId = org_id;
      if (targetOrgId) {
        const orgAccess = await checkOrgAccess(supabase, auth.user.id, targetOrgId);
        if (orgAccess.error) {
          return errorResponse(orgAccess.error, 403);
        }
      }
    }

    console.log(`🚀 Starting automation execution: ${automation_id}${execution_id ? ` (reusing execution ${execution_id})` : ''}`);

    // 1. Buscar automação
    const { data: automation, error: automationError } = await supabase
      .from('automations_crmecoup')
      .select('*')
      .eq('id', automation_id)
      .single();

    if (automationError || !automation) {
      throw new Error(`Automation not found: ${automationError?.message}`);
    }

    // SECURITY: validate org_id consistency between automation row and request context.
    // Prevents cross-org execution via forged context.org_id (relevant for cron/service_role paths).
    if (automation.org_id && context?.org_id && automation.org_id !== context.org_id) {
      console.error('[automation-executor] org_id mismatch', {
        automation_id,
        automation_org_id: automation.org_id,
        context_org_id: context.org_id,
        auth_source: auth.source,
      });
      return new Response(
        JSON.stringify({
          error: 'org_id mismatch',
          detail: `automation belongs to org ${automation.org_id} but context provided ${context.org_id}`,
        }),
        { status: 403, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    // SECURITY (defense in depth): ensure context.org_id is set even when caller omits it.
    // Downstream nodes that rely on context.org_id will then always see the canonical value.
    if (automation.org_id && !context?.org_id) {
      context = { ...(context ?? {}), org_id: automation.org_id };
    }

    // SECURITY: also validate explicit top-level org_id param matches automation
    if (automation.org_id && org_id && automation.org_id !== org_id) {
      console.error('[automation-executor] top-level org_id mismatch', {
        automation_id,
        automation_org_id: automation.org_id,
        request_org_id: org_id,
        auth_source: auth.source,
      });
      return new Response(
        JSON.stringify({
          error: 'org_id mismatch',
          detail: `automation belongs to org ${automation.org_id} but request provided org_id ${org_id}`,
        }),
        { status: 403, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    // SECURITY F1 (#19): SEMPRE validar acesso do usuário JWT contra a org DA AUTOMAÇÃO,
    // independente do org_id do body. Sem isto, omitir org_id pulava toda checagem e
    // permitia rodar automação de outra org. Cron/service-role (auth.source!=='jwt') não é afetado.
    if (auth.source === 'jwt' && auth.user && automation.org_id) {
      const orgAccess = await checkOrgAccess(supabase, auth.user.id, automation.org_id);
      if (orgAccess.error) {
        return errorResponse(orgAccess.error, 403);
      }
    }

    // SECURITY F2 (#20): canonizar o org_id em TODOS os campos que os nodes leem
    // (context.org_id, context.trigger_data.org_id, context.contact.org_id) para o valor
    // confiável automation.org_id. Os ~13 nodes que fazem
    // `context.trigger_data?.org_id || context.contact?.org_id` passam a usar sempre o org
    // da automação, neutralizando injeção de org alheia via trigger_data/contact.
    if (automation.org_id) {
      context = context ?? {};
      context.org_id = automation.org_id;
      context.trigger_data = { ...(context.trigger_data ?? {}), org_id: automation.org_id };
      if (context.contact) {
        context.contact = { ...context.contact, org_id: automation.org_id };
      }
    }

    // Fase 74-02: dry-run (simulate) roda mesmo em automação inativa — o caso de
    // uso é justamente testar ANTES de ativar. Sem simulate, exige ativa (igual antes).
    if (!automation.is_active && !simulate) {
      // 400: requisição inválida do cliente (automação inativa, sem dry-run), não erro de servidor.
      throw new ExecutorHttpError('Automation is not active', 400);
    }

    // Fase 74-07: frequency cap / once-per-contact (atrás de flag, default OFF).
    // Só no path REAL (não resume, não simulate) e só se a automação tem config de cap.
    // capContactId guardado para gravar o run após sucesso.
    let capContactId: string | null = null;
    if (!resumeFromNodeId && !simulate && (automation.once_per_contact || automation.cooldown_minutes != null)) {
      const { data: orgRow } = await supabase
        .from('organizations_crmecoup')
        .select('feature_flags')
        .eq('id', automation.org_id)
        .single();
      const flagVal = orgRow?.feature_flags?.automation_frequency_cap;
      const capEnabled = flagVal === true || flagVal === 'true';
      if (capEnabled) {
        const contactId = context?.contact?.id || context?.trigger_data?.contact_id || trigger_data?.contact_id || null;
        if (contactId) {
          const { data: canRun } = await supabase.rpc('automation_can_run_for_contact', {
            p_automation_id: automation_id,
            p_contact_id: contactId,
            p_once: automation.once_per_contact,
            p_cooldown: automation.cooldown_minutes,
          });
          if (canRun === false) {
            console.log(`🔁 [cap] skipped automation ${automation_id} for contact ${contactId}`);
            return new Response(
              JSON.stringify({ skipped: true, reason: 'frequency_cap' }),
              { headers: { ...corsH, 'Content-Type': 'application/json' }, status: 200 }
            );
          }
          capContactId = contactId; // grava o run após sucesso
        }
      }
    }

    // 2. Buscar nodes e edges
    const { data: nodes, error: nodesError } = await supabase
      .from('automation_nodes_crmecoup')
      .select('*')
      .eq('automation_id', automation_id)
      .order('created_at');

    const { data: edges, error: edgesError } = await supabase
      .from('automation_edges_crmecoup')
      .select('*')
      .eq('automation_id', automation_id);

    if (nodesError || edgesError) {
      throw new Error('Failed to load automation structure');
    }

    // 3. Criar ou reutilizar registro de execução
    let execution;
    if (execution_id) {
      // Reutilizar execução existente (vinda do trigger)
      const { data: existingExecution, error: fetchError } = await supabase
        .from('automation_executions_crmecoup')
        .select('*')
        .eq('id', execution_id)
        .single();

      if (fetchError || !existingExecution) {
        throw new Error(`Execution ${execution_id} not found: ${fetchError?.message}`);
      }

      // Atualizar para running
      const { data: updatedExecution, error: updateError } = await supabase
        .from('automation_executions_crmecoup')
        .update({
          status: 'running',
          total_nodes: nodes?.length || 0,
        })
        .eq('id', execution_id)
        .select()
        .single();

      if (updateError) {
        throw new Error(`Failed to update execution: ${updateError.message}`);
      }

      execution = updatedExecution;
    } else {
      // Criar nova execução (manual trigger)
      const { data: newExecution, error: executionError } = await supabase
        .from('automation_executions_crmecoup')
        .insert({
          automation_id,
          org_id: automation.org_id,
          trigger_data,
          context_data: context || {},
          status: 'running',
          total_nodes: nodes?.length || 0,
          is_simulation: simulate, // Fase 74-02: distingue dry-run no histórico
        })
        .select()
        .single();

      if (executionError || !newExecution) {
        throw new Error(`Failed to create execution: ${executionError?.message}`);
      }

      execution = newExecution;
    }

    // 4. Executar automação
    // Ao retomar (resume_from_node_id presente), restaurar contexto do snapshot
    // gravado quando pausamos. Snapshot preserva variables/contact/deal/etc.
    let executionContext: ExecutionContext;
    if (resumeFromNodeId && execution?.context_snapshot) {
      const snap = execution.context_snapshot || {};
      // IMPORTANTE: variables sao MERGED — caller (ex: ai_question webhook resume)
      // pode passar campos extraidos NOVOS no context.variables que devem ter
      // prioridade sobre o snapshot antigo.
      executionContext = {
        trigger_data: snap.trigger_data ?? trigger_data ?? {},
        contact: snap.contact ?? context?.contact,
        message: snap.message ?? context?.message,
        deal: snap.deal ?? context?.deal,
        user: snap.user ?? context?.user,
        // Fase 85 Onda 5: conversation também é restaurada (nodes pós-wait podem lê-la).
        conversation: snap.conversation ?? context?.conversation,
        variables: { ...(snap.variables || {}), ...(context?.variables || {}) },
        channel_id: snap.channel_id ?? context?.channel?.id ?? context?.message?.channel_id,
        channel_type: snap.channel_type ?? context?.channel?.type ?? 'whatsapp',
        simulate, // Fase 74-02
      };
      // Fase 104: sinais de resume lidos do trigger_data CRU do body (o snapshot restaurado
      // tem precedencia sobre trigger_data e engolia answer_received/timeout_no_answer).
      executionContext.conversation_state = snap.conversation_state ?? undefined;
      executionContext.resume_signal = {
        answer_received: trigger_data?.answer_received === true,
        timeout_no_answer: trigger_data?.timeout_no_answer === true,
        raw_answer: typeof trigger_data?.raw_answer === 'string' ? trigger_data.raw_answer : (context?.variables?.raw_answer ?? null),
        interactive_id: trigger_data?.interactive_id ?? null,
        interactive_title: trigger_data?.interactive_title ?? null,
      };
      console.log(`▶️  Resuming execution ${execution.id} from node ${resumeFromNodeId}`);
      console.log(`   variables (merged): ${Object.keys(executionContext.variables).join(', ') || '(empty)'}`);
    } else {
      executionContext = {
        trigger_data,
        ...context,
        variables: {},
        // IMPORTANTE: Adicionar channel_id e channel_type do contexto se disponível
        channel_id: context?.channel?.id || context?.message?.channel_id,
        channel_type: context?.channel?.type || 'whatsapp', // Assumir WhatsApp por padrão
        simulate, // Fase 74-02
      };
    }

    // Fase 85 Onda 5: org_id é fixo por automação e SEMPRE confiável. Antes o resume reconstruía
    // o contexto sem org_id → nodes pós-wait (update_contact/update_custom_field) faziam
    // .eq('org_id', undefined) e quebravam com "invalid input syntax for uuid". Garantir aqui.
    executionContext.org_id = automation.org_id;
    // Fase 101-04b: automation_id fixo por execução (mesma âncora do org_id acima),
    // usado pela condição frequency_cap para contar execuções da PRÓPRIA automação.
    executionContext.automation_id = automation_id;

    const result = await executeAutomation(
      supabase,
      execution.id,
      nodes || [],
      edges || [],
      executionContext,
      resumeFromNodeId, // undefined na primeira execução; uuid quando retomando
      // Fase 104 GAP2: escolha de branch no resume (ex.: clique num botao do conversation).
      typeof trigger_data?.resume_source_handle === 'string' ? trigger_data.resume_source_handle : undefined
    );

    // 5. Atualizar status da execução
    //
    // Se o fluxo pausou (wait_until_time → pause_propagation), o próprio
    // handler já gravou status='paused'. Não sobrescrever aqui.
    const { data: currentExec } = await supabase
      .from('automation_executions_crmecoup')
      .select('status, completed_nodes, failed_nodes, skipped_nodes')
      .eq('id', execution.id)
      .maybeSingle();

    if (currentExec?.status !== 'paused') {
      // Fase 85 Onda 5: recontar do log de nós (autoritativo). Os contadores em memória são
      // zerados por invocação; ao retomar de um wait, cobririam só o trecho pós-pause e o pause
      // nunca persiste os pré-pause → o agregado mentia. O log automation_node_executions tem
      // todos os nós (pré e pós). Fallback pros contadores em memória se a leitura falhar.
      let completedNodes = result.completed_nodes;
      let failedNodes = result.failed_nodes;
      if (resumeFromNodeId) {
        const { data: nodeStats } = await supabase
          .from('automation_node_executions_crmecoup')
          .select('status')
          .eq('execution_id', execution.id);
        if (Array.isArray(nodeStats)) {
          completedNodes = nodeStats.filter((n: { status: string }) => n.status === 'completed').length;
          failedNodes = nodeStats.filter((n: { status: string }) => n.status === 'failed').length;
        }
      }
      await supabase
        .from('automation_executions_crmecoup')
        .update({
          status: result.success ? 'completed' : 'failed',
          completed_at: new Date().toISOString(),
          completed_nodes: completedNodes,
          failed_nodes: failedNodes,
          skipped_nodes: result.skipped_nodes,
          error_message: result.error_message,
        })
        .eq('id', execution.id);

      // 6. Atualizar contadores da automação (só conta execução terminal)
      //    Fase 74-02: dry-run NÃO conta nas métricas reais da automação.
      if (!simulate) {
        await supabase.rpc('increment_automation_stats', {
          p_automation_id: automation_id,
          p_success: result.success,
        });
      }

      // Fase 74-07: grava o run por contato (frequency cap) após execução terminal real.
      // Upsert atômico com incremento via RPC (evita race no run_count).
      if (capContactId && result.success) {
        await supabase.rpc('record_automation_contact_run', {
          p_org_id: automation.org_id,
          p_automation_id: automation_id,
          p_contact_id: capContactId,
        });
      }
    } else {
      console.log(`⏸️  Execution ${execution.id} is paused — deferred final status update.`);
      // Fase 100-04 ENG-04: once_per_contact/cooldown vale mesmo com wait antes do complete.
      // capContactId só é setado no path inicial (não-resume, ver linha ~213) → aqui é o
      // momento de gravar quando a MESMA invocação pausa antes de completar (sem isso, uma
      // automação com delay nunca registrava o run e re-disparava pro mesmo contato durante
      // a espera). RPC é upsert idempotente (mesma usada no bloco terminal acima) — uma
      // invocação ou pausa ou completa, nunca as duas, então sem gravação dupla. No resume,
      // capContactId é null (não é o path inicial) → o terminal (bloco acima) não regrava.
      if (capContactId) {
        await supabase.rpc('record_automation_contact_run', {
          p_org_id: automation.org_id,
          p_automation_id: automation_id,
          p_contact_id: capContactId,
        });
      }
    }

    return new Response(
      JSON.stringify({
        success: result.success,
        execution_id: execution.id,
        completed_nodes: result.completed_nodes,
        failed_nodes: result.failed_nodes,
        logs: result.logs,
      }),
      {
        headers: { ...corsH, 'Content-Type': 'application/json' },
        status: 200,
      }
    );
  } catch (error) {
    console.error('❌ Automation execution failed:', error);
    const status = error instanceof ExecutorHttpError ? error.status : 500;
    return new Response(
      JSON.stringify({ error: sanitizeError(error) }),
      {
        headers: { ...corsH, 'Content-Type': 'application/json' },
        status,
      }
    );
  }
});

// =====================================================
// EXECUTOR PRINCIPAL
// =====================================================

async function executeAutomation(
  supabase: any,
  executionId: string,
  nodes: AutomationNode[],
  edges: AutomationEdge[],
  context: ExecutionContext,
  resumeFromNodeId?: string,
  // Fase 104 GAP2: handle escolhido no resume (ex.: clique num botao do conversation).
  resumeSourceHandle?: string
) {
  const logs: any[] = [];
  const counters = { completedNodes: 0, failedNodes: 0, skippedNodes: 0 };

  try {
    // Fase 100-04 ENG-02: pre-check de ciclo ANTES de rodar (fluxo normal E resume).
    // Complementa o guard runtime (path-set) do executeNode — um pega ciclos que a
    // recursão nunca alcançaria isolado (ex: sub-grafo desconexo do trigger), o outro
    // pega back-edges dentro do caminho realmente percorrido.
    const cyc = detectCycle(
      nodes as { id: string }[],
      edges as { source_node_id: string; target_node_id: string }[]
    );
    if (cyc.hasCycle) {
      throw new Error(`ciclo detectado no nó ${cyc.cycleNodeId} (fluxo cíclico não é executável)`);
    }

    if (resumeFromNodeId) {
      // Resume: pular trigger + o próprio wait_until_time; começar pelos
      // nós target das edges que saem do resume_from_node_id.
      const resumeNode = nodes.find((n) => n.id === resumeFromNodeId);
      if (!resumeNode) {
        throw new Error(`resume node ${resumeFromNodeId} not found in automation`);
      }

      // Fase 104: nó conversation (e, Onda 2, send_message com buttons) pausado
      // RE-EXECUTA o próprio nó — ele decide (via decideConversationResume) se avança
      // pro próximo step, re-pergunta ou sai por um branch (botão clicado/timeout), e
      // o executeNode normal cuida do roteamento. Nós sem conversation_state (o caso
      // comum de todo resto) seguem o caminho de edges abaixo, intocado.
      if (MULTI_OUTPUT_ACTION_SUBTYPES.has(resumeNode.node_subtype) && context.conversation_state?.node_id === resumeFromNodeId) {
        await executeNode(
          supabase,
          executionId,
          resumeNode,
          nodes,
          edges,
          context,
          logs,
          counters,
          0,
          new Set<string>()
        );
        return {
          success: counters.failedNodes === 0,
          completed_nodes: counters.completedNodes,
          failed_nodes: counters.failedNodes,
          skipped_nodes: counters.skippedNodes,
          logs,
        };
      }

      // Fase 104 GAP2: resume com escolha de branch — mesma semantica do roteamento por
      // result.branch (selectEdgesForBranch e a fonte unica, red-green em conversationLogic.test.ts).
      const nextEdges = selectEdgesForBranch(
        edges.filter((e) => e.source_node_id === resumeFromNodeId),
        resumeSourceHandle ?? null
      );
      if (nextEdges.length === 0) {
        // wait_until_time sem edges a jusante — flow termina aqui sem erro.
        console.log(
          `▶️  Resume: node ${resumeFromNodeId} has no outgoing edges; flow complete.`
        );
      }

      for (const edge of nextEdges) {
        const nextNode = nodes.find((n) => n.id === edge.target_node_id);
        if (nextNode) {
          await executeNode(
            supabase,
            executionId,
            nextNode,
            nodes,
            edges,
            context,
            logs,
            counters,
            0,
            new Set<string>()
          );
        }
      }
    } else {
      // Fluxo normal: começa no trigger.
      const triggerNode = nodes.find((n) => n.node_type === 'trigger');
      if (!triggerNode) {
        throw new Error('No trigger node found');
      }

      await executeNode(
        supabase,
        executionId,
        triggerNode,
        nodes,
        edges,
        context,
        logs,
        counters,
        0,
        new Set<string>()
      );
    }

    return {
      success: counters.failedNodes === 0,
      completed_nodes: counters.completedNodes,
      failed_nodes: counters.failedNodes,
      skipped_nodes: counters.skippedNodes,
      logs,
    };
  } catch (error) {
    return {
      success: false,
      completed_nodes: counters.completedNodes,
      failed_nodes: counters.failedNodes + 1,
      skipped_nodes: counters.skippedNodes,
      error_message: (error as Error).message,
      logs,
    };
  }
}

// Fase 104 GAP3: actions com saída MÚLTIPLA (precisam escolher branch como as condições).
// ONDA3 AUT-13 fix (histórico) preservado via shouldRouteByBranch/selectEdgesForBranch.
// Fase 104-02: send_message com buttons roteia branch (clique/timeout/default)
// Fase 104-05c: for_each entra aqui (não em BOOLEAN_BRANCH) — roteia por result.branch='done'
// via o mesmo gate genérico da O1 (shouldRouteByBranch/selectEdgesForBranch).
// Fase 107-02c: send_template com buttons roteia branch (clique/timeout/default)
const MULTI_OUTPUT_ACTION_SUBTYPES = new Set<string>(['conversation', 'send_message', 'for_each', 'send_template']);

// =====================================================
// EXECUTAR NÓ INDIVIDUAL
// =====================================================

async function executeNode(
  supabase: any,
  executionId: string,
  node: AutomationNode,
  allNodes: AutomationNode[],
  allEdges: AutomationEdge[],
  context: ExecutionContext,
  logs: any[],
  counters: { completedNodes: number; failedNodes: number; skippedNodes: number },
  // Fase 68-05 AUTOMACOES-24/30: contador local de tentativas (nunca persistido → sem loop infinito)
  attempt = 0,
  // Fase 100-04 ENG-02: guard runtime de ciclo — nós visitados no CAMINHO atual (recursion
  // stack), não no grafo inteiro. Cada ramo recebe seu próprio Set (diamante/merge não é
  // falso-positivo); só um back-edge dentro do MESMO ramo aborta.
  branchPath: Set<string> = new Set()
): Promise<'continue' | 'stop' | 'pause'> {
  const startTime = Date.now();

  console.log(`▶️  Executing node: ${node.node_type}/${node.node_subtype}`);

  // Fase 100-04 ENG-02: guard runtime — se este nó já está no caminho corrente (ancestral
  // direto na recursão), é um back-edge = ciclo. O pre-check em executeAutomation cobre o
  // grafo estático; este guard cobre o caminho realmente percorrido em runtime (inclusive
  // no resume, que reentra a partir de um nó no meio do fluxo).
  if (branchPath.has(node.id)) {
    throw new Error(`ciclo detectado no nó ${node.node_subtype} (${node.id})`);
  }

  // Fase 74-01: validacao WARN-only (NUNCA bloqueia execucao)
  const _schemaValidation = validateNodeConfig(node.node_subtype, node.config);
  if (!_schemaValidation.ok) {
    console.warn(`⚠️  [schema-warn] node ${node.node_subtype} (${node.id}) config divergente do schema: ${_schemaValidation.issues?.join('; ')}`);
  }

  // Criar log de execução do nó
  const { data: nodeExecution } = await supabase
    .from('automation_node_executions_crmecoup')
    .insert({
      execution_id: executionId,
      node_id: node.id,
      status: 'running',
      started_at: new Date().toISOString(),
    })
    .select()
    .single();

  try {
    let result: any;

    switch (node.node_type) {
      case 'trigger':
        result = await executeTrigger(node, context);
        break;
      case 'condition':
        result = await executeCondition(supabase, node, context);
        break;
      case 'action':
        // Fase 104-05c: for_each é controle de fluxo (itera o corpo via executeNode), não
        // uma action de side-effect único — dispatch dedicado, fora de executeAction.
        if (node.node_subtype === 'for_each') {
          result = await executeForEach(supabase, executionId, node, allNodes, allEdges, context, logs, counters, branchPath);
        } else {
          result = await executeAction(supabase, node, context, executionId, nodeExecution?.id);
        }
        break;
      case 'delay':
        result = await executeDelay(supabase, node, context, executionId);
        break;
      case 'utility':
        result = await executeUtility(node, context);
        break;
      default:
        throw new Error(`Unknown node type: ${node.node_type}`);
    }

    const duration = Date.now() - startTime;

    // Atualizar execução do nó
    await supabase
      .from('automation_node_executions_crmecoup')
      .update({
        status: 'completed',
        output_data: result.output || {},
        completed_at: new Date().toISOString(),
        duration_ms: duration,
      })
      .eq('id', nodeExecution.id);

    counters.completedNodes++;

    logs.push({
      node_id: node.id,
      node_type: node.node_type,
      node_subtype: node.node_subtype,
      status: 'completed',
      duration_ms: duration,
      output: result.output,
    });

    // Stop node: sinaliza fim de fluxo limpo — marca execução como completed,
    // não lança erro, não percorre próximos edges.
    if (result.stop_propagation === true) {
      // Fase 85 Onda 5: NÃO sobrescrever uma execução 'paused' (um branch paralelo pode ter
      // pausado num wait). Sem o guard, o stop de um irmão marcava completed e matava o resume
      // do branch pausado (o cron só retoma status='paused').
      await supabase
        .from('automation_executions_crmecoup')
        .update({
          status: 'completed',
          completed_at: new Date().toISOString(),
        })
        .eq('id', executionId)
        .neq('status', 'paused');
      console.log(`🛑 Stop propagation: execution ${executionId} marked as completed.`);
      // Fase 100-04 ENG-03: 'stop' é um SINAL — o caller (for-loop de irmãos) aborta ao
      // recebê-lo, em vez de continuar disparando irmãos depois que a execução já foi
      // marcada 'completed'.
      return 'stop';
    }

    // Pause propagation (wait_until_time): execução já foi gravada como
    // 'paused' pelo próprio handler. Parar recursão SEM marcar completed/failed.
    // O cron job 'resume-paused-executions' retoma quando resume_at vencer.
    if (result.pause_propagation === true) {
      console.log(`⏸️  Pause propagation: execution ${executionId} waiting for resume.`);
      // Fase 100-04 ENG-03: 'pause' NÃO aborta o laço de irmãos — um branch paralelo
      // pausado num wait não deve impedir os outros branches de continuar.
      return 'pause';
    }

    // Encontrar próximos nós
    const nextEdges = allEdges.filter((e) => e.source_node_id === node.id);

    // Para condições e actions multi-saída (Fase 104 GAP3), escolher o caminho correto.
    // shouldRouteByBranch/selectEdgesForBranch são a fonte única (red-green em
    // conversationLogic.test.ts) — comportamento idêntico ao roteamento histórico
    // (ONDA3 AUT-13: edge 'default' só quando nenhum case específico casou;
    // backward-compat if_else true/false intacto).
    let selectedEdges = nextEdges;
    if (shouldRouteByBranch(node.node_type, node.node_subtype, MULTI_OUTPUT_ACTION_SUBTYPES) && result.branch) {
      selectedEdges = selectEdgesForBranch(nextEdges, result.branch);
    }

    // Executar próximos nós
    // Fase 100-04 ENG-03: 'stop' num irmão aborta o laço (não dispara os próximos irmãos —
    // a execução já foi marcada 'completed' por quem sinalizou stop). 'pause' NÃO aborta:
    // um branch paralelo pausado num wait não impede os outros branches de rodar.
    for (const edge of selectedEdges) {
      const nextNode = allNodes.find((n) => n.id === edge.target_node_id);
      if (nextNode) {
        // Fase 100-04 ENG-02: cada ramo recebe um Set NOVO (cópia do caminho do pai + o
        // nó atual) — não muta o Set do irmão. Diamante/merge continua permitido; só um
        // back-edge dentro do MESMO ramo (revisitar um nó já no caminho) aborta.
        const sig = await executeNode(supabase, executionId, nextNode, allNodes, allEdges, context, logs, counters, 0, new Set(branchPath).add(node.id));
        if (sig === 'stop') return 'stop';
      }
    }

    return 'continue';
  } catch (error) {
    const duration = Date.now() - startTime;

    await supabase
      .from('automation_node_executions_crmecoup')
      .update({
        status: 'failed',
        error_message: error instanceof Error ? error.message : String(error),
        completed_at: new Date().toISOString(),
        duration_ms: duration,
      })
      .eq('id', nodeExecution.id);

    counters.failedNodes++;

    logs.push({
      node_id: node.id,
      node_type: node.node_type,
      node_subtype: node.node_subtype,
      status: 'failed',
      duration_ms: duration,
      error: error instanceof Error ? error.message : String(error),
    });

    // Fase 68-05 AUTOMACOES-24/30: retry com contador local (evita loop infinito)
    // max_retries da config do nó, com teto absoluto de 5 tentativas
    const maxRetries = Math.min(Number(node.config.max_retries) || 3, 5);
    if (node.config.retry_on_error && attempt < maxRetries) {
      console.log(`🔄 Retrying node ${node.id} (attempt ${attempt + 1}/${maxRetries})...`);
      await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1))); // backoff linear
      return executeNode(supabase, executionId, node, allNodes, allEdges, context, logs, counters, attempt + 1, branchPath);
    }

    throw error;
  }
}

// =====================================================
// HELPERS DE IA
// =====================================================

// Fase 65-03 (IA-02): escolha deterministica de config de IA p/ org com 2+ providers ativos.
// Criterio: provider preferido (explicito do no) > config ativa mais recente (updated_at DESC).
async function pickActiveAIConfig(supabase: any, orgId: string, preferredProvider?: string | null) {
  if (preferredProvider) {
    const { data } = await supabase
      .from('ai_configurations_crmecoup').select('*')
      .eq('org_id', orgId).eq('is_active', true).eq('provider', preferredProvider)
      .order('updated_at', { ascending: false }).limit(1).maybeSingle();
    if (data) return data;
    console.log(`  ⚠️  Sem config ativa do provider preferido '${preferredProvider}', usando a mais recente`);
  }
  const { data, error } = await supabase
    .from('ai_configurations_crmecoup').select('*')
    .eq('org_id', orgId).eq('is_active', true)
    .order('updated_at', { ascending: false }).order('id', { ascending: false })
    .limit(1).maybeSingle();
  if (error || !data) {
    throw new Error('Nenhuma configuração de IA ativa encontrada para esta organização');
  }
  return data;
}

// =====================================================
// EXECUTORES POR TIPO DE NÓ
// =====================================================

async function executeTrigger(node: AutomationNode, context: ExecutionContext) {
  console.log(`  ✓ Trigger: ${node.node_subtype}`);
  return { output: { triggered: true } };
}

// Fase 101-01: resolve org_id + id da entidade-alvo (contact/conversation/deal) a partir do
// ExecutionContext, de forma graceful — nunca lança. Entidade ausente => caller retorna 'false'.
function resolveConditionEntity(context: ExecutionContext, scope: string): { orgId?: string; entityId?: string } {
  const orgId = context.org_id || context.trigger_data?.org_id || context.contact?.org_id;
  const entityId = scope === 'conversation' ? context.conversation?.id
    : scope === 'deal' ? (context.deal?.id || context.variables?.last_deal_id) : context.contact?.id;
  return { orgId, entityId };
}

// Fase 101-04b: resolve a conversa alvo das condições de mensagem/entrega (contexto,
// senão a mais recente do contato, org-scoped). Diferente de resolveConditionEntity
// (que só lê context.conversation?.id): aqui há fallback de SELECT porque triggers
// sem conversa no contexto (ex: deal_created, scheduled) ainda precisam localizar
// a conversa do contato para as condições de mensagem/entrega.
async function resolveConversationIdForCondition(
  supabase: any, context: ExecutionContext, orgId?: string
): Promise<string | null> {
  if (context.conversation?.id) return context.conversation.id;
  const contactId = context.contact?.id || context.trigger_data?.contact_id;
  if (!orgId || !contactId) return null;
  const { data } = await supabase
    .from('conversations_crmecoup').select('id')
    .eq('org_id', orgId).eq('contact_id', contactId)
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  return data?.id ?? null;
}

async function executeCondition(supabase: any, node: AutomationNode, context: ExecutionContext) {
  const config = node.config;

  switch (node.node_subtype) {
    case 'if_else': {
      const result = evaluateCondition(config, context);
      console.log(`  ✓ Condition if_else: ${result ? 'true' : 'false'}`);
      return { branch: result ? 'true' : 'false', output: { result } };
    }

    case 'text_contains': {
      // ONDA0 AUT-01: aceitar config do form (field_path, keywords STRING, match_mode, case_sensitive)
      // e legado (field, keywords ARRAY).
      // Fase 85 Onda 4: field_path (do form) vence o alias legado 'field' do defaultConfig.
      const rawText = getValueFromContext(config.field_path || config.field || 'message.body', context);
      const text = String(rawText ?? '');
      const keywords = normalizeKeywords(config.keywords);
      const matchMode = config.match_mode || 'any';
      const norm = (s: string) => foldForMatch(s, !!config.case_sensitive);
      const matchesKw = (kw: string) =>
        matchMode === 'exact' ? norm(text).trim() === norm(kw).trim() : norm(text).includes(norm(kw));
      const result =
        keywords.length > 0 &&
        (matchMode === 'all' ? keywords.every(matchesKw) : keywords.some(matchesKw));
      console.log(`  ✓ Condition text_contains (${matchMode}): ${result}`);
      return { branch: result ? 'true' : 'false', output: { result } };
    }

    case 'business_hours': {
      // ONDA0 AUT-01: aceitar config do form (time_type/hour_start/hour_end/days_of_week)
      // E legado (start_time/end_time/weekdays), avaliando no timezone da org.
      let timezone: string | undefined = config.timezone;
      const orgId = context.org_id;
      if (!timezone && orgId) {
        const { data: org } = await supabase
          .from('organizations_crmecoup')
          .select('timezone')
          .eq('id', orgId)
          .single();
        timezone = org?.timezone || undefined;
      }
      timezone = timezone || 'America/Sao_Paulo';
      const nowTz = getZonedNowParts(timezone); // { day, hour, minute, dateISO }

      let result: boolean;
      if (config.time_type === 'day_of_week') {
        const days: number[] = config.days_of_week ?? config.weekdays ?? [];
        result = days.includes(nowTz.day);
      } else if (config.time_type === 'date_range') {
        result =
          (!config.date_start || nowTz.dateISO >= config.date_start) &&
          (!config.date_end || nowTz.dateISO <= config.date_end);
      } else {
        // time_type === 'hour' (form) ou config legada sem time_type
        const startMin = parseHHMM(config.hour_start ?? config.start_time ?? '09:00');
        const endMin = parseHHMM(config.hour_end ?? config.end_time ?? '18:00');
        const days: number[] | null = config.days_of_week ?? config.weekdays ?? null;
        const inDay = days ? days.includes(nowTz.day) : true;
        const nowMin = nowTz.hour * 60 + nowTz.minute;
        result = inDay && isWithinHourWindow(nowMin, startMin, endMin);
      }
      console.log(`  ✓ Condition business_hours (tz=${timezone}): ${result}`);
      return { branch: result ? 'true' : 'false', output: { result, timezone } };
    }

    case 'ai_agent_handoff': {
      console.log(`  🔀 Condition ai_agent_handoff: Transferindo entre agents...`);

      // Determinar estratégia de handoff
      const strategy = config.handoff_strategy || 'intent';
      const intentRoutes = config.intent_routes || [];
      const routingVariable = config.routing_variable || 'detected_intent';
      // Fase 85 Onda 4: branch estável 'default' quando não há agente configurado (antes
      // 'general_agent' fantasma, sem handle no canvas → o fluxo morria em silêncio).
      const defaultAgent = config.default_agent || 'default';

      let targetAgent = defaultAgent;
      let matchedRoute = null;

      console.log(`  📋 Estratégia: ${strategy}`);

      if (strategy === 'intent') {
        // Buscar valor da variável de contexto (geralmente vem de AI Intent Detection)
        const detectedIntent = context.variables[routingVariable];

        console.log(`  🎯 Intent detectado: "${detectedIntent}"`);

        if (detectedIntent && intentRoutes.length > 0) {
          // Buscar rota que corresponde à intenção
          const route = intentRoutes.find((r: any) => r.intent === detectedIntent);

          if (route) {
            targetAgent = route.target_agent;
            matchedRoute = route;
            console.log(`  ✅ Rota encontrada: ${detectedIntent} → ${targetAgent}`);
          } else {
            console.log(`  ⚠️  Nenhuma rota para intent "${detectedIntent}", usando default: ${defaultAgent}`);
          }
        } else {
          console.log(`  ℹ️  Intent não detectado ou sem rotas configuradas, usando default: ${defaultAgent}`);
        }
      } else if (strategy === 'manual') {
        // Buscar diretamente o valor da variável como nome do agent
        const manualAgent = context.variables[routingVariable];
        if (manualAgent && typeof manualAgent === 'string') {
          targetAgent = manualAgent;
          console.log(`  ✅ Handoff manual: ${targetAgent}`);
        } else {
          console.log(`  ⚠️  Variável "${routingVariable}" não encontrada, usando default: ${defaultAgent}`);
        }
      } else if (strategy === 'auto') {
        // Auto: usa IA para decidir qual agent (futuro)
        console.log(`  ⚠️  Auto strategy não implementado ainda, usando default: ${defaultAgent}`);
      }

      // Salvar informações de handoff no contexto
      const handoffInfo = {
        from_node: node.id,
        to_agent: targetAgent,
        strategy: strategy,
        matched_route: matchedRoute,
        routing_variable: routingVariable,
        routing_value: context.variables[routingVariable],
        timestamp: new Date().toISOString(),
      };

      const handoffVarName = config.save_handoff_to || 'handoff_info';
      context.variables[handoffVarName] = handoffInfo;
      context.variables['current_agent'] = targetAgent;

      // Se pass_conversation_history está habilitado, preparar histórico
      if (config.pass_conversation_history) {
        const maxMessages = config.max_history_messages || 10;
        console.log(`  📝 Passando histórico de conversa (últimas ${maxMessages} mensagens)`);

        // Buscar org_id para pegar histórico
        const orgId = context.trigger_data?.org_id || context.contact?.org_id;

        if (orgId && context.contact?.id) {
          try {
            const { data: history, error: historyError } = await supabase
              .from('ai_conversation_history_crmecoup')
              .select('messages_json')
              .eq('org_id', orgId)
              .eq('contact_id', context.contact.id)
              .order('updated_at', { ascending: false })
              .limit(1)
              .single();

            if (!historyError && history && history.messages_json) {
              // Pegar últimas N mensagens
              const messages = Array.isArray(history.messages_json)
                ? history.messages_json.slice(-maxMessages)
                : [];

              context.variables['conversation_history'] = messages;
              console.log(`  ✅ ${messages.length} mensagens carregadas no contexto`);
            }
          } catch (error) {
            console.error(`  ⚠️  Erro ao carregar histórico:`, error);
          }
        }
      }

      // Retornar branch = nome do agent de destino
      console.log(`  🎯 Handoff para: ${targetAgent}`);

      return {
        branch: targetAgent,
        output: handoffInfo,
      };
    }

    case 'ai_intent': {
      console.log(`  🧠 Condition ai_intent: Detectando intenção do usuário...`);

      // Buscar configuração de IA ativa da organização
      const orgId = context.trigger_data?.org_id || context.contact?.org_id;
      if (!orgId) {
        throw new Error('org_id não encontrado no contexto');
      }

      // Fase 65-03 (IA-02): pickActiveAIConfig — deterministico com 2+ providers ativos
      const aiConfig = await pickActiveAIConfig(supabase, orgId, config.provider || null);

      // Obter mensagem do usuário
      const userMessage = interpolateTemplate(
        config.user_message || '{{message.body}}',
        context
      );

      // Preparar lista de intenções configuradas
      const intents = config.intents || [];
      if (intents.length === 0) {
        console.log(`  ⚠️  Nenhuma intenção configurada, retornando 'outros'`);
        return {
          branch: 'outros',
          output: {
            intent: 'outros',
            confidence: 0,
            message: 'Nenhuma intenção configurada'
          }
        };
      }

      // Construir prompt para classificação de intenção
      const intentDescriptions = intents
        .map((intent: any, idx: number) => `${idx + 1}. ${intent.name}: ${intent.description}`)
        .join('\n');

      const systemPrompt = `Você é um classificador de intenções. Analise a mensagem do usuário e identifique qual das seguintes intenções melhor se aplica:

${intentDescriptions}

Responda APENAS com um JSON no seguinte formato:
{
  "intent": "nome_da_intencao",
  "confidence": 0.95
}

Onde:
- "intent" é o nome exato de uma das intenções listadas acima
- "confidence" é um número entre 0 e 1 indicando sua confiança na classificação

Se nenhuma intenção se aplicar bem, use "outros" com baixa confiança.`;

      const messages = [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: `Mensagem do usuário: "${userMessage}"` }
      ];

      console.log(`  📝 User Message: "${userMessage.substring(0, 50)}..."`);
      console.log(`  🎯 ${intents.length} intenções configuradas`);

      // Chamar Edge Function para classificação (sem tools, resposta JSON)
      // Fase 65-03 (IA-02): provider ja foi escolhido pelo pickActiveAIConfig; model barato
      // por provider (gpt-4o-mini so para openai; com claude/gemini usar o model da config).
      // Fase 85 Onda 2: se o form escolheu um model explícito (config.model), honrar.
      const intentModel = config.model
        || (aiConfig.provider === 'openai' ? 'gpt-4o-mini' : aiConfig.model_name);
      const { data: aiResponse, error: aiError } = await supabase.functions.invoke('ai-chat-completion', {
        body: {
          provider: aiConfig.provider,
          model: intentModel,
          messages: messages,
          org_id: orgId,
          max_tokens: 100,
          temperature: 0.2, // Baixa temperatura para respostas determinísticas
          response_format: { type: 'json_object' }, // Forçar JSON
        }
      });

      if (aiError) {
        console.error(`  ❌ Erro ao chamar IA:`, aiError);
        throw new Error(`Erro ao detectar intenção: ${aiError.message}`);
      }

      let detectedIntent = 'outros';
      let confidence = 0;

      try {
        const aiResponseText = aiResponse?.response || aiResponse?.content || '{}';
        const parsed = JSON.parse(aiResponseText);

        detectedIntent = parsed.intent || 'outros';
        confidence = parseFloat(parsed.confidence || 0);

        console.log(`  ✅ Intenção detectada: "${detectedIntent}" (confiança: ${(confidence * 100).toFixed(1)}%)`);
      } catch (parseError) {
        console.error(`  ❌ Erro ao parsear resposta da IA:`, parseError);
        detectedIntent = 'outros';
        confidence = 0;
      }

      // Verificar threshold de confiança
      // Fase 85 Onda 2: nullish (??) — antes `|| 0.7` engolia o threshold=0 ("aceitar tudo").
      const confidenceThreshold = config.confidence_threshold ?? 0.7;

      if (confidence < confidenceThreshold) {
        console.log(`  ⚠️  Confiança abaixo do threshold (${confidence} < ${confidenceThreshold}), usando 'low_confidence'`);
        detectedIntent = 'low_confidence';
      }

      // Salvar em variáveis de contexto
      const intentVarName = config.save_intent_to || 'detected_intent';
      const confidenceVarName = config.save_confidence_to || 'intent_confidence';

      context.variables[intentVarName] = detectedIntent;
      context.variables[confidenceVarName] = confidence;

      // Retornar branch = nome da intenção detectada
      return {
        branch: detectedIntent,
        output: {
          intent: detectedIntent,
          confidence: confidence,
          user_message: userMessage
        }
      };
    }

    case 'channel_type': {
      // Fase 68-05 AUTOMACOES-21: normalizar aliases antes de comparar
      // aceita configs antigas salvas como 'instagram' (mapeia para 'ig')
      const CHANNEL_ALIASES: Record<string, string> = {
        instagram: 'ig',
        ig: 'ig',
        whatsapp: 'whatsapp',
        whatsapp_cloud: 'whatsapp_cloud',
        whatsapp_gupshup: 'whatsapp_gupshup',
      };
      const rawChannelType =
        context.channel_type ||
        (context as any).channel?.type ||
        (context.message as any)?.channel_type ||
        null;
      const channelType = rawChannelType ?? null;
      const allowed: string[] = Array.isArray(config.allowed_channels)
        ? config.allowed_channels
        : [];
      const normChannel = channelType ? (CHANNEL_ALIASES[channelType] ?? channelType) : null;
      const normAllowed = allowed.map((a) => CHANNEL_ALIASES[a] ?? a);
      const matches = normChannel ? normAllowed.includes(normChannel) : false;
      console.log(
        `  ✓ Condition channel_type: channel=${channelType}(norm=${normChannel}) allowed=[${allowed.join(',')}](norm=[${normAllowed.join(',')}]) → ${matches}`
      );
      return {
        branch: matches ? 'true' : 'false',
        output: { result: matches, channel_type: channelType, allowed_channels: allowed },
      };
    }

    case 'switch': {
      // Avalia config.field contra cases [{ value, handle }] e retorna handle do match
      // (ou config.default_handle / 'default' se nenhum case bater).
      const fieldPath = config.switch_field || config.field;
      const fieldValue = getValueFromContext(fieldPath, context);
      const cases: Array<{ value: any; handle: string }> = Array.isArray(config.cases)
        ? config.cases
        : [];
      const matched = cases.find((c: any) => String(c.value) === String(fieldValue));
      const branch = matched?.handle || config.default_handle || 'default';
      console.log(
        `  ✓ Condition switch: field=${fieldPath} value="${fieldValue}" → ${branch}`
      );
      return {
        branch,
        output: {
          matched_value: matched?.value ?? null,
          field_value: fieldValue,
          handle: branch,
        },
      };
    }

    case 'randomizer': {
      // Distribui aleatoriamente entre paths [{ handle, weight }] respeitando pesos.
      const paths: Array<{ handle: string; weight: number }> = Array.isArray(config.paths)
        ? config.paths
        : [];
      const total = paths.reduce(
        (s: number, p: any) => s + (Number(p.weight) || 0),
        0
      );
      if (paths.length === 0 || total === 0) {
        console.log(`  ⚠️  Condition randomizer: no paths/weights configured`);
        return {
          branch: 'default',
          output: { error: 'no_weights_configured', paths_count: paths.length },
        };
      }
      const r = Math.random() * total;
      let acc = 0;
      let chosen: any = paths[paths.length - 1];
      for (const p of paths) {
        acc += Number(p.weight) || 0;
        // Boundary `acc > r` (não `>=`): com `>=`, se Math.random() retornasse 0 exato,
        // um path de weight 0 em paths[0] seria escolhido (`0 >= 0`). `>` torna paths de
        // weight 0 inalcançáveis e é o boundary correto de amostragem ponderada (r < total).
        if (acc > r) {
          chosen = p;
          break;
        }
      }
      console.log(
        `  ✓ Condition randomizer: chosen=${chosen.handle} (weight=${chosen.weight}/${total})`
      );
      return {
        branch: chosen.handle,
        output: {
          chosen_handle: chosen.handle,
          chosen_weight: chosen.weight,
          total_weight: total,
        },
      };
    }

    // Fase 101-01 (#1): tag do contato/conversa/deal, modos any/all/none.
    case 'has_tag': {
      const scope = config.scope || 'contact';
      const { orgId, entityId } = resolveConditionEntity(context, scope);
      if (!orgId || !entityId) return { branch: 'false', output: { result: false, reason: 'missing_entity' } };
      const configuredIds: string[] = Array.isArray(config.tag_ids) ? [...config.tag_ids] : [];
      const wantedNames: string[] = Array.isArray(config.tag_names) ? config.tag_names.filter(Boolean) : [];
      if (wantedNames.length > 0) {
        const { data: tagRows } = await supabase.from('tags_crmecoup').select('id').eq('org_id', orgId).in('name', wantedNames);
        for (const t of tagRows || []) configuredIds.push(t.id);
      }
      const table = scope === 'conversation' ? 'conversation_tags_crmecoup' : scope === 'deal' ? 'deal_tags_crmecoup' : 'contact_tags_crmecoup';
      const fk = scope === 'conversation' ? 'conversation_id' : scope === 'deal' ? 'deal_id' : 'contact_id';
      const { data: rel } = await supabase.from(table).select('tag_id').eq('org_id', orgId).eq(fk, entityId);
      const present = (rel || []).map((r: any) => r.tag_id);
      const result = hasTagDecision(present, configuredIds, config.mode || 'any');
      console.log(`  ✓ has_tag (${scope}, ${config.mode || 'any'}): ${result}`);
      return { branch: result ? 'true' : 'false', output: { result, present_count: present.length, wanted_count: configuredIds.length } };
    }

    // Fase 101-01 (#4/#5): via deals_crmecoup.outcome (idx_deals_outcome), sem join a stages.
    case 'has_open_deal':
    case 'is_customer': {
      const orgId = context.org_id || context.trigger_data?.org_id || context.contact?.org_id;
      const contactId = context.contact?.id;
      const target = node.node_subtype === 'has_open_deal' ? 'open' : (config.outcome === 'lost' ? 'lost' : 'won');
      if (!orgId || !contactId) return { branch: 'false', output: { result: false, reason: 'missing_contact' } };
      let q = supabase.from('deals_crmecoup').select('id,outcome').eq('org_id', orgId).eq('contact_id', contactId).eq('outcome', target).limit(1);
      if (node.node_subtype === 'has_open_deal' && config.pipeline_id) q = q.eq('pipeline_id', config.pipeline_id);
      const { data } = await q;
      const result = anyDealWithOutcome(data, target);
      console.log(`  ✓ ${node.node_subtype} (${target}): ${result}`);
      return { branch: result ? 'true' : 'false', output: { result, outcome: target } };
    }

    // Fase 101-01 (#20): só math, sem SELECT (contact.created_at já no contexto).
    case 'contact_age': {
      const createdAt = context.contact?.created_at ?? getValueFromContext('contact.created_at', context);
      const result = contactAgeMatches(createdAt, config.operator || 'greater_than', Number(config.amount) || 0, config.unit || 'days', Date.now());
      return { branch: result ? 'true' : 'false', output: { result } };
    }

    // Fase 101-01 (#17): message.body casa regex, guard ReDoS na pura.
    case 'message_matches_regex': {
      const fieldPath = config.field_path || 'message.body';
      const text = String(getValueFromContext(fieldPath, context) ?? '');
      const { matched, error } = safeRegexTest(config.pattern, config.flags, text);
      if (error) console.warn(`  ⚠️  message_matches_regex: ${error}`);
      return { branch: matched ? 'true' : 'false', output: { result: matched, error } };
    }

    // Fase 101-02 (#6): deal do contato está em uma das etapas selecionadas. Multi-branch:
    // branch = stage_id (1o selecionado presente em algum deal, ordem do config) ou default_handle.
    case 'deal_in_stage': {
      const orgId = context.org_id || context.trigger_data?.org_id || context.contact?.org_id;
      const contactId = context.contact?.id;
      const selectedIds = (Array.isArray(config.stages) ? config.stages : [])
        .map((s: any) => s.stage_id)
        .filter(Boolean);
      const def = config.default_handle || 'default';
      if (!orgId || !contactId || selectedIds.length === 0) {
        return { branch: def, output: { result: false, reason: 'missing_context_or_config' } };
      }
      let q = supabase.from('deals_crmecoup').select('stage_id').eq('org_id', orgId).eq('contact_id', contactId);
      if (config.pipeline_id) q = q.eq('pipeline_id', config.pipeline_id);
      const { data: deals, error } = await q;
      if (error) {
        console.error('  deal_in_stage:', error.message);
        return { branch: def, output: { result: false, error: error.message } };
      }
      const branch = decideDealInStage((deals || []).map((d: any) => d.stage_id), selectedIds, def);
      console.log(`  ✓ deal_in_stage: branch=${branch} (deals_count=${deals?.length ?? 0})`);
      return { branch, output: { result: branch !== def, stage_id: branch, deals_count: deals?.length ?? 0 } };
    }

    // Fase 101-02 (#7): SUM/MAX de deals.value comparado ao limite, opcionalmente só outcome='open'.
    case 'deal_value_threshold': {
      const orgId = context.org_id || context.trigger_data?.org_id || context.contact?.org_id;
      const contactId = context.contact?.id;
      if (!orgId || !contactId) return { branch: 'false', output: { result: false, reason: 'no_contact' } };
      let q = supabase.from('deals_crmecoup').select('value').eq('org_id', orgId).eq('contact_id', contactId);
      if (config.only_open) q = q.eq('outcome', 'open');
      const { data: deals, error } = await q;
      if (error) {
        console.error('  deal_value_threshold:', error.message);
        return { branch: 'false', output: { result: false, error: error.message } };
      }
      const agg = aggregateValues(
        (deals || []).map((d: any) => Number(d.value)).filter((v: number) => !Number.isNaN(v)),
        config.agg === 'max' ? 'max' : 'sum'
      );
      const result = compareNumbers(agg, config.operator || 'greater_or_equal', Number(config.value) || 0);
      console.log(`  ✓ deal_value_threshold: agg=${agg} result=${result}`);
      return { branch: result ? 'true' : 'false', output: { result, aggregate: agg } };
    }

    // Fase 101-02 (#8): deal parado no estágio há > N (deals.updated_at), opcionalmente só abertos.
    case 'days_in_stage': {
      const orgId = context.org_id || context.trigger_data?.org_id || context.contact?.org_id;
      const contactId = context.contact?.id;
      if (!orgId || !contactId) return { branch: 'false', output: { result: false, reason: 'no_contact' } };
      let q = supabase.from('deals_crmecoup').select('updated_at').eq('org_id', orgId).eq('contact_id', contactId);
      if (config.only_open !== false) q = q.eq('outcome', 'open');
      const { data: deals, error } = await q;
      if (error) {
        console.error('  days_in_stage:', error.message);
        return { branch: 'false', output: { result: false, error: error.message } };
      }
      const result = anyElapsedExceeds(
        (deals || []).map((d: any) => d.updated_at),
        Number(config.amount) || 0,
        config.unit || 'days',
        Date.now()
      );
      console.log(`  ✓ days_in_stage: result=${result}`);
      return { branch: result ? 'true' : 'false', output: { result } };
    }

    // Fase 101-02 (#9): now() - MAX(deals.created_at) > N. Sem deals => false (conservador).
    case 'days_since_last_deal': {
      const orgId = context.org_id || context.trigger_data?.org_id || context.contact?.org_id;
      const contactId = context.contact?.id;
      if (!orgId || !contactId) return { branch: 'false', output: { result: false, reason: 'no_contact' } };
      const { data: deals, error } = await supabase
        .from('deals_crmecoup')
        .select('created_at')
        .eq('org_id', orgId)
        .eq('contact_id', contactId)
        .order('created_at', { ascending: false })
        .limit(1);
      if (error) {
        console.error('  days_since_last_deal:', error.message);
        return { branch: 'false', output: { result: false, error: error.message } };
      }
      const result = anyElapsedExceeds(
        (deals || []).map((d: any) => d.created_at),
        Number(config.amount) || 0,
        config.unit || 'days',
        Date.now()
      );
      console.log(`  ✓ days_since_last_deal: result=${result}`);
      return { branch: result ? 'true' : 'false', output: { result } };
    }

    // Fase 101-02 (#2): contato ganhou a tag X nos últimos N dias (contact_tags.added_at).
    case 'tag_added_recently': {
      const orgId = context.org_id || context.trigger_data?.org_id || context.contact?.org_id;
      const contactId = context.contact?.id;
      if (!orgId || !contactId || !config.tag_name) {
        return { branch: 'false', output: { result: false, reason: 'no_contact_or_config' } };
      }
      const tagName = interpolateTemplate(config.tag_name, context) || config.tag_name;
      const { data: tag } = await supabase.from('tags_crmecoup').select('id').eq('org_id', orgId).eq('name', tagName).maybeSingle();
      if (!tag) return { branch: 'false', output: { result: false, reason: 'tag_not_found' } };
      const { data: rels, error } = await supabase
        .from('contact_tags_crmecoup')
        .select('added_at')
        .eq('org_id', orgId)
        .eq('contact_id', contactId)
        .eq('tag_id', tag.id);
      if (error) {
        console.error('  tag_added_recently:', error.message);
        return { branch: 'false', output: { result: false, error: error.message } };
      }
      const result = anyWithinWindow(
        (rels || []).map((r: any) => r.added_at),
        Number(config.amount) || 0,
        config.unit || 'days',
        Date.now()
      );
      console.log(`  ✓ tag_added_recently (${tagName}): result=${result}`);
      return { branch: result ? 'true' : 'false', output: { result } };
    }

    // Fase 101-02 (#3): COUNT de tags do contato comparado ao limite.
    case 'tag_count': {
      const orgId = context.org_id || context.trigger_data?.org_id || context.contact?.org_id;
      const contactId = context.contact?.id;
      if (!orgId || !contactId) return { branch: 'false', output: { result: false, reason: 'no_contact' } };
      const { count, error } = await supabase
        .from('contact_tags_crmecoup')
        .select('tag_id', { count: 'exact', head: true })
        .eq('org_id', orgId)
        .eq('contact_id', contactId);
      if (error) {
        console.error('  tag_count:', error.message);
        return { branch: 'false', output: { result: false, error: error.message } };
      }
      const result = compareNumbers(count || 0, config.operator || 'greater_or_equal', Number(config.count) || 0);
      console.log(`  ✓ tag_count: count=${count} result=${result}`);
      return { branch: result ? 'true' : 'false', output: { result, count: count || 0 } };
    }

    // Fase 101-03 (#11): SLA de 1a resposta. SO-MATH sobre context.conversation (new_message injeta), zero SELECT.
    case 'sla_waiting': {
      const conv = context.conversation;
      if (!conv) return { branch: 'false', output: { result: false, reason: 'no_conversation' } };
      const amount = Number(config.amount ?? 15);
      const unit = (config.unit || 'minutes') as 'seconds' | 'minutes' | 'hours' | 'days';
      const d = decideSlaWaiting({ firstReplyAt: conv.first_reply_at ?? null, waitingSince: conv.waiting_since ?? null, amount, unit, nowMs: Date.now() });
      console.log(`  ✓ sla_waiting: breached=${d.breached} (${d.reason})`);
      return { branch: d.breached ? 'true' : 'false', output: { result: d.breached, reason: d.reason, amount, unit } };
    }

    // Fase 101-03 (#12): conversa parada. SO-MATH sobre context.conversation, zero SELECT.
    case 'conversation_idle': {
      const conv = context.conversation;
      if (!conv) return { branch: 'false', output: { result: false, reason: 'no_conversation' } };
      const amount = Number(config.amount ?? 24);
      const unit = (config.unit || 'hours') as 'seconds' | 'minutes' | 'hours' | 'days';
      const d = decideConversationIdle(conv.last_message_at ?? null, amount, unit, Date.now());
      console.log(`  ✓ conversation_idle: idle=${d.idle} (${d.reason})`);
      return { branch: d.idle ? 'true' : 'false', output: { result: d.idle, reason: d.reason, amount, unit } };
    }

    // Fase 101-03 (#13): nao-lida envelhecendo. SO-MATH sobre context.conversation, zero SELECT.
    case 'unread_aging': {
      const conv = context.conversation;
      if (!conv) return { branch: 'false', output: { result: false, reason: 'no_conversation' } };
      const amount = Number(config.amount ?? 30);
      const unit = (config.unit || 'minutes') as 'seconds' | 'minutes' | 'hours' | 'days';
      const d = decideUnreadAging(conv.is_read, conv.unread_count, conv.last_message_at ?? null, amount, unit, Date.now());
      console.log(`  ✓ unread_aging: aging=${d.aging} (${d.reason})`);
      return { branch: d.aging ? 'true' : 'false', output: { result: d.aging, reason: d.reason, amount, unit } };
    }

    // Fase 101-03 (#10): contato recorrente (COUNT de conversas do contato > threshold, org-scoped).
    case 'is_returning_contact': {
      const orgId = context.org_id || context.trigger_data?.org_id || context.contact?.org_id;
      const contactId = context.contact?.id;
      if (!orgId || !contactId) return { branch: 'false', output: { result: false, reason: 'no_contact' } };
      const threshold = Number(config.threshold ?? 1);
      const { count, error } = await supabase
        .from('conversations_crmecoup').select('id', { count: 'exact', head: true })
        .eq('org_id', orgId).eq('contact_id', contactId);
      if (error) { console.error('  ⚠️  is_returning_contact:', error.message); return { branch: 'false', output: { result: false, reason: 'query_error' } }; }
      const d = decideReturning(count ?? 0, threshold);
      console.log(`  ✓ is_returning_contact: returning=${d.returning} (count=${count ?? 0})`);
      return { branch: d.returning ? 'true' : 'false', output: { result: d.returning, conversation_count: count ?? 0, threshold } };
    }

    // Fase 101-03 (#14): tem tarefa aberta (tasks_crmecoup + crm_activities_crmecoup opcional, org-scoped).
    case 'has_open_task': {
      const orgId = context.org_id || context.trigger_data?.org_id || context.contact?.org_id;
      const contactId = context.contact?.id;
      if (!orgId || !contactId) return { branch: 'false', output: { result: false, reason: 'no_contact' } };
      const { count: taskCount, error: taskErr } = await supabase
        .from('tasks_crmecoup').select('id', { count: 'exact', head: true })
        .eq('org_id', orgId).eq('contact_id', contactId).eq('status', 'pending');
      let openCount = taskErr ? 0 : (taskCount ?? 0);
      if (taskErr) console.error('  ⚠️  has_open_task tasks:', taskErr.message);
      if (config.include_activities) {
        const { count: actCount, error: actErr } = await supabase
          .from('crm_activities_crmecoup').select('id', { count: 'exact', head: true })
          .eq('org_id', orgId).eq('contact_id', contactId).eq('type', 'task').eq('status', 'pending');
        if (actErr) console.error('  ⚠️  has_open_task activities:', actErr.message);
        else openCount += actCount ?? 0;
      }
      const d = decideHasOpenTask(openCount);
      console.log(`  ✓ has_open_task: hasOpen=${d.hasOpen} (open_count=${openCount})`);
      return { branch: d.hasOpen ? 'true' : 'false', output: { result: d.hasOpen, open_count: openCount } };
    }

    // Fase 101-04b (#15): COUNT de mensagens da conversa (opcional só inbound / janela) >= N.
    case 'message_count': {
      const orgId = context.org_id || context.trigger_data?.org_id || context.contact?.org_id;
      const convId = await resolveConversationIdForCondition(supabase, context, orgId);
      if (!orgId || !convId) { console.log('  ✓ message_count: sem org/conversa -> false'); return { branch: 'false', output: { result: false, reason: 'no_conversation' } }; }
      let q = supabase.from('messages_crmecoup').select('id', { count: 'exact', head: true })
        .eq('org_id', orgId).eq('conversation_id', convId).eq('private', false);
      if (config.only_inbound) q = q.eq('direction', 'in');
      const win = Number(config.window_minutes);
      if (win > 0) q = q.gte('created_at', new Date(Date.now() - win * 60000).toISOString());
      const { count, error: mcErr } = await q;
      if (mcErr) { console.error('  ⚠️  message_count:', mcErr.message); return { branch: 'false', output: { result: false, reason: 'query_error' } }; }
      const result = messageCountReached(count ?? 0, Number(config.min_count ?? 1));
      console.log(`  ✓ message_count: count=${count} min=${config.min_count} -> ${result}`);
      return { branch: result ? 'true' : 'false', output: { result, count: count ?? 0 } };
    }

    // Fase 101-04b (#16): N mensagens inbound consecutivas (a partir da mais recente) sem resposta out.
    case 'unanswered_streak': {
      const orgId = context.org_id || context.trigger_data?.org_id || context.contact?.org_id;
      const convId = await resolveConversationIdForCondition(supabase, context, orgId);
      if (!orgId || !convId) { console.log('  ✓ unanswered_streak: sem org/conversa -> false'); return { branch: 'false', output: { result: false, reason: 'no_conversation' } }; }
      const { data: rows, error: usErr } = await supabase.from('messages_crmecoup').select('direction')
        .eq('org_id', orgId).eq('conversation_id', convId).eq('private', false)
        .order('created_at', { ascending: false }).limit(100);
      if (usErr) { console.error('  ⚠️  unanswered_streak:', usErr.message); return { branch: 'false', output: { result: false, reason: 'query_error' } }; }
      const dirs = (rows ?? []).map((r: any) => r.direction);
      const streak = inboundStreakFromLatest(dirs);
      const result = unansweredStreakReached(dirs, Number(config.min_streak ?? 2));
      console.log(`  ✓ unanswered_streak: streak=${streak} min=${config.min_streak} -> ${result}`);
      return { branch: result ? 'true' : 'false', output: { result, streak } };
    }

    // Fase 101-04b (#18): última mensagem out da conversa com status='failed' (canal/número quebrado).
    case 'delivery_failing': {
      const orgId = context.org_id || context.trigger_data?.org_id || context.contact?.org_id;
      const convId = await resolveConversationIdForCondition(supabase, context, orgId);
      if (!orgId || !convId) { console.log('  ✓ delivery_failing: sem org/conversa -> false'); return { branch: 'false', output: { result: false, reason: 'no_conversation' } }; }
      const { data: last, error: dfErr } = await supabase.from('messages_crmecoup').select('status')
        .eq('org_id', orgId).eq('conversation_id', convId).eq('private', false).eq('direction', 'out')
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (dfErr) { console.error('  ⚠️  delivery_failing:', dfErr.message); return { branch: 'false', output: { result: false, reason: 'query_error' } }; }
      const result = lastOutboundIsFailed(last?.status ?? null);
      console.log(`  ✓ delivery_failing: last_out=${last?.status ?? 'none'} -> ${result}`);
      return { branch: result ? 'true' : 'false', output: { result, last_status: last?.status ?? null } };
    }

    // Fase 101-04b (#19): contato respondeu (inbound) após o último template out (janela configurável).
    case 'replied_to_template': {
      const orgId = context.org_id || context.trigger_data?.org_id || context.contact?.org_id;
      const convId = await resolveConversationIdForCondition(supabase, context, orgId);
      if (!orgId || !convId) { console.log('  ✓ replied_to_template: sem org/conversa -> false'); return { branch: 'false', output: { result: false, reason: 'no_conversation' } }; }
      const withinHours = Number(config.within_hours ?? 24);
      let tq = supabase.from('messages_crmecoup').select('created_at')
        .eq('org_id', orgId).eq('conversation_id', convId).eq('direction', 'out').ilike('body', '[template:%')
        .order('created_at', { ascending: false }).limit(1);
      if (withinHours > 0) tq = tq.gte('created_at', new Date(Date.now() - withinHours * 3600000).toISOString());
      const { data: tpl, error: tplErr } = await tq.maybeSingle();
      if (tplErr) { console.error('  ⚠️  replied_to_template (template):', tplErr.message); return { branch: 'false', output: { result: false, reason: 'query_error' } }; }
      const { data: inb, error: inbErr } = await supabase.from('messages_crmecoup').select('created_at')
        .eq('org_id', orgId).eq('conversation_id', convId).eq('direction', 'in').eq('private', false)
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (inbErr) { console.error('  ⚠️  replied_to_template (inbound):', inbErr.message); return { branch: 'false', output: { result: false, reason: 'query_error' } }; }
      const result = repliedAfterTemplate(tpl?.created_at ?? null, inb?.created_at ?? null);
      console.log(`  ✓ replied_to_template: tpl=${tpl?.created_at ?? 'none'} inb=${inb?.created_at ?? 'none'} -> ${result}`);
      return { branch: result ? 'true' : 'false', output: { result } };
    }

    // Fase 101-04b (#21): anti-spam — esta automação já rodou N vezes pra este contato na janela.
    // GAP-5: destructura o error do SELECT (o .or() sobre paths JSONB é o ponto frágil) e cai
    // graceful em 'false' se falhar, nunca assume sucesso silenciosamente.
    case 'frequency_cap': {
      const orgId = context.org_id || context.trigger_data?.org_id || context.contact?.org_id;
      const automationId = context.automation_id;
      const contactId = context.contact?.id || context.trigger_data?.contact_id;
      if (!orgId || !automationId || !contactId) { console.log('  ✓ frequency_cap: contexto insuficiente -> false'); return { branch: 'false', output: { result: false, reason: 'insufficient_context' } }; }
      // RV-002: contactId é interpolado direto no .or() do PostgREST abaixo; exigir UUID válido
      // antes de montar o filtro (evita injeção no operador OR / erro de query).
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(contactId))) {
        console.log('  ✓ frequency_cap: contact_id não-UUID -> false'); return { branch: 'false', output: { result: false, reason: 'invalid_contact_id' } };
      }
      const windowMin = Number(config.window_minutes ?? 1440);
      const sinceIso = new Date(Date.now() - windowMin * 60000).toISOString();
      const { count, error: fcErr } = await supabase.from('automation_executions_crmecoup')
        .select('id', { count: 'exact', head: true })
        .eq('automation_id', automationId).eq('org_id', orgId).eq('is_simulation', false)
        .gte('started_at', sinceIso)
        .or(`trigger_data->>contact_id.eq.${contactId},context_data->contact->>id.eq.${contactId},context_snapshot->contact->>id.eq.${contactId}`);
      if (fcErr) { console.log(`  ⚠️  frequency_cap: erro no SELECT (${fcErr.message}) -> false`); return { branch: 'false', output: { result: false, reason: 'query_error' } }; }
      const result = frequencyCapReached(count ?? 0, Number(config.max_runs ?? 1));
      console.log(`  ✓ frequency_cap: runs=${count} max=${config.max_runs} -> ${result}`);
      return { branch: result ? 'true' : 'false', output: { result, runs_in_window: count ?? 0 } };
    }

    // Fase 101-04b (#26): contato tem mensagem de campanha ativa (via messages_crmecoup.campaign_id;
    // NÃO existe tabela campaign_recipients).
    case 'in_active_campaign': {
      const orgId = context.org_id || context.trigger_data?.org_id || context.contact?.org_id;
      const contactId = context.contact?.id || context.trigger_data?.contact_id;
      if (!orgId || !contactId) { console.log('  ✓ in_active_campaign: sem org/contato -> false'); return { branch: 'false', output: { result: false, reason: 'no_contact' } }; }
      // 'sending' NÃO é status válido de campaigns_crmecoup (CHECK constraint permite apenas
      // draft/scheduled/starting/running/paused/completed/cancelled) — default = estados em voo.
      const statuses: string[] = Array.isArray(config.statuses) && config.statuses.length > 0
        ? config.statuses : ['running', 'starting', 'scheduled'];
      const { data: camps, error: campErr } = await supabase.from('campaigns_crmecoup').select('id')
        .eq('org_id', orgId).in('status', statuses);
      if (campErr) { console.error('  ⚠️  in_active_campaign (campaigns):', campErr.message); return { branch: 'false', output: { result: false, reason: 'query_error' } }; }
      const ids = (camps ?? []).map((c: any) => c.id);
      let count = 0;
      if (ids.length > 0) {
        const r = await supabase.from('messages_crmecoup').select('id', { count: 'exact', head: true })
          .eq('org_id', orgId).eq('contact_id', contactId).in('campaign_id', ids);
        if (r.error) { console.error('  ⚠️  in_active_campaign (messages):', r.error.message); return { branch: 'false', output: { result: false, reason: 'query_error' } }; }
        count = r.count ?? 0;
      }
      const result = contactInActiveCampaign(count);
      console.log(`  ✓ in_active_campaign: active=${ids.length} msgs=${count} -> ${result}`);
      return { branch: result ? 'true' : 'false', output: { result, active_campaigns: ids.length, contact_messages: count } };
    }

    // Fase 101-05 (#22): hoje casa lista de datas/feriados (timezone da org).
    case 'date_blocklist': {
      const tz = await resolveOrgTimezone(supabase, context.org_id, config);
      const todayISO = getZonedNowParts(tz).dateISO;
      const dates: string[] = Array.isArray(config.dates) ? config.dates : [];
      const result = matchesDateList(todayISO, dates, config.recurring !== false);
      console.log(`  ✓ Condition date_blocklist (tz=${tz}, today=${todayISO}): ${result}`);
      return { branch: result ? 'true' : 'false', output: { result, today: todayISO, timezone: tz } };
    }

    // Fase 101-05 (#23): data em contact.attributes.<campo> a +/-N dias de hoje.
    case 'date_field_proximity': {
      const tz = await resolveOrgTimezone(supabase, context.org_id, config);
      const todayISO = getZonedNowParts(tz).dateISO;
      const raw = getValueFromContext(config.field_path || config.field, context);
      const target = raw == null ? '' : String(raw);
      const result = target ? withinDateProximity(todayISO, target, Number(config.days) || 0, !!config.recurring) : false;
      console.log(`  ✓ Condition date_field_proximity (field=${config.field_path || config.field}, target=${target}): ${result}`);
      return { branch: result ? 'true' : 'false', output: { result, today: todayISO, target } };
    }

    // Fase 101-05 (#24): role do responsavel (conversation/deal assignee_id) via memberships.
    case 'assignee_role': {
      const orgId = context.org_id || context.trigger_data?.org_id || context.contact?.org_id;
      const scope = config.scope === 'deal' ? 'deal' : 'conversation';
      const assigneeId = scope === 'deal' ? context.deal?.assignee_id : context.conversation?.assignee_id;
      const targetRoles: string[] = Array.isArray(config.roles) ? config.roles : [];
      if (!orgId || !assigneeId) {
        console.log(`  ⚠️  assignee_role: sem ${!orgId ? 'org' : 'assignee'} → false`);
        return { branch: 'false', output: { result: false, reason: !orgId ? 'no_org' : 'no_assignee' } };
      }
      const { data: membership, error } = await supabase
        .from('memberships_crmecoup').select('role')
        .eq('user_id', assigneeId).eq('org_id', orgId).maybeSingle();
      if (error) {
        console.log(`  ⚠️  assignee_role: erro no SELECT → false (${error.message})`);
        return { branch: 'false', output: { result: false, reason: 'query_error' } };
      }
      const role = membership?.role ?? null;
      const result = roleMatches(role, targetRoles);
      console.log(`  ✓ Condition assignee_role (scope=${scope}, role=${role}): ${result}`);
      return { branch: result ? 'true' : 'false', output: { result, role, scope } };
    }

    // Fase 101-05 (#25): COUNT de conversas abertas do responsavel (balanceamento).
    case 'assignee_load': {
      const orgId = context.org_id || context.trigger_data?.org_id || context.contact?.org_id;
      const scope = config.scope === 'deal' ? 'deal' : 'conversation';
      const assigneeId = scope === 'deal' ? context.deal?.assignee_id : context.conversation?.assignee_id;
      if (!orgId || !assigneeId) {
        console.log(`  ⚠️  assignee_load: sem ${!orgId ? 'org' : 'assignee'} → false`);
        return { branch: 'false', output: { result: false, reason: !orgId ? 'no_org' : 'no_assignee' } };
      }
      const { count, error } = await supabase
        .from('conversations_crmecoup').select('id', { count: 'exact', head: true })
        .eq('org_id', orgId).eq('assignee_id', assigneeId)
        .neq('status', 'closed').is('deleted_at', null);
      if (error) {
        console.log(`  ⚠️  assignee_load: erro no COUNT → false (${error.message})`);
        return { branch: 'false', output: { result: false, reason: 'query_error' } };
      }
      const load = count ?? 0;
      const result = compareLoad(load, config.operator || 'greater_than', Number(config.threshold) || 0);
      console.log(`  ✓ Condition assignee_load (scope=${scope}, load=${load}, op=${config.operator || 'greater_than'}): ${result}`);
      return { branch: result ? 'true' : 'false', output: { result, load, scope } };
    }

    default:
      console.log(`  ✓ Condition ${node.node_subtype}: true (default)`);
      return { branch: 'true', output: { result: true } };
  }
}

// Helper para quebrar mensagem longa em múltiplas mensagens menores
function splitMessage(message: string, maxChars: number): string[] {
  if (message.length <= maxChars) {
    return [message];
  }

  // Verificar se mensagem começa com emoji 🤖 (para preservar em cada parte)
  const hasBotEmoji = message.startsWith('🤖 ');
  const messageWithoutEmoji = hasBotEmoji ? message.substring(2) : message;
  
  const messages: string[] = [];
  const lines = messageWithoutEmoji.split('\n');
  
  let currentMessage = '';
  
  for (const line of lines) {
    // Se a linha sozinha excede o limite, quebrar por palavras
    if (line.length > maxChars) {
      // Se já temos conteúdo acumulado, adicionar antes de processar linha longa
      if (currentMessage.trim()) {
        const finalMessage = hasBotEmoji ? `🤖 ${currentMessage.trim()}` : currentMessage.trim();
        messages.push(finalMessage);
        currentMessage = '';
      }
      
      // Quebrar linha longa respeitando palavras
      const words = line.split(/\s+/);
      let currentLine = '';
      
      for (const word of words) {
        // Se palavra sozinha excede limite, adicionar como está (caso extremo)
        if (word.length > maxChars) {
          if (currentLine.trim()) {
            const finalLine = hasBotEmoji ? `🤖 ${currentLine.trim()}` : currentLine.trim();
            messages.push(finalLine);
            currentLine = '';
          }
          const finalWord = hasBotEmoji ? `🤖 ${word}` : word;
          messages.push(finalWord);
          continue;
        }
        
        // Verificar se adicionar palavra excede limite
        const testLine = currentLine ? `${currentLine} ${word}` : word;
        if (testLine.length > maxChars) {
          if (currentLine.trim()) {
            const finalLine = hasBotEmoji ? `🤖 ${currentLine.trim()}` : currentLine.trim();
            messages.push(finalLine);
          }
          currentLine = word;
        } else {
          currentLine = testLine;
        }
      }
      
      if (currentLine.trim()) {
        currentMessage = currentLine;
      }
    } else {
      // Verificar se adicionar esta linha excede o limite
      const testMessage = currentMessage ? `${currentMessage}\n${line}` : line;
      if (testMessage.length > maxChars) {
        // Se já temos conteúdo, salvar e começar nova mensagem
        if (currentMessage.trim()) {
          const finalMessage = hasBotEmoji ? `🤖 ${currentMessage.trim()}` : currentMessage.trim();
          messages.push(finalMessage);
        }
        currentMessage = line;
      } else {
        currentMessage = testMessage;
      }
    }
  }
  
  // Adicionar última mensagem se houver
  if (currentMessage.trim()) {
    const finalMessage = hasBotEmoji ? `🤖 ${currentMessage.trim()}` : currentMessage.trim();
    messages.push(finalMessage);
  }
  
  return messages.length > 0 ? messages : [message];
}

// Helper para enviar mensagem para um contato específico
async function sendMessageToContact(
  supabase: any,
  contactId: string,
  message: string,
  context: ExecutionContext,
  // Fase 104-01c: buttons/voice/filename passam por aqui SEM lógica de canal
  // (sendMessageToContact só repassa; o mapeamento por provider é do sendSingleMessage).
  options?: {
    media_url?: string;
    media_type?: string;
    voice?: boolean;
    buttons?: ConversationButton[];
    filename?: string;
    splitOptions?: { enabled: boolean; maxChars: number; delayMs: number };
  }
) {
  console.log(`  📧 Enviando para contato ${contactId}`);

  // Buscar última conversation ativa do contato com org_id
  let { data: conversation } = await supabase
    .from('conversations_crmecoup')
    .select('id, channel_id, org_id, channels_crmecoup(type)')
    .eq('contact_id', contactId)
    .order('last_message_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  // Outbound-first (Fase 86): contato novo (ex: lead da landing) ainda não tem
  // conversa. Em vez de falhar, abrimos uma no canal ativo da org — mesmo padrão
  // que campaigns-process usa pra disparo a frio. Isso destrava o CRM "chamar
  // primeiro" (send_message / ai_chat auto-send) para leads que nunca escreveram.
  if (!conversation) {
    const orgIdForConv =
      context.org_id || context.contact?.org_id || context.trigger_data?.org_id;
    if (!orgIdForConv) {
      throw new Error(
        `sendMessageToContact: sem conversa e sem org_id no contexto para abrir uma (contact ${contactId})`
      );
    }
    // Escolher canal: prioriza WhatsApp ativo; senão qualquer canal ativo.
    const { data: channels } = await supabase
      .from('channels_crmecoup')
      .select('id, type')
      .eq('org_id', orgIdForConv)
      .eq('is_active', true)
      .order('created_at', { ascending: true });
    const chosen =
      (channels || []).find((c: any) => c.type === 'whatsapp') ||
      (channels || [])[0];
    if (!chosen) {
      throw new Error(
        `sendMessageToContact: nenhum canal ativo na org ${orgIdForConv} para abrir conversa outbound (contact ${contactId})`
      );
    }
    const nowIso = new Date().toISOString();
    const { data: newConv, error: convErr } = await supabase
      .from('conversations_crmecoup')
      .insert({
        contact_id: contactId,
        channel_id: chosen.id,
        org_id: orgIdForConv,
        status: 'open',
        last_message_at: nowIso,
      })
      .select('id, channel_id, org_id, channels_crmecoup(type)')
      .single();
    if (convErr || !newConv) {
      throw new Error(
        `sendMessageToContact: falha ao abrir conversa outbound (contact ${contactId}): ${convErr?.message || 'insert vazio'}`
      );
    }
    conversation = newConv;
    console.log(
      `  🆕 Conversa outbound criada ${newConv.id} no canal ${chosen.type} para contato ${contactId} (sem conversa prévia)`
    );
  }

  const conversationId = conversation.id;
  const channelId = conversation.channel_id;
  const channelType = conversation.channels_crmecoup?.type;
  const orgId = conversation.org_id || context.trigger_data?.org_id || context.contact?.org_id;

  if (!orgId) {
    throw new Error(`org_id não encontrado para conversation ${conversationId}`);
  }

  // Buscar dados do contato
  const { data: contact } = await supabase
    .from('contacts_crmecoup')
    .select('phone, external_id')
    .eq('id', contactId)
    .single();

  if (!contact) {
    throw new Error(`Contato não encontrado: ${contactId}`);
  }

  // Verificar se deve quebrar mensagem
  const shouldSplit = options?.splitOptions?.enabled ?? false;
  const maxChars = options?.splitOptions?.maxChars ?? 200;
  const delayMs = options?.splitOptions?.delayMs ?? 1000;
  
  // Se não deve quebrar ou mensagem é pequena, enviar normalmente
  if (!shouldSplit || message.length <= maxChars) {
    return await sendSingleMessage(
      supabase,
      contactId,
      message,
      context,
      conversationId,
      channelId,
      channelType,
      orgId,
      contact,
      options
    );
  }
  
  // Quebrar mensagem em múltiplas partes
  const messageParts = splitMessage(message, maxChars);
  console.log(`  ✂️  Mensagem quebrada em ${messageParts.length} parte(s)`);
  
  const results: Array<{ conversationId: string; channelType: string; sendResult: any }> = [];
  for (let i = 0; i < messageParts.length; i++) {
    const part = messageParts[i];
    console.log(`  📤 Enviando parte ${i + 1}/${messageParts.length} (${part.length} caracteres)`);
    
    const result = await sendSingleMessage(
      supabase,
      contactId,
      part,
      context,
      conversationId,
      channelId,
      channelType,
      orgId,
      contact,
      options
    );
    
    results.push(result);
    
    // Aguardar delay antes de enviar próxima mensagem (exceto na última)
    if (i < messageParts.length - 1) {
      console.log(`  ⏱️  Aguardando ${delayMs}ms antes de enviar próxima parte...`);
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  }
  
  console.log(`  ✅ Todas as ${messageParts.length} parte(s) foram enviadas`);
  return results[results.length - 1]; // Retornar último resultado
}

// Função auxiliar para enviar uma única mensagem
async function sendSingleMessage(
  supabase: any,
  contactId: string,
  message: string,
  context: ExecutionContext,
  conversationId: string,
  channelId: string,
  channelType: string,
  orgId: string,
  contact: any,
  options?: {
    media_url?: string;
    media_type?: string;
    voice?: boolean;
    buttons?: ConversationButton[];
    filename?: string;
  }
) {
  // Enviar mensagem
  let sendResult;
  let providerMessageId: string | undefined;
  // Fase 88: canal gupshup persiste via message_id (o edge faz UPDATE da linha local);
  // quando true, o bloco de save abaixo é pulado (senão duplicaria no inbox).
  let alreadyPersisted = false;

  if (channelType === 'whatsapp') {
    // Fase 104-01c: botões viram /send/menu (uazapi-send aceita interactive:{type:'button',
    // text, choices:string[]} — choices SÃO os títulos, sem id); com buttons a mensagem
    // vai só via interactive (não duplica em message solto).
    const hasButtons = !!options?.buttons?.length;
    const { data, error } = await supabase.functions.invoke('uazapi-send', {
      body: {
        channel_id: channelId,
        conversation_id: conversationId,
        phone: contact.phone,
        ...(hasButtons
          ? { interactive: { type: 'button', text: message, choices: options!.buttons!.map((b) => b.title) } }
          : { message: message }),
        ...(options?.media_url && options?.media_type && {
          media_url: options.media_url,
          media_type: options?.voice && options?.media_type === 'audio' ? 'ptt' : options.media_type,
        }),
      }
    });

    if (error) throw new Error(`Erro ao enviar WhatsApp: ${error.message}`);
    sendResult = data;
    // UazAPI pode retornar o ID da mensagem em diferentes formatos
    providerMessageId = sendResult?.uazapi_response?.id || sendResult?.uazapi_response?.message_id || sendResult?.id;
  } else if (channelType === 'whatsapp_cloud') {
    const isMedia = !!(options?.media_url && options?.media_type);
    const hasButtons = !!options?.buttons?.length;
    const payload: Record<string, unknown> = {
      channel_id: channelId,
      to: contact.phone,
      type: hasButtons ? 'interactive' : (isMedia ? options!.media_type : 'text'),
    };
    if (hasButtons) {
      // Fase 104-01c: objeto Meta CRU montado aqui (buildMetaInteractiveButtons); sem
      // body/caption solto — o texto já vai dentro do payload interactive.
      payload.interactive = buildMetaInteractiveButtons(message, options!.buttons!);
    } else if (isMedia) {
      payload.media_url = options!.media_url;
      if (options!.filename && options!.media_type === 'document') {
        payload.filename = options!.filename;
      }
      if (message && options!.media_type !== 'audio' && options!.media_type !== 'sticker') {
        payload.caption = message;
      }
    } else {
      payload.body = message;
    }
    const { data, error } = await supabase.functions.invoke('whatsapp-cloud-send', {
      body: payload,
    });
    if (error) throw new Error(`Erro ao enviar WhatsApp Cloud: ${error.message}`);
    sendResult = data;
    providerMessageId = sendResult?.messages?.[0]?.id || sendResult?.wamid || sendResult?.id;
  } else if (channelType === 'whatsapp_gupshup') {
    // Fase 88: sessão via Gupshup BSP (dentro da janela 24h). Insere a mensagem local
    // PRIMEIRO com automation_sent:true — sem a marca, o trigger de handover interpreta
    // como mensagem de humano e pausa a IA da conversa. O edge recebe message_id e
    // faz UPDATE (status/provider_message_id) na mesma linha.
    const { data: preMsg, error: preErr } = await supabase
      .from('messages_crmecoup')
      .insert({
        org_id: orgId,
        conversation_id: conversationId,
        contact_id: contactId,
        direction: 'out',
        body: message,
        media_url: options?.media_url,
        status: 'queued',
        metadata_json: { automation_sent: true },
        created_at: new Date().toISOString(),
      })
      .select('id')
      .single();
    if (preErr || !preMsg) {
      throw new Error(`Erro ao preparar mensagem Gupshup: ${preErr?.message || 'insert falhou'}`);
    }

    const isMedia = !!(options?.media_url && options?.media_type);
    const hasButtons = !!options?.buttons?.length;
    const payload: Record<string, unknown> = {
      channel_id: channelId,
      conversation_id: conversationId,
      message_id: preMsg.id,
      to: (contact.phone || '').replace(/\D/g, ''),
      // Fase 104-06: fix do bug document -> 'file' (gupshup-send rejeita 'file' no payload,
      // VALID_TYPES — ver CONTEXT.md §5.3 e _shared/media-types.ts).
      type: hasButtons ? 'quick_reply' : (isMedia ? gupshupOutboundType(options!.media_type) : 'text'),
    };
    if (hasButtons) {
      // Fase 104-01c: quick_reply Gupshup (buildGupshupQuickReply, max 3 opções, sem body solto).
      payload.quick_reply = buildGupshupQuickReply(message, options!.buttons!);
    } else if (isMedia) {
      payload.media_url = options!.media_url;
      if (options!.voice && options!.media_type === 'audio') payload.is_voice = true;
      if (options!.filename) payload.filename = options!.filename;
      if (message) payload.caption = message;
    } else {
      payload.body = message;
    }
    const { data, error } = await supabase.functions.invoke('gupshup-send', { body: payload });
    if (error) {
      await supabase.from('messages_crmecoup').update({ status: 'failed' }).eq('id', preMsg.id);
      throw new Error(`Erro ao enviar WhatsApp Gupshup: ${error.message}`);
    }
    sendResult = data;
    providerMessageId = data?.provider_message_id;
    alreadyPersisted = true;
  } else if (channelType === 'ig') {
    const { data, error } = await supabase.functions.invoke('instagram-send', {
      body: {
        channel_id: channelId,
        conversation_id: conversationId,
        recipient_id: contact.external_id,
        message: message,
        ...(options?.media_url && options?.media_type && {
          media_url: options.media_url,
          media_type: options.media_type,
        }),
      }
    });

    if (error) throw new Error(`Erro ao enviar Instagram: ${error.message}`);
    sendResult = data;
    providerMessageId = sendResult?.message_id;
  } else {
    throw new Error(`Tipo de canal não suportado: ${channelType}`);
  }

  // IMPORTANTE: Salvar mensagem no banco de dados para aparecer no inbox
  // IMPORTANTE: Preservar o emoji 🤖 se presente (para identificação de mensagens da IA)
  if (alreadyPersisted) {
    console.log(`  ⏭️  Persistência delegada ao edge do canal (gupshup-send via message_id)`);
    await supabase
      .from('conversations_crmecoup')
      .update({ last_message_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('id', conversationId);
    return { conversationId, channelType, sendResult };
  }
  console.log(`  💾 Preparando para salvar mensagem no banco:`, {
    messageStart: message.substring(0, 10),
    messageLength: message.length,
    hasBotEmoji: message.startsWith('🤖 '),
    conversationId,
    contactId,
    providerMessageId,
  });
  
  // Verificar se mensagem já existe (deduplicação por provider_message_id)
  if (providerMessageId) {
    const { data: existingMessage } = await supabase
      .from('messages_crmecoup')
      .select('id')
      .eq('conversation_id', conversationId)
      .eq('provider_message_id', providerMessageId)
      .maybeSingle();

    if (existingMessage) {
      console.log(`  ⏭️  Mensagem já existe no banco (provider_message_id: ${providerMessageId}), pulando inserção`);
    } else {
      const { data: savedMessage, error: saveError } = await supabase
        .from('messages_crmecoup')
        .insert({
          org_id: orgId,
          conversation_id: conversationId,
          contact_id: contactId,
          direction: 'out',
          body: message, // IMPORTANTE: Preservar o emoji 🤖 se presente
          media_url: options?.media_url,
          status: 'sent',
          provider_message_id: providerMessageId,
          metadata_json: { automation_sent: true },
          created_at: new Date().toISOString()
        })
        .select()
        .single();

      if (saveError) {
        console.error(`  ⚠️  Erro ao salvar mensagem no banco:`, saveError);
        // Não falhar a execução se apenas o save falhar, mas logar o erro
      } else {
        console.log(`  ✅ Mensagem salva no banco: ${savedMessage.id}`, {
          savedBodyStart: savedMessage.body?.substring(0, 10),
          savedBodyLength: savedMessage.body?.length,
          hasBotEmoji: savedMessage.body?.startsWith('🤖 '),
        });
      }
    }
  } else {
    // Se não temos provider_message_id, salvar mesmo assim (será atualizado quando webhook chegar)
    const { data: savedMessage, error: saveError } = await supabase
      .from('messages_crmecoup')
      .insert({
        org_id: orgId,
        conversation_id: conversationId,
        contact_id: contactId,
        direction: 'out',
        body: message, // IMPORTANTE: Preservar o emoji 🤖 se presente
        media_url: options?.media_url,
        status: 'sent',
        metadata_json: { automation_sent: true },
        created_at: new Date().toISOString()
      })
      .select()
      .single();

    if (saveError) {
      console.error(`  ⚠️  Erro ao salvar mensagem no banco:`, saveError);
      // Não falhar a execução se apenas o save falhar, mas logar o erro
    } else {
      console.log(`  ✅ Mensagem salva no banco: ${savedMessage.id}`, {
        savedBodyStart: savedMessage.body?.substring(0, 10),
        savedBodyLength: savedMessage.body?.length,
        hasBotEmoji: savedMessage.body?.startsWith('🤖 '),
      });
    }
  }

  // Atualizar last_message_at da conversation
  await supabase
    .from('conversations_crmecoup')
    .update({ 
      last_message_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    })
    .eq('id', conversationId);

  return { conversationId, channelType, sendResult };
}

// Fase 74-02: ações com side-effect (envio/escrita/HTTP externo). Em dry-run
// (context.simulate) são curto-circuitadas ANTES de qualquer efeito.
const SIDE_EFFECT_SUBTYPES = new Set<string>([
  'send_message', 'send_message_media', 'send_template', 'create_deal', 'move_deal',
  'create_contact', 'update_contact', 'update_field', 'add_tag', 'remove_tag',
  'webhook_http', 'api_request', 'assign_user', 'update_custom_field',
  'field_operations', 'create_activity', 'start_campaign', 'javascript',
  'ai_chat', 'ai_knowledge_search', 'ai_question', 'conversation',
  'set_deal_outcome', 'add_deal_product', 'remove_deal_product', 'set_deal_adjustments', // 104-05c
]);

// Fase 104-05c: resolução de deal IGUAL ao move_deal (deal_id_field > context.deal > last_deal_id).
function resolveDealId(config: any, context: ExecutionContext): string | null {
  return (config.deal_id_field ? getValueFromContext(config.deal_id_field, context) : null) || context.deal?.id || context.variables?.last_deal_id || null;
}

// Fase 104-05c: recálculo de deals.value no MESMO passo de qualquer mutação de produto/ajuste
// (fórmula computeDealTotal, DealProductsSection.tsx:227). adjOverride grava discount/addition/
// freight junto com value no mesmo UPDATE (usado por set_deal_adjustments).
async function recalcDealValue(supabase: any, orgId: string, dealId: string, adjOverride?: Record<string, number>): Promise<number> {
  const { data: items, error: e1 } = await supabase.from('deal_products_crmecoup').select('quantity, unit_price').eq('org_id', orgId).eq('deal_id', dealId);
  if (e1) throw e1;
  const { data: deal, error: e2 } = await supabase.from('deals_crmecoup').select('discount, addition, freight').eq('org_id', orgId).eq('id', dealId).single();
  if (e2) throw e2;
  const value = computeDealTotal(items || [], { ...deal, ...(adjOverride ?? {}) });
  const { error: e3 } = await supabase.from('deals_crmecoup').update({ value, ...(adjOverride ?? {}) }).eq('id', dealId).eq('org_id', orgId);
  if (e3) throw e3;
  return value;
}

async function executeAction(
  supabase: any,
  node: AutomationNode,
  context: ExecutionContext,
  executionId: string,
  nodeExecutionId?: string
) {
  const config = node.config;

  // Fase 74-02: dry-run real. Side-effects não executam — só reportam o que fariam.
  if (context.simulate && SIDE_EFFECT_SUBTYPES.has(node.node_subtype)) {
    console.log(`  🧪 [simulate] would execute ${node.node_subtype} (no side-effect)`);
    return { output: { simulated: true, would: { subtype: node.node_subtype, config: node.config } } };
  }

  switch (node.node_subtype) {
    case 'send_message': {
      // F4 (100-02): não vaza a chave ao cliente — {{...}} não resolvido vira '' no corpo enviado.
      const message = interpolateTemplate(config.message_template || config.template, context, { blankUnresolved: true });
      console.log(`  📤 Action send_message: "${message.substring(0, 50)}..."`);

      // Fase 104-02: resume de espera de clique (re-entrada via conversation_state, mecânica Onda 1)
      const smState = context.conversation_state;
      if (smState && smState.node_id === node.id) {
        delete context.conversation_state;
        const decision = decideConversationResume(smState, context.resume_signal || {});
        if (decision.kind === 'branch') {
          if (decision.clicked) {
            context.variables.clicked_button_id = decision.clicked.id;
            context.variables.clicked_button_text = decision.clicked.title;
          }
          console.log(`  🔀 send_message resume: branch '${decision.handle}'`);
          return { branch: decision.handle, output: { resumed: true, handle: decision.handle, clicked: decision.clicked ?? null } };
        }
        // Sem match de botão (texto livre) ou outra decisão: send_message não tem steps — segue default.
        console.log('  🔀 send_message resume: sem match de botão, seguindo default');
        return { branch: 'default', output: { resumed: true, handle: 'default', no_match: true } };
      }

      // Fase 104-02: botões de resposta rápida (flag interactive_messages, default OFF)
      let smButtons: ConversationButton[] = [];
      if (Array.isArray(config.buttons) && config.buttons.length > 0) {
        const flagOrgId = context.trigger_data?.org_id || context.contact?.org_id;
        const { data: flagRow } = await supabase
          .from('organizations_crmecoup').select('feature_flags').eq('id', flagOrgId).single();
        if (flagRow?.feature_flags?.interactive_messages === true) {
          smButtons = sanitizeSendMessageButtons(config.buttons.map((b: Record<string, unknown>) => ({
            ...b, text: interpolateTemplate(String(b?.text ?? ''), context, { blankUnresolved: true }),
          })));
        } else {
          console.warn('  ⚠️ send_message: config.buttons IGNORADO — flag interactive_messages OFF na org; enviando texto puro sem botões e sem espera');
        }
      }

      // IMPORTANTE: Para triggers agendados ou seleção manual, pode vir array de contact_ids
      const contactIds = config.contact_ids && config.contact_ids.length > 0
        ? config.contact_ids
        : (context.contact?.id ? [context.contact.id] : []);

      console.log(`  👥 Enviando para ${contactIds.length} contato(s)`);

      // Configurações de quebra de mensagem (com buttons, split sempre off — Meta/Gupshup
      // não aceitam quebra de payload interactive em várias mensagens).
      const splitMessages = config.split_messages ?? true;
      const maxCharsPerMessage = config.max_chars_per_message ?? 200;
      const splitOptions = {
        enabled: smButtons.length > 0 ? false : splitMessages,
        maxChars: maxCharsPerMessage,
        delayMs: 1000, // 1 segundo de delay entre mensagens
      };

      // Fase 104-02: espia o canal atual do contato (mesmo SELECT do case conversation,
      // Onda 1) pra decidir entre payload interactive nativo ou degradação numerada.
      async function sendWithButtons(cid: string) {
        const orgId = context.trigger_data?.org_id || context.contact?.org_id;
        const { data: conv } = await supabase
          .from('conversations_crmecoup')
          .select('channels_crmecoup(type)')
          .eq('contact_id', cid)
          .eq('org_id', orgId)
          .order('last_message_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        const mode = conversationButtonDeliveryMode(conv?.channels_crmecoup?.type ?? null);
        const degraded = mode === 'numbered';
        const body = degraded ? renderButtonsFallbackText(message, smButtons) : message;
        const result = await sendMessageToContact(
          supabase, cid, body, context,
          degraded ? { splitOptions } : { splitOptions, buttons: smButtons }
        );
        return { result, degraded };
      }

      // Se tem múltiplos contatos, enviar para cada um
      if (contactIds.length > 1) {
        const results: Array<{ contactId: string; success: boolean; result?: any; error?: string }> = [];
        for (const contactId of contactIds) {
          try {
            const result = smButtons.length > 0
              ? (await sendWithButtons(contactId)).result
              : await sendMessageToContact(
                supabase,
                contactId,
                message,
                context,
                { splitOptions }
              );
            results.push({ contactId, success: true, result });
          } catch (error: any) {
            results.push({ contactId, success: false, error: error.message });
          }
        }
        if (smButtons.length > 0) {
          console.warn('  ⚠️ send_message: buttons com múltiplos contatos — enviado sem espera de clique (pausa é slot único); fluxo segue a saída default');
        }
        return { output: { messages_sent: results.filter(r => r.success).length, total: contactIds.length, results, buttons_sent: smButtons.length } };
      }

      // Senão, enviar para um único contato
      const targetContactId = contactIds[0];

      if (!targetContactId) {
        throw new Error('Nenhum contato especificado para enviar mensagem');
      }

      // IMPORTANTE: Usar sendMessageToContact para garantir que a mensagem seja salva no banco
      console.log(`  📤 Enviando mensagem para contato único: ${targetContactId}`);

      try {
        const sendOutcome = smButtons.length > 0
          ? await sendWithButtons(targetContactId)
          : {
              result: await sendMessageToContact(
                supabase,
                targetContactId,
                message,
                context,
                { splitOptions }
              ),
              degraded: false,
            };
        const result = sendOutcome.result;
        console.log(`  ✅ Mensagem enviada e salva no banco para contato ${targetContactId}`, {
          conversationId: result.conversationId,
          channelType: result.channelType,
        });

        // Fase 104-02: espera de clique (contato único + buttons + wait_for_reply)
        if (smButtons.length > 0 && config.wait_for_reply !== false) {
          const toMs = conversationTimeoutMs(config.timeout_value, config.timeout_unit);
          return await pauseConversationExecution(
            supabase, executionId, node.id, targetContactId,
            new Date(Date.now() + toMs), context,
            { node_id: node.id, step_index: 0, awaiting: 'buttons', buttons: smButtons, degraded: sendOutcome.degraded }
          );
        }

        return {
          output: {
            message_sent: true,
            message,
            channel_type: result.channelType,
            conversation_id: result.conversationId,
            send_result: result.sendResult,
            buttons_sent: smButtons.length,
          }
        };
      } catch (error: any) {
        console.error(`  ❌ Erro ao enviar mensagem:`, error);
        throw error;
      }
    }

    case 'send_message_media': {
      // F4 (100-02): não vaza a chave ao cliente no corpo — media_url mantém o legado (não é texto enviado ao contato).
      const message = interpolateTemplate(config.message_template || config.template || '', context, { blankUnresolved: true });
      const mediaUrl = interpolateTemplate(config.media_url, context);
      const mediaType = config.media_type || 'image';
      console.log(`  📤 Action send_message_media: ${mediaUrl}`);

      // IMPORTANTE: Para triggers agendados ou seleção manual, pode vir array de contact_ids
      const contactIds = config.contact_ids && config.contact_ids.length > 0
        ? config.contact_ids
        : (context.contact?.id ? [context.contact.id] : []);

      if (contactIds.length === 0) {
        throw new Error('Nenhum contato especificado para enviar mensagem com mídia');
      }

      // Se tem múltiplos contatos, enviar para cada um
      if (contactIds.length > 1) {
        const results: Array<{ contactId: string; success: boolean; result?: any; error?: string }> = [];
        for (const contactId of contactIds) {
          try {
            const result = await sendMessageToContact(
              supabase, 
              contactId, 
              message, 
              context,
              { media_url: mediaUrl, media_type: mediaType }
            );
            results.push({ contactId, success: true, result });
          } catch (error: any) {
            results.push({ contactId, success: false, error: error.message });
          }
        }
        return { output: { messages_sent: results.filter(r => r.success).length, total: contactIds.length, results } };
      }

      // Senão, enviar para um único contato
      const targetContactId = contactIds[0];

      // IMPORTANTE: Usar sendMessageToContact para garantir que a mensagem seja salva no banco
      console.log(`  📤 Enviando mensagem com mídia para contato único: ${targetContactId}`);
      
      try {
        const result = await sendMessageToContact(
          supabase, 
          targetContactId, 
          message, 
          context,
          { media_url: mediaUrl, media_type: mediaType }
        );
        console.log(`  ✅ Mensagem com mídia enviada e salva no banco para contato ${targetContactId}`, {
          conversationId: result.conversationId,
          channelType: result.channelType,
        });
        
        return { 
          output: { 
            message_sent: true, 
            media_url: mediaUrl,
            message, 
            channel_type: result.channelType, 
            conversation_id: result.conversationId,
            send_result: result.sendResult 
          } 
        };
      } catch (error: any) {
        console.error(`  ❌ Erro ao enviar mensagem com mídia:`, error);
        throw error;
      }
    }

    case 'send_template': {
      // Fase 88/97: envia um template WhatsApp APROVADO — primeiro toque em lead frio
      // (fora da janela 24h, onde send_message falha). FALHA a execução se NENHUM envio
      // der certo (não engole erro), pra o toque frio que não saiu aparecer honesto em
      // automation_node_executions.

      // Fase 107-02c: resume de espera de clique em botão de template (mecânica 104).
      const stState = context.conversation_state;
      if (stState && stState.node_id === node.id) {
        delete context.conversation_state;
        const stDecision = decideConversationResume(stState, context.resume_signal || {});
        if (stDecision.kind === 'branch') {
          if (stDecision.clicked) {
            context.variables.clicked_button_id = stDecision.clicked.id;
            context.variables.clicked_button_text = stDecision.clicked.title;
          }
          console.log(`  🔀 send_template resume: branch '${stDecision.handle}'`);
          return { branch: stDecision.handle, output: { resumed: true, handle: stDecision.handle, clicked: stDecision.clicked ?? null } };
        }
        // Texto livre sem match de botão: send_template não tem steps, segue default.
        console.log('  🔀 send_template resume: sem match de botão, seguindo default');
        return { branch: 'default', output: { resumed: true, handle: 'default', no_match: true } };
      }

      const channelId = config.channel_id;
      if (!channelId) throw new Error('send_template: canal (channel_id) não configurado');

      // Fase 97: o discriminador é o TIPO do canal referenciado por channel_id
      // (whatsapp_cloud = Meta oficial direto; whatsapp_gupshup = BSP Gupshup).
      const { data: stChannel } = await supabase
        .from('channels_crmecoup')
        .select('id, type, org_id')
        .eq('id', channelId)
        .maybeSingle();
      if (!stChannel) throw new Error('send_template: canal não encontrado');

      // Fase 107-02c: botões QUICK_REPLY do template (flag interactive_messages, default OFF).
      // config.buttons = [{id: btn_*, index: posição no template, text}] gerado pelo form (107-02d).
      let stButtons: SendTemplateButton[] = [];
      if (Array.isArray(config.buttons) && config.buttons.length > 0) {
        const { data: stFlagRow } = await supabase
          .from('organizations_crmecoup').select('feature_flags').eq('id', stChannel.org_id).single();
        if (stFlagRow?.feature_flags?.interactive_messages === true) {
          stButtons = sanitizeSendTemplateButtons(config.buttons);
        } else {
          console.warn('  ⚠️ send_template: config.buttons IGNORADO, flag interactive_messages OFF na org; template enviado sem espera de clique');
        }
      }
      const stWait = stButtons.length > 0 && config.wait_for_reply !== false;

      if (stChannel.type === 'whatsapp_cloud') {
        // ===== Fase 97: template pela Meta Cloud oficial DIRETO (reusa lib da Fase 99) =====
        const orgId = stChannel.org_id;
        const tplConfig = config.template_config as
          | { template?: { id?: string }; mapping?: Record<string, unknown> }
          | undefined;
        if (!tplConfig?.template?.id || !tplConfig.mapping) {
          throw new Error('send_template: canal oficial (whatsapp_cloud) exige template_config (template + mapping)');
        }

        // Re-buscar o template FRESCO (não confiar no snapshot gravado): precisa existir
        // para este canal e estar APPROVED. Evita disparar template editado/despublicado.
        const { data: tplRow } = await supabase
          .from('whatsapp_cloud_templates_crmecoup')
          .select('id, name, language, category, components, status')
          .eq('id', tplConfig.template.id)
          .eq('channel_id', channelId)
          .maybeSingle();
        if (!tplRow) throw new Error('send_template: template não encontrado para este canal');
        if (tplRow.status !== 'APPROVED') {
          throw new Error(`send_template: template não está APPROVED (status=${tplRow.status})`);
        }

        const spec = parseTemplateParams(tplRow.category, (tplRow.components || []) as any);

        const cloudContactIds: string[] = config.contact_ids && config.contact_ids.length > 0
          ? config.contact_ids
          : (context.contact?.id ? [context.contact.id] : []);
        if (cloudContactIds.length === 0) throw new Error('send_template: nenhum contato especificado');

        const nowIso = new Date().toISOString();
        const cloudResults: Array<{ contactId: string; success: boolean; result?: any; error?: string }> = [];
        let stCloudConvId: string | null = null;

        for (const cid of cloudContactIds) {
          try {
            const { data: c } = await supabase
              .from('contacts_crmecoup')
              .select('id, phone, name, email, attributes_json, org_id')
              .eq('id', cid)
              .maybeSingle();
            // NÃO prependar 55 às cegas (ver bug telefone internacional); só remove não-dígitos.
            const to = (c?.phone || '').replace(/\D/g, '');
            if (!to) {
              cloudResults.push({ contactId: cid, success: false, error: 'contato sem telefone' });
              continue;
            }

            // Resolver os components por contato. Expressões {{...}} (kind:'template')
            // interpolam contra o contexto da automação, com o contato do LOOP em
            // context.contact (não o do gatilho) — importante em envio multi-contato.
            const perContext = { ...context, contact: { ...(context.contact || {}), ...c } } as ExecutionContext;
            const contactData = {
              name: c?.name,
              phone: c?.phone,
              email: c?.email,
              attributes: c?.attributes_json,
            };
            const values = resolveMappingToParamValues(spec, tplConfig.mapping as any, contactData, {
              // F4 (100-02): parâmetro de template HSM enviado ao cliente — não vaza {{...}} cru.
              interpolate: (s: string) => interpolateTemplate(s, perContext, { blankUnresolved: true }),
            });
            // Fase 107-02c: payload do quick_reply = btn_id (matching por id no resume).
            // Só sobrescreve índices que SÃO quick_reply no template FRESCO (url/copy_code intocados).
            for (const b of stButtons) {
              if (spec.buttons.some((sb) => sb.index === b.index && sb.subType === 'quick_reply')) {
                values.buttons[b.index] = b.id;
              }
            }
            const missing = missingParams(spec, values);
            if (missing.length > 0) {
              cloudResults.push({ contactId: cid, success: false, error: `parâmetros faltando: ${missing.join(', ')}` });
              continue;
            }
            const components = buildSendComponents(spec, values);

            // Find-or-create conversa NO CANAL CLOUD do nó (não "qualquer canal ativo").
            const cOrg = c?.org_id || orgId;
            let convId: string;
            const { data: existingConv } = await supabase
              .from('conversations_crmecoup')
              .select('id')
              .eq('contact_id', cid)
              .eq('channel_id', channelId)
              .eq('org_id', cOrg)
              .maybeSingle();
            if (existingConv) {
              convId = existingConv.id;
            } else {
              const { data: newConv, error: convErr } = await supabase
                .from('conversations_crmecoup')
                .insert({ contact_id: cid, channel_id: channelId, org_id: cOrg, status: 'open', last_message_at: nowIso })
                .select('id')
                .single();
              if (convErr || !newConv) {
                cloudResults.push({ contactId: cid, success: false, error: `falha ao abrir conversa: ${convErr?.message || 'insert vazio'}` });
                continue;
              }
              convId = newConv.id;
            }
            stCloudConvId = convId;

            // Pré-inserir a mensagem com automation_sent:true ANTES do envio: sem a marca,
            // o trigger de handover interpreta como mensagem de humano e pausa a IA da
            // conversa. O edge recebe message_id e faz UPDATE (status/wamid) na mesma linha.
            const { data: preMsg, error: preErr } = await supabase
              .from('messages_crmecoup')
              .insert({
                org_id: cOrg,
                conversation_id: convId,
                contact_id: cid,
                direction: 'out',
                body: `[template:${tplRow.name}]`,
                status: 'queued',
                metadata_json: { automation_sent: true, wacl_template: { name: tplRow.name, language: tplRow.language, components } },
                created_at: nowIso,
              })
              .select('id')
              .single();
            if (preErr || !preMsg) {
              cloudResults.push({ contactId: cid, success: false, error: `falha ao preparar mensagem: ${preErr?.message || 'insert vazio'}` });
              continue;
            }

            const { data, error } = await supabase.functions.invoke('whatsapp-cloud-send', {
              body: {
                channel_id: channelId,
                conversation_id: convId,
                message_id: preMsg.id,
                to,
                type: 'template',
                template: { name: tplRow.name, language: tplRow.language, components },
              },
            });
            if (error) {
              // Extrair mensagem honesta do corpo quando possível.
              let msg = error.message || 'erro no envio do template cloud';
              try {
                const errBody = await (error as any).context?.json?.();
                if (errBody?.error) msg = errBody.error;
              } catch { /* corpo indisponível — mantém error.message */ }
              // Só marca failed se a linha ainda não foi tocada pelo edge (erro pré-persist),
              // pra não sobrescrever o error_json detalhado que o edge já gravou.
              const { data: cur } = await supabase
                .from('messages_crmecoup').select('status').eq('id', preMsg.id).maybeSingle();
              if (cur && (cur.status === 'queued' || cur.status === 'sending')) {
                await supabase.from('messages_crmecoup').update({ status: 'failed' }).eq('id', preMsg.id);
              }
              cloudResults.push({ contactId: cid, success: false, error: msg });
            } else if (data && data.success === false) {
              cloudResults.push({ contactId: cid, success: false, error: data.error || 'envio do template falhou' });
            } else {
              cloudResults.push({ contactId: cid, success: true, result: data });
            }
          } catch (error: any) {
            cloudResults.push({ contactId: cid, success: false, error: error.message });
          }
        }

        const cloudSent = cloudResults.filter((r) => r.success).length;
        if (cloudSent === 0) {
          const errs = [...new Set(cloudResults.map((r) => r.error).filter(Boolean))].join('; ');
          throw new Error(`send_template: nenhum envio bem-sucedido (${errs})`);
        }
        if (stWait && cloudContactIds.length === 1 && cloudSent === 1 && stCloudConvId) {
          // Guard de conversa dos webhooks compara context_snapshot.conversation.id com a
          // inbound: apontar pra conversa DO NÓ antes de pausar (pode divergir da do gatilho).
          context.conversation = { ...(context.conversation || {}), id: stCloudConvId, channel_id: channelId, contact_id: cloudContactIds[0] };
          const stToMs = conversationTimeoutMs(config.timeout_value, config.timeout_unit);
          return await pauseConversationExecution(
            supabase, executionId, node.id, cloudContactIds[0],
            new Date(Date.now() + stToMs), context,
            { node_id: node.id, step_index: 0, awaiting: 'buttons', buttons: stButtons.map((b) => ({ id: b.id, title: b.title })), degraded: false }
          );
        }
        if (stWait && cloudContactIds.length > 1) {
          console.warn('  ⚠️ send_template: buttons com múltiplos contatos, enviado sem espera de clique (pausa é slot único); fluxo segue a saída default');
        }
        return { output: { templates_sent: cloudSent, total: cloudContactIds.length, template_id: tplRow.id, provider: 'whatsapp_cloud', results: cloudResults, buttons_sent: stButtons.length } };
      }

      if (stChannel.type !== 'whatsapp_gupshup') {
        throw new Error(`send_template: canal do tipo '${stChannel.type}' não suporta envio de template`);
      }

      // ===== Gupshup (Fase 88): caminho original, inalterado =====
      const templateId = config.template_id;
      if (!templateId) throw new Error('send_template: template (template_id) não configurado');

      // variables: Record índice→valor ('1','2',...) → params[] posicional interpolado.
      // Gupshup é ESTRITAMENTE posicional {{1}},{{2}}... (não usar nomes).
      const variables = (config.variables || {}) as Record<string, string>;
      const idxKeys = Object.keys(variables)
        .map((k) => parseInt(k, 10))
        .filter((n) => Number.isFinite(n) && n >= 1);
      const maxIdx = idxKeys.length > 0 ? Math.max(...idxKeys) : 0;
      const params: string[] = [];
      for (let i = 1; i <= maxIdx; i++) {
        // F4 (100-02): parâmetro posicional do template Gupshup enviado ao cliente.
        params.push(interpolateTemplate(variables[String(i)] || '', context, { blankUnresolved: true }));
      }

      // Destinatários: explícitos (config.contact_ids) ou o contato do trigger.
      const contactIds = config.contact_ids && config.contact_ids.length > 0
        ? config.contact_ids
        : (context.contact?.id ? [context.contact.id] : []);
      if (contactIds.length === 0) {
        throw new Error('send_template: nenhum contato especificado');
      }

      console.log(`  📤 Action send_template: template=${templateId} para ${contactIds.length} contato(s), ${params.length} variável(is)`);

      // Envio serial por contato. Caso de uso = 1 lead frio por webhook. Pra disparo em
      // MASSA (lista grande) o caminho certo é `campaigns`, não este nó (risco de timeout
      // da edge + rate limit Gupshup; o retry/backoff fica no gupshup-template-send).
      const results: Array<{ contactId: string; success: boolean; result?: any; error?: string }> = [];
      let stGsConvId: string | null = null;
      for (const contactId of contactIds) {
        try {
          const { data: contact } = await supabase
            .from('contacts_crmecoup')
            .select('phone')
            .eq('id', contactId)
            .maybeSingle();
          // NÃO prependar 55 às cegas (ver bug telefone internacional); só remove não-dígitos.
          // gupshup-template-send valida isE164 (10-15) e rejeita honesto se inválido.
          const to = (contact?.phone || '').replace(/\D/g, '');
          if (!to) {
            results.push({ contactId, success: false, error: 'contato sem telefone' });
            continue;
          }
          // Fase 107-02c: com espera ligada, resolver a conversa ANTES do envio (semântica
          // idêntica ao find-or-create do gupshup-template-send: não-resolved mais recente,
          // senão cria) e passar conversation_id no invoke, pra pausar com a conversa certa.
          if (stWait && contactIds.length === 1) {
            const { data: gsConv } = await supabase
              .from('conversations_crmecoup')
              .select('id')
              .eq('org_id', stChannel.org_id)
              .eq('channel_id', channelId)
              .eq('contact_id', contactId)
              .neq('status', 'resolved')
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle();
            if (gsConv) {
              stGsConvId = gsConv.id;
            } else {
              const { data: gsNew } = await supabase
                .from('conversations_crmecoup')
                .insert({ org_id: stChannel.org_id, channel_id: channelId, contact_id: contactId, platform: 'whatsapp', status: 'open', last_message_at: new Date().toISOString() })
                .select('id')
                .single();
              stGsConvId = gsNew?.id ?? null;
            }
          }
          const { data, error } = await supabase.functions.invoke('gupshup-template-send', {
            body: {
              channel_id: channelId, to, template_id: templateId, params,
              ...(stGsConvId ? { conversation_id: stGsConvId } : {}),
              // Fase 107-02c: primeiro caller da infra postback_texts (gupshup-template-send:60,
              // 325-327): o postbackText volta no clique como btn_id (matching por id no resume).
              ...(stButtons.length > 0 ? { postback_texts: stButtons.map((b) => ({ index: b.index, text: b.id })) } : {}),
            },
          });
          if (error) {
            // Extrair a mensagem honesta do corpo (ex: TEMPLATE_NOT_APPROVED) quando possível.
            let msg = error.message || 'erro no envio do template';
            try {
              const errBody = await (error as any).context?.json?.();
              if (errBody?.error) msg = errBody.error;
            } catch { /* corpo indisponível — mantém error.message */ }
            results.push({ contactId, success: false, error: msg });
          } else {
            results.push({ contactId, success: true, result: data });
          }
        } catch (error: any) {
          results.push({ contactId, success: false, error: error.message });
        }
      }

      const sent = results.filter((r) => r.success).length;
      if (sent === 0) {
        const errs = [...new Set(results.map((r) => r.error).filter(Boolean))].join('; ');
        throw new Error(`send_template: nenhum envio bem-sucedido (${errs})`);
      }
      if (stWait && contactIds.length === 1 && sent === 1 && stGsConvId) {
        // Guard de conversa dos webhooks compara context_snapshot.conversation.id com a
        // inbound: apontar pra conversa DO NÓ antes de pausar (pode divergir da do gatilho).
        context.conversation = { ...(context.conversation || {}), id: stGsConvId, channel_id: channelId, contact_id: contactIds[0] };
        const stToMs = conversationTimeoutMs(config.timeout_value, config.timeout_unit);
        return await pauseConversationExecution(
          supabase, executionId, node.id, contactIds[0],
          new Date(Date.now() + stToMs), context,
          { node_id: node.id, step_index: 0, awaiting: 'buttons', buttons: stButtons.map((b) => ({ id: b.id, title: b.title })), degraded: false }
        );
      }
      if (stWait && contactIds.length > 1) {
        console.warn('  ⚠️ send_template: buttons com múltiplos contatos, enviado sem espera de clique (pausa é slot único); fluxo segue a saída default');
      }
      return { output: { templates_sent: sent, total: contactIds.length, template_id: templateId, results, buttons_sent: stButtons.length } };
    }

    case 'create_deal': {
      const orgId = context.trigger_data.org_id;

      // Legacy compat: if old flows carry config.stage (string name) and no stage_id, resolve by name.
      if (!config.stage_id && config.stage) {
        const { data: legacyStage } = await supabase
          .from('stages_crmecoup')
          .select('id, pipeline_id')
          .eq('org_id', orgId)
          .eq('name', config.stage)
          .maybeSingle();
        if (legacyStage) {
          config.stage_id = legacyStage.id;
          config.pipeline_id ||= legacyStage.pipeline_id;
          console.warn(
            `  ⚠️  create_deal: legacy "stage" config ('${config.stage}') resolved by name lookup. Migrate to stage_id.`
          );
        }
      }

      if (!config.pipeline_id || !config.stage_id) {
        throw new Error('create_deal requires pipeline_id and stage_id in config');
      }

      // CRMW-02 (Fase 100-03): deals_crmecoup.contact_id é NOT NULL — sem contato no
      // contexto, o insert abaixo estoura violação de constraint sem explicar o motivo.
      if (!context.contact?.id) {
        throw new Error('create_deal requer um contato no contexto (rode um nó Criar Contato antes ou use um gatilho que forneça contato).');
      }

      const title = interpolateTemplate(config.title_template || config.title, context);

      // Fase 85 Onda 2: value aceita template (ex: {{webhook_payload.valor}}) e é convertido
      // pra número. Antes ia cru pro insert numérico → template quebrava a execução no cast.
      let dealValue: number | null = null;
      if (config.value !== undefined && config.value !== null && config.value !== '') {
        const rawValue = typeof config.value === 'string'
          ? interpolateTemplate(config.value, context)
          : config.value;
        const parsedValue = Number(rawValue);
        if (Number.isNaN(parsedValue)) {
          throw new Error(`create_deal: value "${rawValue}" não é um número válido`);
        }
        dealValue = parsedValue;
      }

      const { data, error } = await supabase
        .from('deals_crmecoup')
        .insert({
          org_id: orgId,
          contact_id: context.contact?.id,
          pipeline_id: config.pipeline_id,
          stage_id: config.stage_id,
          title,
          value: dealValue,
        })
        .select()
        .single();

      if (error) throw error;

      // Permite que um move_deal subsequente no mesmo flow reutilize este deal_id.
      context.variables = context.variables || {};
      context.variables.last_deal_id = data.id;

      console.log(`  ✓ Action create_deal: ${title}`);
      return { output: { deal_created: true, deal_id: data.id } };
    }

    case 'move_deal': {
      const orgId = context.trigger_data.org_id;

      // Legacy compat: se veio target_stage (nome legado) e não target_stage_id, resolver por nome.
      if (!config.target_stage_id && config.target_stage) {
        const { data: legacyStage } = await supabase
          .from('stages_crmecoup')
          .select('id')
          .eq('org_id', orgId)
          .eq('name', config.target_stage)
          .maybeSingle();
        if (legacyStage) {
          config.target_stage_id = legacyStage.id;
          console.warn(
            `  ⚠️  move_deal: legacy "target_stage" ('${config.target_stage}') resolved by name lookup. Migrate to target_stage_id.`
          );
        }
      }

      if (!config.target_stage_id) {
        throw new Error('move_deal requires target_stage_id');
      }

      // Fase 85 Onda 2: deal_id_field (quando resolve) tem prioridade, mas SEM ele — ou quando
      // o path não resolve — cai pro context.deal ou last_deal_id (create_deal anterior). Antes o
      // ternário travava no path e o combo create_deal→move_deal (default 'deal.id') nunca achava.
      const dealId =
        (config.deal_id_field ? getValueFromContext(config.deal_id_field, context) : null) ||
        context.deal?.id ||
        context.variables?.last_deal_id;

      if (!dealId) {
        throw new Error('move_deal: no deal_id resolved (provide deal_id_field, context.deal or run create_deal first)');
      }

      // Fase 85 Onda 4: "Novo Valor" do form era ignorado (só stage_id era atualizado).
      const dealUpdates: Record<string, unknown> = { stage_id: config.target_stage_id };
      if (config.value !== undefined && config.value !== null && config.value !== '') {
        const rawValue = typeof config.value === 'string'
          ? interpolateTemplate(config.value, context)
          : config.value;
        const parsedValue = Number(rawValue);
        if (Number.isNaN(parsedValue)) {
          throw new Error(`move_deal: value "${rawValue}" não é um número válido`);
        }
        dealUpdates.value = parsedValue;
      }

      // CRMW-04 (Fase 100-03): checar rowcount — UPDATE sem match (deal de outra org, ou
      // deal_id que não existe mais) rodava silencioso e reportava deal_moved:true de graça.
      const { data: moved, error } = await supabase
        .from('deals_crmecoup')
        .update(dealUpdates)
        .eq('id', dealId)
        .eq('org_id', orgId) // SECURITY #26: service-role bypassa RLS; filtra por org da automação
        .select('id');
      if (error) throw error;
      const moveResult = interpretMoveResult(moved?.length ?? 0);
      if (!moveResult.deal_moved) console.warn(`  ⚠️  move_deal: 0 linhas (${moveResult.reason}) deal=${dealId}`);
      else console.log(`  ✓ Action move_deal: ${dealId} → stage_id=${config.target_stage_id}`);
      return { output: { deal_moved: moveResult.deal_moved, deal_id: dealId, ...(moveResult.reason ? { reason: moveResult.reason } : {}) } };
    }

    case 'create_contact': {
      // Fase 84-04: upsert de contato a partir do contexto (caso típico: payload de webhook).
      // Único node que CRIA contato — injeta context.contact pros nodes seguintes
      // (create_deal, add_tag, update_contact etc. passam a ter contato resolvido).
      const orgId = context.org_id || context.trigger_data?.org_id;
      if (!orgId) throw new Error('create_contact: org_id ausente no contexto');

      // Interpola e descarta template não-resolvido (interpolateTemplate mantém o
      // literal {{...}} quando o path não existe no contexto — aqui isso vira vazio,
      // não um contato chamado "{{webhook_payload.nome}}").
      const resolveTemplate = (tpl?: string): string => {
        const out = interpolateTemplate(tpl || '', context).trim();
        return out.includes('{{') ? '' : out;
      };

      const name = resolveTemplate(config.name_template);
      // Fase 104-06a: fonte única corrigida — internacional preservado, sem 55-cego nem 9º injetado.
      const phone = normalizePhoneNumber(resolveTemplate(config.phone_template));
      const email = resolveTemplate(config.email_template).toLowerCase();
      const matchBy: 'phone' | 'email' = config.match_by === 'email' ? 'email' : 'phone';

      if (matchBy === 'phone' && !phone) {
        throw new Error('create_contact: telefone vazio ou não resolvido (match_by=phone)');
      }
      if (matchBy === 'email' && !email) {
        throw new Error('create_contact: email vazio ou não resolvido (match_by=email)');
      }

      // Atributos custom → attributes_json (merge). Valor não-resolvido é pulado.
      const customAttrs: Record<string, unknown> = {};
      for (const [k, v] of Object.entries((config.attributes || {}) as Record<string, unknown>)) {
        if (!k) continue;
        const resolved = typeof v === 'string' ? resolveTemplate(v) : v;
        if (resolved !== '' && resolved !== undefined && resolved !== null) {
          customAttrs[k] = resolved;
        }
      }

      let contact: any;
      let wasCreated = false;

      if (matchBy === 'phone') {
        // Reusa o helper do webhook: normalização + race protection UNIQUE(org_id,phone)
        const res = await findOrCreateContact(supabase, orgId, phone, name || undefined);
        contact = res.contact;
        wasCreated = res.wasCreated;
      } else {
        // match por email: find → insert (email não tem UNIQUE; webhook único não racea)
        const { data: existing, error: findErr } = await supabase
          .from('contacts_crmecoup')
          .select('*')
          .eq('org_id', orgId)
          .ilike('email', email)
          .limit(1)
          .maybeSingle();
        if (findErr) throw findErr;
        if (existing) {
          contact = existing;
        } else {
          const { data: created, error: createErr } = await supabase
            .from('contacts_crmecoup')
            .insert({
              org_id: orgId,
              email,
              phone: phone || null,
              name: name || email,
            })
            .select()
            .single();
          if (createErr) throw createErr;
          contact = created;
          wasCreated = true;
        }
      }

      // Preenche/atualiza campos mapeados no contato (upsert de verdade: achou → atualiza).
      // Vazio nunca sobrescreve valor existente.
      const directUpdates: Record<string, unknown> = {};
      if (name && name !== contact.name) directUpdates.name = name;
      if (email && email !== contact.email) directUpdates.email = email;
      if (phone && phone !== contact.phone) directUpdates.phone = phone;
      if (Object.keys(customAttrs).length > 0) {
        directUpdates.attributes_json = { ...(contact.attributes_json || {}), ...customAttrs };
      }
      if (Object.keys(directUpdates).length > 0) {
        const { data: updated, error: updErr } = await supabase
          .from('contacts_crmecoup')
          .update(directUpdates)
          .eq('id', contact.id)
          .eq('org_id', orgId)
          .select()
          .single();
        if (updErr) throw updErr;
        contact = updated;
      }

      // CHAVE da fase 84: contato entra no contexto — habilita os nodes seguintes.
      context.contact = { ...contact, org_id: orgId };
      context.variables = context.variables || {};
      context.variables.last_contact_id = contact.id;

      console.log(
        `  ✓ Action create_contact: ${contact.id} (${wasCreated ? 'created' : 'updated'}, match_by=${matchBy})`
      );
      return {
        output: {
          contact_id: contact.id,
          created: wasCreated,
          updated: !wasCreated,
          fields_updated: Object.keys(directUpdates),
        },
      };
    }

    case 'update_contact': {
      const contactId = context.contact?.id;
      if (!contactId) throw new Error('update_contact: no contact in context');
      const orgId = context.org_id; // SECURITY #26: org canônico (F2) p/ filtrar leitura+escrita

      let rawUpdates: Record<string, unknown> = config.updates || {};
      // ONDA3 AUT-09/19: form grava { field_path, value, value_type }; montar updates.
      // field_path do form e nome simples ('name','email','phone','company','notes','custom_field').
      if (Object.keys(rawUpdates).length === 0 && config.field_path) {
        rawUpdates = { [String(config.field_path)]: config.value };
      }
      // Whitelist de colunas editáveis. Qualquer outro campo (ex: notes inexistente,
      // ou tentativa de mudar org_id) cai em attributes_json via merge.
      const ALLOWED = new Set(['name', 'email', 'phone', 'avatar_url']);
      const directUpdates: Record<string, unknown> = {};
      const customAttrs: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(rawUpdates)) {
        const interpolated = typeof v === 'string' ? interpolateTemplate(v, context) : v;
        if (ALLOWED.has(k)) directUpdates[k] = interpolated;
        else customAttrs[k] = interpolated;
      }

      // Se há campos custom, merge em attributes_json
      if (Object.keys(customAttrs).length > 0) {
        const { data: cur } = await supabase
          .from('contacts_crmecoup')
          .select('attributes_json')
          .eq('id', contactId)
          .eq('org_id', orgId)
          .single();
        directUpdates.attributes_json = { ...(cur?.attributes_json || {}), ...customAttrs };
      }

      if (Object.keys(directUpdates).length === 0) {
        console.log(`  ⚠️  update_contact: nothing to update`);
        return { output: { contact_updated: false, reason: 'no_fields' } };
      }

      const { error } = await supabase
        .from('contacts_crmecoup')
        .update(directUpdates)
        .eq('id', contactId)
        .eq('org_id', orgId); // SECURITY #26: filtra escrita por org da automação

      if (error) throw error;

      console.log(`  ✓ Action update_contact: ${contactId} (direct=${Object.keys(directUpdates).filter(k => k!=='attributes_json').join(',') || '-'}, custom=${Object.keys(customAttrs).join(',') || '-'})`);
      return { output: { contact_updated: true, fields: Object.keys(directUpdates), custom_fields: Object.keys(customAttrs) } };
    }

    case 'add_tag': {
      if (!config.tag_name) throw new Error('add_tag requires tag_name');
      const orgId = context.trigger_data?.org_id || context.contact?.org_id;
      if (!orgId) throw new Error('add_tag: org_id not found in context');

      const targetType = config.target_type || 'contact';
      const targetId =
        targetType === 'contact'
          ? context.contact?.id
          : context.deal?.id || context.variables?.last_deal_id;
      if (!targetId) throw new Error(`add_tag: no ${targetType} in context`);

      const tagName = interpolateTemplate(config.tag_name, context) || config.tag_name;

      // Upsert tag (ignora se já existe)
      const { data: tag, error: tagError } = await supabase
        .from('tags_crmecoup')
        .upsert(
          {
            org_id: orgId,
            name: tagName,
            color: config.color || '#6366f1',
          },
          { onConflict: 'org_id,name' }
        )
        .select()
        .single();

      if (tagError || !tag) {
        throw new Error(`add_tag: failed to upsert tag: ${tagError?.message}`);
      }

      // Upsert relação (idempotente) — junction table tem org_id denormalizado.
      const tableName =
        targetType === 'contact' ? 'contact_tags_crmecoup' : 'deal_tags_crmecoup';
      const fkName = targetType === 'contact' ? 'contact_id' : 'deal_id';

      const { error: relError } = await supabase
        .from(tableName)
        .upsert(
          {
            [fkName]: targetId,
            tag_id: tag.id,
            org_id: orgId,
          },
          { onConflict: `${fkName},tag_id` }
        );

      if (relError) {
        throw new Error(`add_tag: failed to attach tag to ${targetType}: ${relError.message}`);
      }

      console.log(`  ✓ Action add_tag: "${tagName}" → ${targetType} ${targetId}`);
      return {
        output: {
          tag_added: true,
          tag_id: tag.id,
          tag_name: tagName,
          target_type: targetType,
          target_id: targetId,
        },
      };
    }

    case 'remove_tag': {
      if (!config.tag_name) throw new Error('remove_tag requires tag_name');
      const orgId = context.trigger_data?.org_id || context.contact?.org_id;
      if (!orgId) throw new Error('remove_tag: org_id not found in context');

      const targetType = config.target_type || 'contact';
      const targetId =
        targetType === 'contact'
          ? context.contact?.id
          : context.deal?.id || context.variables?.last_deal_id;
      if (!targetId) throw new Error(`remove_tag: no ${targetType} in context`);

      const tagName = interpolateTemplate(config.tag_name, context) || config.tag_name;

      const { data: tag } = await supabase
        .from('tags_crmecoup')
        .select('id')
        .eq('org_id', orgId)
        .eq('name', tagName)
        .maybeSingle();

      if (!tag) {
        console.log(`  ⚠️  Action remove_tag: tag "${tagName}" not found (no-op)`);
        return { output: { tag_removed: false, reason: 'tag_not_found', tag_name: tagName } };
      }

      const tableName =
        targetType === 'contact' ? 'contact_tags_crmecoup' : 'deal_tags_crmecoup';
      const fkName = targetType === 'contact' ? 'contact_id' : 'deal_id';

      const { error: delError } = await supabase
        .from(tableName)
        .delete()
        .eq(fkName, targetId)
        .eq('tag_id', tag.id);

      if (delError) {
        throw new Error(`remove_tag: failed to detach tag: ${delError.message}`);
      }

      console.log(`  ✓ Action remove_tag: "${tagName}" ← ${targetType} ${targetId}`);
      return {
        output: {
          tag_removed: true,
          tag_id: tag.id,
          tag_name: tagName,
          target_type: targetType,
          target_id: targetId,
        },
      };
    }

    case 'webhook_http': {
      const url = interpolateTemplate(config.url, context);
      // Fase 100-04 INT-06: body vazio NUNCA serializa o context inteiro (vazava
      // variables/tokens/PII pro endpoint de destino) — vira '{}' explícito.
      const body = resolveWebhookBody(config.body, context, interpolateTemplate);

      // SSRF protection: validate interpolated URL before fetching
      try {
        validateUrl(url);
      } catch (err) {
        if (err instanceof SsrfError) {
          console.error(`  SSRF blocked in webhook_http: ${err.message}`);
          return {
            output: {
              webhook_called: false,
              error: `URL blocked by SSRF protection: ${err.message}`,
            },
          };
        }
        throw err;
      }

      // INT-03: headers interpolam (habilita encadeamento de token/variável em Authorization etc).
      const whHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      for (const [k, v] of Object.entries((config.headers || {}) as Record<string, unknown>)) whHeaders[k] = interpolateTemplate(String(v), context);
      const response = await fetch(url, {
        method: config.method || 'POST',
        headers: whHeaders,
        body,
        // SSRF: NÃO seguir redirects. validateUrl só checa a URL inicial; um endpoint
        // público poderia 3xx→IP interno (ex: 169.254.169.254 metadata). 'manual' não segue.
        redirect: 'manual',
      });

      // Redirect NÃO seguido (redirect:'manual'). Deno devolve o 3xx real (status 3xx);
      // ambientes spec-browser devolvem opaqueredirect (type/status 0). Cobre os dois.
      if (
        (response.status >= 300 && response.status < 400) ||
        response.type === 'opaqueredirect' ||
        response.status === 0
      ) {
        console.error(`  SSRF blocked in webhook_http: redirect not followed (${url})`);
        return { output: { webhook_called: false, error: 'redirect blocked by SSRF protection' } };
      }

      // Fase 68-05 AUTOMACOES-29: aceitar respostas text/204/não-JSON (copiar padrão do api_request)
      const contentType = response.headers.get('content-type') || '';
      const responseData = contentType.includes('application/json')
        ? await response.json().catch(() => null)
        : await response.text();
      console.log(`  ✓ Action webhook_http: ${config.method} ${url} → ${response.status}`);

      // INT-02: paridade com api_request — grava a resposta em context.variables pra
      // encadear em nós seguintes (nodeOutputs.webhook_http='webhook_response').
      context.variables['webhook_response'] = responseData;

      return { output: { webhook_called: true, status: response.status, response: responseData } };
    }

    case 'ai_knowledge_search': {
      console.log(`  🔍 Action ai_knowledge_search: Buscando na base de conhecimento...`);

      // Buscar configuração de IA ativa da organização
      const orgId = context.trigger_data?.org_id || context.contact?.org_id;
      if (!orgId) {
        throw new Error('org_id não encontrado no contexto');
      }

      // ONDA3 AUT-10/16: query_field e um PATH do contexto (ex: 'message.body').
      // {{...}} -> template; path pontilhado -> getValueFromContext; resto -> literal/template.
      const rawQueryField = String(config.query_field || 'message.body');
      let query: string;
      if (rawQueryField.includes('{{')) {
        query = interpolateTemplate(rawQueryField, context);
      } else if (/^\w+(\.\w+)+$/.test(rawQueryField.trim())) {
        query = String(getValueFromContext(rawQueryField.trim(), context) ?? '');
      } else {
        query = interpolateTemplate(rawQueryField, context);
      }

      if (!query || query.trim() === '') {
        console.log(`  ⚠️  Query vazia, retornando sem resultados`);
        const resultsVarName = config.save_results_to || 'knowledge_results';
        const bestMatchVarName = config.save_best_match_to || 'best_match_content';

        context.variables[resultsVarName] = [];
        context.variables[bestMatchVarName] = null;

        return {
          output: {
            [resultsVarName]: [],
            [bestMatchVarName]: null,
            total_results: 0,
            query: '',
          }
        };
      }

      console.log(`  📝 Query: "${query.substring(0, 50)}..."`);

      const matchThreshold = config.match_threshold || 0.7;
      const topK = config.top_k || 3;

      console.log(`  🎯 Threshold: ${matchThreshold}, Top K: ${topK}`);

      // Chamar Edge Function de knowledge search
      const { data: searchResponse, error: searchError } = await supabase.functions.invoke('ai-knowledge-search', {
        body: {
          org_id: orgId,
          query: query,
          match_threshold: matchThreshold,
          match_count: topK,
          include_embedding: false,
        }
      });

      if (searchError) {
        console.error(`  ❌ Erro ao buscar knowledge base:`, searchError);
        throw new Error(`Erro ao buscar base de conhecimento: ${searchError.message}`);
      }

      const results = searchResponse?.results || [];
      const totalResults = results.length;

      console.log(`  ✅ ${totalResults} resultado(s) encontrado(s)`);

      if (totalResults > 0) {
        console.log(`  📊 Melhor match: "${results[0].title}" (similaridade: ${(results[0].similarity * 100).toFixed(1)}%)`);
      }

      // Salvar em variáveis de contexto
      const resultsVarName = config.save_results_to || 'knowledge_results';
      const bestMatchVarName = config.save_best_match_to || 'best_match_content';

      context.variables[resultsVarName] = results;
      context.variables[bestMatchVarName] = totalResults > 0 ? results[0].content : null;

      // Também salvar título e metadata do melhor resultado
      if (totalResults > 0) {
        context.variables[`${bestMatchVarName}_title`] = results[0].title;
        context.variables[`${bestMatchVarName}_similarity`] = results[0].similarity;
        context.variables[`${bestMatchVarName}_metadata`] = results[0].metadata;
      }

      return {
        output: {
          [resultsVarName]: results,
          [bestMatchVarName]: totalResults > 0 ? results[0].content : null,
          total_results: totalResults,
          best_similarity: totalResults > 0 ? results[0].similarity : 0,
          query: query,
          latency_ms: searchResponse?.latency_ms,
        }
      };
    }

    case 'ai_chat': {
      console.log(`  🤖 Action ai_chat: Gerando resposta com IA...`);

      // Buscar configuração de IA ativa da organização
      const orgId = context.trigger_data?.org_id || context.contact?.org_id;
      if (!orgId) {
        throw new Error('org_id não encontrado no contexto');
      }

      // GUARD (Fase 39-01): Pular se conversation tem is_ai_enabled=false
      // Evita que IA responda por cima de atendente humano após pause/handover
      const guardConversationId =
        context.trigger_data?.conversation_id ||
        context.message?.conversation_id ||
        (context as any)?.conversation?.id;

      if (guardConversationId) {
        const { data: convGuard } = await supabase
          .from('conversations_crmecoup')
          .select('is_ai_enabled, assignee_id, handover_reason')
          .eq('id', guardConversationId)
          .maybeSingle();

        if (convGuard && convGuard.is_ai_enabled === false) {
          console.log(
            `  ⏭️  ai_chat skipped: is_ai_enabled=false (assignee=${convGuard.assignee_id ?? 'null'}, reason=${convGuard.handover_reason ?? 'null'})`
          );
          return {
            output: {
              skipped: true,
              reason: 'AI disabled for this conversation',
              ai_response: null,
              conversation_id: guardConversationId,
              assignee_id: convGuard.assignee_id ?? null,
              handover_reason: convGuard.handover_reason ?? null,
            },
          };
        }
      }

      // DEBOUNCE (Fase 90): mensagens inbound em rajada (ex: "Oi" + "Pode sim" com 3s
      // de diferença) disparam execuções paralelas que respondem em duplicata intercalada.
      // Se já existe inbound MAIS NOVO que a mensagem deste trigger, esta execução pula:
      // a execução da mensagem mais nova responde com o histórico completo (inclui ambas).
      const debounceTriggerMsgId =
        context.trigger_data?.message_id || context.message?.id || null;
      if (debounceTriggerMsgId && guardConversationId && context.trigger_data?.direction !== 'out') {
        const { data: latestInbound } = await supabase
          .from('messages_crmecoup')
          .select('id')
          .eq('conversation_id', guardConversationId)
          .eq('direction', 'in')
          .is('deleted_at', null)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (latestInbound && latestInbound.id !== debounceTriggerMsgId) {
          console.log(
            `  ⏭️  ai_chat skipped: superseded por inbound mais novo (trigger=${debounceTriggerMsgId}, latest=${latestInbound.id})`
          );
          return {
            output: {
              skipped: true,
              reason: 'superseded_by_newer_inbound',
              ai_response: null,
              conversation_id: guardConversationId,
              trigger_message_id: debounceTriggerMsgId,
              latest_message_id: latestInbound.id,
            },
          };
        }
      }

      // Fase 65-03 (IA-02): pickActiveAIConfig — deterministico com 2+ providers ativos
      const aiConfig = await pickActiveAIConfig(supabase, orgId, config.provider || null);

      // Preparar mensagens (buscar system_message do config)
      const messages: Array<{ role: string; content: string }> = [];

      // System message (campo correto do frontend)
      const systemMessage = config.system_message || config.system_prompt || 'Você é um assistente prestativo.';
      messages.push({
        role: 'system',
        content: interpolateTemplate(systemMessage, context)
      });

      // User message - usar corpo da mensagem recebida como padrão
      const userMessage = interpolateTemplate(
        config.user_message || config.prompt || '{{message.body}}',
        context
      );

      // =====================================================
      // Fase 45-01: Multi-turn history com tool_calls reconstruídos
      // Substitui bloco Fase 43-03 — agora carrega trio estruturado
      // assistant(tool_calls) + tool(result) + assistant(content)
      // conforme OpenAI tool-use protocol
      // =====================================================
      const historyLimit = Math.min(Math.max(parseInt(String(config.history_messages ?? 6), 10) || 6, 0), 20);
      const histConversationId =
        context.conversation?.id ||
        context.trigger_data?.conversation_id ||
        context.message?.conversation_id ||
        null;

      if (historyLimit > 0 && histConversationId) {
        try {
          // +1 porque a current msg ja foi inserida pelo webhook
          const { data: priorMsgs } = await supabase
            .from('messages_crmecoup')
            .select('id, direction, body, created_at, message_type, private, metadata_json')
            .eq('conversation_id', histConversationId)
            .is('deleted_at', null)
            .order('created_at', { ascending: false })
            .limit(historyLimit + 1);

          if (priorMsgs && priorMsgs.length > 0) {
            // Reverter e remover msg mais recente (current user message — vai ser empurrada depois)
            const ordered = priorMsgs
              .reverse()
              .slice(0, priorMsgs.length - 1)
              .filter((m: any) =>
                m.body &&
                m.body.length > 0 &&
                m.message_type !== 'activity' &&
                m.private !== true &&
                // Skip ai error messages (don't bias new turns toward retry)
                !/houve um problema|tive um problema|tentei.*mas/i.test(m.body)
              );

            // Buscar tool_calls associadas ao intervalo temporal das mensagens
            // Estratégia: janela temporal (started_at entre oldest e newest msg)
            // atribuindo cada tool call à msg outbound subsequente mais próxima
            const toolCallsByMsgId = new Map<string, Array<{
              tool_call_id: string;
              name: string;
              args: any;
              result: any;
              status: string;
            }>>();

            const aiOutboundMsgs = ordered.filter((m: any) => m.direction === 'out');

            if (aiOutboundMsgs.length > 0) {
              const oldestTs = ordered[0].created_at;
              const newestTs = ordered[ordered.length - 1].created_at;

              // Fase 90: filtrar por conversation_id — a janela temporal org-wide vazava
              // tool calls de conversas paralelas pro contexto desta conversa (deal criado
              // no contato errado, nomes de outros leads alucinados). Linhas antigas com
              // conversation_id NULL ficam de fora — seguro por design.
              const { data: toolCalls } = await supabase
                .from('ai_function_calls_crmecoup')
                .select('function_name, arguments, result, status, error_message, started_at, execution_id')
                .eq('org_id', orgId)
                .eq('conversation_id', histConversationId)
                .gte('started_at', oldestTs)
                .lte('started_at', newestTs)
                .order('started_at', { ascending: true });

              if (toolCalls && toolCalls.length > 0) {
                // Rastrear quais tool_call_ids já foram atribuídas (evitar duplicatas)
                const assignedKeys = new Set<string>();

                // Para cada msg outbound (AI), atribuir tool_calls que ocorreram ANTES dela
                // e ainda não foram atribuídas a outra msg
                for (const msg of aiOutboundMsgs) {
                  const msgTime = new Date(msg.created_at).getTime();
                  const callsForMsg = toolCalls.filter((tc: any) => {
                    const tcTime = new Date(tc.started_at).getTime();
                    const key = `${tc.execution_id ?? 'noexec'}_${tc.function_name}_${tc.started_at}`;
                    // Tool call deve ser ANTERIOR à msg e ainda não atribuída
                    return tcTime < msgTime && !assignedKeys.has(key);
                  });

                  if (callsForMsg.length > 0) {
                    const mapped = callsForMsg.map((tc: any) => {
                      const key = `${tc.execution_id ?? 'noexec'}_${tc.function_name}_${tc.started_at}`;
                      assignedKeys.add(key);
                      const toolCallId = `call_${tc.execution_id ?? 'noexec'}_${Date.parse(tc.started_at)}`;
                      // status=failed: incluir error como result pra AI saber que tentou
                      const result = tc.status === 'success'
                        ? tc.result
                        : { error: tc.error_message ?? 'tool call failed' };
                      return {
                        tool_call_id: toolCallId,
                        name: tc.function_name,
                        args: tc.arguments ?? {},
                        result,
                        status: tc.status,
                      };
                    });
                    toolCallsByMsgId.set(msg.id, mapped);
                  }
                }
              }
            }

            // Montar messages array estruturado com trio tool_calls quando aplicável
            const historyMessages: any[] = [];
            for (const m of ordered) {
              if (m.direction === 'in') {
                historyMessages.push({
                  role: 'user',
                  content: String(m.body).slice(0, 500),
                });
              } else {
                // Mensagem outbound (AI response)
                const associatedCalls = toolCallsByMsgId.get(m.id) ?? [];
                const cleanContent = String(m.body).replace(/^🤖\s*/, '').slice(0, 500);

                if (associatedCalls.length > 0) {
                  // 1. Assistant com tool_calls (sem content pois chamou tools)
                  historyMessages.push({
                    role: 'assistant',
                    content: '',
                    tool_calls: associatedCalls.map(tc => ({
                      id: tc.tool_call_id,
                      type: 'function',
                      function: {
                        name: tc.name,
                        arguments: typeof tc.args === 'string'
                          ? tc.args
                          : JSON.stringify(tc.args ?? {}),
                      },
                    })),
                  });
                  // 2. Tool result messages (truncar em 1000 chars para economizar tokens)
                  for (const tc of associatedCalls) {
                    const resultStr = typeof tc.result === 'string'
                      ? tc.result.slice(0, 1000)
                      : JSON.stringify(tc.result ?? {}).slice(0, 1000);
                    historyMessages.push({
                      role: 'tool',
                      tool_call_id: tc.tool_call_id,
                      content: resultStr,
                    });
                  }
                  // 3. Assistant com texto final
                  historyMessages.push({
                    role: 'assistant',
                    content: cleanContent,
                  });
                } else {
                  // Sem tool calls — mensagem plain assistant
                  historyMessages.push({
                    role: 'assistant',
                    content: cleanContent,
                  });
                }
              }
            }

            if (historyMessages.length > 0) {
              messages.push(...historyMessages);
              const toolTurns = Array.from(toolCallsByMsgId.values()).length;
              console.log(`  📜 Histórico: ${ordered.length} msgs carregadas (limit=${historyLimit}), ${toolTurns} turno(s) com tool_calls`);
            }
          }
        } catch (histErr) {
          console.error(`  ⚠️  Erro ao carregar histórico:`, histErr);
        }
      }

      messages.push({
        role: 'user',
        content: userMessage
      });

      console.log(`  📝 System: "${systemMessage.substring(0, 50)}..."`);
      console.log(`  📝 User: "${userMessage.substring(0, 50)}..."`);
      // =====================================================
      // AGENT SYSTEM: Resolver tools com herança
      // =====================================================
      const enableTools = config.enable_function_calling ?? true;
      let toolNames = config.enabled_tools || []; // Array de nomes de tools específicas

      // Se agent_name está configurado, resolver tools herdadas
      const agentName = config.agent_name || '';
      if (agentName && enableTools) {
        console.log(`  🤖 Agent: "${agentName}" - Resolvendo tools herdadas...`);

        try {
          // Chamar função SQL para resolver tools com herança
          const { data: resolvedTools, error: toolsError } = await supabase
            .rpc('resolve_agent_tools', {
              p_org_id: orgId,
              p_agent_name: agentName,
              p_enabled_tools: toolNames.length > 0 ? toolNames : null, // NULL = usar config do agent
            });

          if (toolsError) {
            console.error(`  ⚠️  Erro ao resolver tools do agent:`, toolsError);
            // Continuar com as tools configuradas manualmente
          } else if (resolvedTools && resolvedTools.length > 0) {
            // Usar apenas os nomes das tools resolvidas
            toolNames = resolvedTools.map((t: any) => t.tool_name);

            console.log(`  ✅ ${toolNames.length} tool(s) resolvida(s) (próprias + herdadas)`);
            console.log(`     Tools: ${toolNames.slice(0, 5).join(', ')}${toolNames.length > 5 ? '...' : ''}`);

            // Log de tools herdadas
            const inheritedTools = resolvedTools.filter((t: any) => t.source_agent !== 'self');
            if (inheritedTools.length > 0) {
              const inheritedFrom = [...new Set(inheritedTools.map((t: any) => t.source_agent))];
              console.log(`  🔗 ${inheritedTools.length} tool(s) herdada(s) de: ${inheritedFrom.join(', ')}`);
            }
          } else {
            console.log(`  ℹ️  Agent "${agentName}" não tem tools configuradas, usando padrão`);
          }
        } catch (resolveError) {
          console.error(`  ⚠️  Erro ao resolver agent tools:`, resolveError);
          // Continuar com as tools configuradas manualmente
        }
      }

      // =====================================================
      // AGENT CONFIG: Use agent's model/temperature/system_prompt if available
      // =====================================================
      let agentProvider = aiConfig.provider;
      let agentModel = aiConfig.model_name;
      // Fase 68-05 IA-27: ?? respeita temperature=0 (|| trataria 0 como falsy)
      let agentTemperature = config.temperature ?? 0.7;
      let agentMaxTokens = config.max_tokens ?? 1000;
      let agentSystemPrompt: string | null = null;

      if (agentName) {
        try {
          const { data: agentConfig, error: agentConfigError } = await supabase
            .rpc('resolve_agent_config', {
              p_org_id: orgId,
              p_agent_name: agentName,
            });

          if (agentConfigError) {
            console.error(`  ⚠️  Erro ao resolver config do agent:`, agentConfigError);
            // Fallback to org config
          } else if (agentConfig && agentConfig.length > 0) {
            const ac = agentConfig[0];
            console.log(`  🤖 Agent config: model=${ac.model}, temp=${ac.temperature}, max_tokens=${ac.max_tokens}`);

            // Use agent's model if set (detect provider from model name)
            if (ac.model) {
              agentModel = ac.model;
              if (ac.model.startsWith('claude')) {
                agentProvider = 'claude';
              } else if (ac.model.startsWith('gpt') || ac.model.startsWith('o1') || ac.model.startsWith('o3') || ac.model.startsWith('o4')) {
                agentProvider = 'openai';
              } else if (ac.model.startsWith('gemini')) {
                agentProvider = 'gemini';
              }
              // else keep org-level provider
            }

            if (ac.temperature !== null && ac.temperature !== undefined) {
              agentTemperature = Number(ac.temperature);
            }
            if (ac.max_tokens !== null && ac.max_tokens !== undefined) {
              agentMaxTokens = ac.max_tokens;
            }
            if (ac.system_prompt) {
              agentSystemPrompt = ac.system_prompt;
            }
          }
        } catch (configResolveError) {
          console.error(`  ⚠️  Erro ao buscar config do agent:`, configResolveError);
          // Fallback to org config
        }
      }

      // Override system message with agent's system_prompt if available
      if (agentSystemPrompt) {
        const interpolatedAgentPrompt = interpolateTemplate(agentSystemPrompt, context);
        // Replace the system message (first in the array)
        if (messages.length > 0 && messages[0].role === 'system') {
          messages[0].content = interpolatedAgentPrompt;
          console.log(`  📝 System prompt overridden by agent config`);
        }
      }

      console.log(`  🔧 Provider: ${agentProvider}, Model: ${agentModel}, Temp: ${agentTemperature}`);

      // Chamar Edge Function apropriada
      const edgeFunction = enableTools ? 'ai-chat-with-tools' : 'ai-chat-completion';
      console.log(`  🔌 Using Edge Function: ${edgeFunction} (tools: ${enableTools})`);

      const { data: aiResponse, error: aiError } = await supabase.functions.invoke(edgeFunction, {
        body: {
          provider: agentProvider,
          model: agentModel,
          messages: messages,
          org_id: orgId,
          max_tokens: agentMaxTokens,
          temperature: agentTemperature,
          enable_tools: enableTools,
          tool_names: toolNames,
          max_tool_iterations: config.max_tool_iterations || 5,
          execution_id: executionId,
          node_execution_id: nodeExecutionId,
          // Fase 39-02: propagar conversation_id pra tools de handoff funcionarem
          conversation_id: guardConversationId || null,
          contact_id: context.contact?.id || null,
        }
      });

      if (aiError) {
        console.error(`  ❌ Erro ao chamar IA:`, aiError);
        throw new Error(`Erro ao gerar resposta com IA: ${aiError.message}`);
      }

      const aiResponseText = aiResponse?.response || aiResponse?.content || '';
      const toolCalls = aiResponse?.tool_calls || [];

      console.log(`  ✅ Resposta da IA: "${aiResponseText.substring(0, 100)}..."`);
      if (toolCalls.length > 0) {
        console.log(`  🔧 ${toolCalls.length} tool call(s) executadas`);
      }

      // IMPORTANTE: Armazenar resposta na variável configurável (respeitar save_response_to)
      const variableName = config.save_response_to || 'ai_response';
      context.variables[variableName] = aiResponseText;

      // Armazenar tool calls em variável separada
      if (toolCalls.length > 0) {
        context.variables[`${variableName}_tool_calls`] = toolCalls;
      }

      // =====================================================
      // ADVANCED MODE (Uchat-style)
      // =====================================================
      // Se advanced_mode = true, NÃO enviar mensagem automaticamente
      // Salva apenas em variável para processamento posterior no flow

      const advancedMode = config.advanced_mode ?? false;
      const autoSendMessage = config.auto_send_message ?? true;
      let messageSent = false;

      // DEBOUNCE pré-envio (Fase 90): o check no início do nó não cobre mensagem
      // que chega DURANTE a chamada de IA (janela de 5-10s — exatamente o caso da
      // rajada real). Re-checa aqui: se chegou inbound mais novo enquanto a IA
      // gerava, descarta o envio (a execução da mensagem nova responde por tudo).
      // Tools já executadas não são desfeitas — o que se suprime é o texto duplicado.
      if (!advancedMode && autoSendMessage && debounceTriggerMsgId && guardConversationId) {
        const { data: latestInboundNow } = await supabase
          .from('messages_crmecoup')
          .select('id')
          .eq('conversation_id', guardConversationId)
          .eq('direction', 'in')
          .is('deleted_at', null)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (latestInboundNow && latestInboundNow.id !== debounceTriggerMsgId) {
          console.log(
            `  ⏭️  ai_chat envio suprimido: inbound mais novo chegou durante a geração (trigger=${debounceTriggerMsgId}, latest=${latestInboundNow.id})`
          );
          return {
            output: {
              skipped: true,
              reason: 'superseded_by_newer_inbound_presend',
              ai_response: aiResponseText,
              message_sent: false,
              conversation_id: guardConversationId,
              trigger_message_id: debounceTriggerMsgId,
              latest_message_id: latestInboundNow.id,
            },
          };
        }
      }

      if (!advancedMode && autoSendMessage) {
        // Modo Normal: Enviar mensagem automaticamente
        console.log(`  📤 Modo Normal: Enviando mensagem automaticamente...`);

        // Verificar se há contexto suficiente para enviar
        if (context.contact?.id && aiResponseText) {
          try {
            // Mensagem enviada LIMPA ao lead (sem 🤖). A identificação interna de
            // mensagens da IA é feita via metadata_json.automation_sent (gravado em
            // sendMessageToContact ao salvar), não por marcador visível no corpo.
            const messageWithBotIndicator = aiResponseText;
            
            // Configurações de quebra de mensagem
            const splitMessages = config.split_messages ?? true;
            const maxCharsPerMessage = config.max_chars_per_message ?? 200;
            const splitOptions = {
              enabled: splitMessages,
              maxChars: maxCharsPerMessage,
              delayMs: 1000, // 1 segundo de delay entre mensagens
            };
            
            console.log(`  📤 Enviando resposta da IA para contato ${context.contact.id}:`, {
              contactId: context.contact.id,
              messageLength: aiResponseText.length,
              messagePreview: aiResponseText.substring(0, 100),
              messageWithBotIndicatorStart: messageWithBotIndicator.substring(0, 5),
              botEmojiPresent: messageWithBotIndicator.startsWith('🤖 '),
              splitEnabled: splitOptions.enabled,
              maxChars: splitOptions.maxChars,
            });
            
            const result = await sendMessageToContact(
              supabase,
              context.contact.id,
              messageWithBotIndicator,
              context,
              { splitOptions }
            );
            
            messageSent = true;
            console.log(`  ✅ Mensagem da IA enviada e salva no banco para contato ${context.contact.id}`, {
              conversationId: result.conversationId,
              channelType: result.channelType,
            });
          } catch (sendError) {
            console.error(`  ❌ Erro ao enviar mensagem da IA:`, sendError);
            // Não falhar a execução por erro de envio
          }
        } else {
          console.log(`  ⚠️  Contexto insuficiente para enviar mensagem:`, {
            hasContact: !!context.contact?.id,
            contactId: context.contact?.id,
            hasAiResponse: !!aiResponseText,
            aiResponseLength: aiResponseText?.length || 0,
          });
        }
      } else {
        // Advanced Mode: NÃO enviar, apenas salvar em variável
        console.log(`  💾 Advanced Mode: Resposta salva em '${variableName}', não enviada automaticamente`);
        console.log(`     Use um nó "Send Message" posterior para enviar a variável quando necessário`);
      }

      return {
        output: {
          [variableName]: aiResponseText,
          // Fase 100-05 AI-06: reportar provider/model EFETIVOS (agentProvider já resolve
          // o provider real do agente/config selecionada; model_used vem da resposta da
          // edge function quando disponível, senão agentModel) — antes ecoava o default
          // da org, divergindo do que de fato rodou.
          provider: agentProvider,
          model: aiResponse?.model_used || agentModel,
          tool_calls: toolCalls,
          total_tokens: aiResponse?.total_tokens,
          total_cost: aiResponse?.total_cost,
          iterations: aiResponse?.iterations,
          advanced_mode: advancedMode,
          message_sent: messageSent,
        }
      };
    }

    case 'assign_user': {
      // Atribui um deal ou contact a um usuário, validando que o usuário é membro da org.
      const targetType: 'deal' | 'contact' = config.target_type === 'contact' ? 'contact' : 'deal';
      // CRMW-01 (Fase 100-03): contacts_crmecoup NÃO tem coluna assignee_id — o update
      // abaixo falharia sempre. Rejeita cedo com mensagem honesta em vez de erro de coluna.
      if (targetType === 'contact') {
        throw new Error("assign_user: alvo 'Contato' não é suportado (contacts_crmecoup não tem assignee_id). Use alvo 'Deal'. (assignee_id em contatos = fast-follow.)");
      }
      const userId =
        config.user_id ||
        (config.user_id_field
          ? getValueFromContext(config.user_id_field, context)
          : null);
      if (!userId) throw new Error('assign_user: user_id required');

      const recordId =
        targetType === 'deal'
          ? context.deal?.id || context.variables?.last_deal_id
          : context.contact?.id;
      if (!recordId) throw new Error(`assign_user: no ${targetType} in context`);

      const orgId = context.trigger_data?.org_id || context.contact?.org_id;
      if (!orgId) throw new Error('assign_user: org_id not found in context');

      // Validar que userId é membro da org
      const { data: membership } = await supabase
        .from('memberships_crmecoup')
        .select('user_id')
        .eq('user_id', userId)
        .eq('org_id', orgId)
        .maybeSingle();

      if (!membership) {
        throw new Error(`assign_user: user ${userId} is not a member of org ${orgId}`);
      }

      const tableName = targetType === 'deal' ? 'deals_crmecoup' : 'contacts_crmecoup';
      const { error: updateError } = await supabase
        .from(tableName)
        .update({ assignee_id: userId })
        .eq('id', recordId)
        .eq('org_id', orgId); // SECURITY #26: filtra escrita por org da automação

      if (updateError) {
        throw new Error(`assign_user: failed to update ${targetType}: ${updateError.message}`);
      }

      console.log(`  ✓ Action assign_user: user ${userId} → ${targetType} ${recordId}`);
      return {
        output: {
          assigned: true,
          user_id: userId,
          target_type: targetType,
          target_id: recordId,
        },
      };
    }

    case 'update_custom_field': {
      // Atualiza um campo dentro de attributes_json (sem raw SQL — fetch + merge + update).
      const targetType: 'contact' | 'deal' =
        config.target_type === 'deal' ? 'deal' : 'contact';
      const fieldName = config.field_name;
      if (!fieldName) throw new Error('update_custom_field: field_name required');

      const rawValue = config.value;
      const value =
        typeof rawValue === 'string' ? interpolateTemplate(rawValue, context) : rawValue;

      const recordId =
        targetType === 'contact'
          ? context.contact?.id
          : context.deal?.id || context.variables?.last_deal_id;
      if (!recordId) throw new Error(`update_custom_field: no ${targetType} in context`);

      const tableName = targetType === 'contact' ? 'contacts_crmecoup' : 'deals_crmecoup';
      const orgId = context.org_id; // SECURITY #26: org canônico (F2) p/ filtrar leitura+escrita

      const { data: rec, error: fetchError } = await supabase
        .from(tableName)
        .select('attributes_json')
        .eq('id', recordId)
        .eq('org_id', orgId)
        .single();

      if (fetchError) {
        throw new Error(
          `update_custom_field: failed to fetch ${targetType}: ${fetchError.message}`
        );
      }

      const newAttrs = { ...(rec?.attributes_json || {}), [fieldName]: value };

      const { error: updateError } = await supabase
        .from(tableName)
        .update({ attributes_json: newAttrs })
        .eq('id', recordId)
        .eq('org_id', orgId); // SECURITY #26: filtra escrita por org da automação

      if (updateError) {
        throw new Error(
          `update_custom_field: failed to update ${targetType}: ${updateError.message}`
        );
      }

      console.log(
        `  ✓ Action update_custom_field: ${targetType}.${fieldName} = "${String(value).substring(0, 30)}..."`
      );
      return {
        output: {
          updated: true,
          field: fieldName,
          value,
          target_type: targetType,
          target_id: recordId,
        },
      };
    }

    case 'api_request': {
      // Versão estendida do webhook_http: timeout, retry com backoff, response_mapping JSONPath.
      const url = interpolateTemplate(config.url, context);

      try {
        validateUrl(url);
      } catch (err) {
        if (err instanceof SsrfError) {
          console.error(`  SSRF blocked in api_request: ${err.message}`);
          return {
            output: {
              api_called: false,
              error: `URL blocked by SSRF protection: ${err.message}`,
            },
          };
        }
        throw err;
      }

      const method = (config.method || 'POST').toUpperCase();
      // INT-03: headers interpolam (mesmo tratamento do webhook_http).
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      for (const [k, v] of Object.entries((config.headers || {}) as Record<string, unknown>)) headers[k] = interpolateTemplate(String(v), context);
      const bodyStr =
        method === 'GET'
          ? undefined
          : config.body
            ? interpolateTemplate(config.body, context)
            : '{}';

      const timeoutMs = Number(config.timeout_ms) || 10000;
      const maxRetries = Math.max(0, Number(config.retry_count) || 0);

      let response: Response | null = null;
      let lastError: string | null = null;

      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
          response = await fetch(url, {
            method,
            headers,
            body: bodyStr,
            signal: AbortSignal.timeout(timeoutMs),
            // SSRF: não seguir redirects (poderiam apontar p/ IP interno; validateUrl só
            // valida a URL inicial). 'manual' devolve opaqueredirect sem seguir.
            redirect: 'manual',
          });
          // Redirect NÃO seguido (redirect:'manual'). Deno devolve o 3xx real; ambientes
          // spec-browser devolvem opaqueredirect. Bloqueado → não adianta retry.
          if (
            (response.status >= 300 && response.status < 400) ||
            response.type === 'opaqueredirect' ||
            response.status === 0
          ) {
            lastError = 'redirect blocked by SSRF protection';
            break;
          }
          if (response.ok) break;
          lastError = `HTTP ${response.status}`;
          if (attempt < maxRetries) {
            const backoffMs = 1000 * Math.pow(2, attempt);
            console.log(
              `  🔁 api_request: attempt ${attempt + 1} failed (${lastError}), retrying in ${backoffMs}ms`
            );
            await new Promise((r) => setTimeout(r, backoffMs));
          }
        } catch (err: any) {
          lastError = err?.message || String(err);
          if (attempt < maxRetries) {
            const backoffMs = 1000 * Math.pow(2, attempt);
            console.log(
              `  🔁 api_request: attempt ${attempt + 1} threw (${lastError}), retrying in ${backoffMs}ms`
            );
            await new Promise((r) => setTimeout(r, backoffMs));
          }
        }
      }

      if (!response || !response.ok) {
        console.log(`  ❌ api_request: final failure (${lastError})`);
        return {
          output: {
            api_called: false,
            error: lastError,
            attempts: maxRetries + 1,
            url,
            method,
          },
        };
      }

      let responseData: any = null;
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        responseData = await response.json().catch(() => null);
      } else {
        responseData = await response.text().catch(() => null);
      }

      // Response mapping: extrai campos da resposta para context.variables via jsonPath
      const mapping: Record<string, string> = config.response_mapping || {};
      const extracted: Record<string, any> = {};
      for (const [varName, path] of Object.entries(mapping)) {
        const value = jsonPathGet(responseData, String(path));
        context.variables[varName] = value;
        extracted[varName] = value;
      }

      console.log(
        `  ✓ Action api_request: ${method} ${url} → ${response.status} (${Object.keys(extracted).length} mapped)`
      );
      return {
        output: {
          api_called: true,
          status: response.status,
          response: responseData,
          extracted,
          attempts: maxRetries + 1,
        },
      };
    }

    case 'set_deal_outcome': {
      const orgId = context.org_id || context.trigger_data?.org_id;
      const dealId = resolveDealId(config, context);
      if (!orgId) throw new Error('set_deal_outcome: org_id ausente no contexto');
      if (!dealId) throw new Error('set_deal_outcome: no deal_id resolved (provide deal_id_field, context.deal or run create_deal first)');
      if (!['won', 'lost', 'open'].includes(config.outcome)) {
        throw new Error(`set_deal_outcome: outcome inválido "${config.outcome}"`);
      }

      // loss_reason só entra em jogo pra 'lost'; won/open passam null (resolveOutcomeUpdates limpa
      // loss_reason_id automaticamente). NUNCA cria motivo de perda — só faz lookup por nome.
      let d: { ok: boolean; loss_reason_id: string | null; error?: string } | undefined;
      if (config.outcome === 'lost') {
        const lossName = config.loss_reason ? interpolateTemplate(String(config.loss_reason), context).trim() : '';
        const { data: reasons, error: reasonsErr } = await supabase
          .from('loss_reasons_crmecoup')
          .select('id, name, is_required')
          .eq('org_id', orgId);
        if (reasonsErr) throw reasonsErr;
        const anyRequired = (reasons || []).some((r: any) => r.is_required);
        const found = lossName ? (reasons || []).find((r: any) => String(r.name).toLowerCase() === lossName.toLowerCase()) : null;
        d = decideLossReason(lossName, found?.id ?? null, anyRequired);
        if (!d.ok) throw new Error('set_deal_outcome: ' + d.error);
      }

      const updates = resolveOutcomeUpdates(config.outcome, d?.loss_reason_id ?? null, new Date().toISOString());

      const { data: updated, error } = await supabase
        .from('deals_crmecoup')
        .update(updates)
        .eq('id', dealId)
        .eq('org_id', orgId) // SECURITY #26: service-role bypassa RLS; filtra por org da automação
        .select('id');
      if (error) throw error;
      if (!updated?.length) {
        console.warn(`  ⚠️  set_deal_outcome: 0 linhas (deal_not_found) deal=${dealId}`);
        return { output: { outcome_set: false, deal_id: dealId, reason: 'deal_not_found' } };
      }
      console.log(`  ✓ Action set_deal_outcome: ${dealId} → ${config.outcome}`);
      return { output: { outcome_set: true, deal_id: dealId, outcome: config.outcome, loss_reason_id: d?.loss_reason_id ?? null } };
    }

    case 'add_deal_product': {
      const orgId = context.org_id || context.trigger_data?.org_id;
      const dealId = resolveDealId(config, context);
      if (!orgId) throw new Error('add_deal_product: org_id ausente no contexto');
      if (!dealId) throw new Error('add_deal_product: no deal_id resolved (provide deal_id_field, context.deal or run create_deal first)');

      const name = interpolateTemplate(String(config.product_name || ''), context).trim();
      const sku = interpolateTemplate(String(config.product_sku || ''), context).trim();
      if (!name && !sku) throw new Error('add_deal_product requer product_name ou product_sku');

      let q = supabase.from('products_crmecoup').select('id, name, sku, price').eq('org_id', orgId);
      q = sku ? q.eq('sku', sku) : q.ilike('name', name);
      const { data: prods, error: prodErr } = await q.limit(1);
      if (prodErr) throw prodErr;
      let product = prods?.[0];

      // Preço/quantidade resolvidos ANTES do fallback de criação (produto novo herda o unit_price
      // interpolado, senão cai no price do catálogo).
      const qtyP = parseInterpolatedNumber(interpolateTemplate(String(config.quantity ?? ''), context));
      let qty = 1;
      if (qtyP.kind === 'invalid' || (qtyP.kind === 'number' && qtyP.value <= 0)) {
        throw new Error(`add_deal_product: quantity "${config.quantity}" inválida`);
      }
      if (qtyP.kind === 'number') qty = qtyP.value;
      const priceP = parseInterpolatedNumber(interpolateTemplate(String(config.unit_price ?? ''), context));
      if (priceP.kind === 'invalid') throw new Error(`add_deal_product: unit_price "${config.unit_price}" inválido`);

      if (!product) {
        // create_if_missing é opt-in explícito (=== true) — sem ele, produto ausente é erro
        // honesto, nunca criação às cegas no catálogo.
        if (config.create_if_missing === true) {
          const { data: created, error: createErr } = await supabase
            .from('products_crmecoup')
            .insert({ org_id: orgId, name: name || sku, sku: sku || null, price: priceP.kind === 'number' ? priceP.value : 0 })
            .select()
            .single();
          if (createErr) throw createErr;
          product = created;
        } else {
          throw new Error(`add_deal_product: produto "${sku || name}" não encontrado no catálogo (create_if_missing=false)`);
        }
      }

      const unitPrice = priceP.kind === 'number' ? priceP.value : (Number(product.price) || 0);
      const { error: itemErr } = await supabase
        .from('deal_products_crmecoup')
        .insert({ org_id: orgId, deal_id: dealId, product_id: product.id, name: product.name, quantity: qty, unit_price: unitPrice });
      if (itemErr) throw itemErr;

      const dealValue = await recalcDealValue(supabase, orgId, dealId);
      console.log(`  ✓ Action add_deal_product: ${product.name} x${qty} → deal ${dealId} (value=${dealValue})`);
      return { output: { product_added: true, deal_id: dealId, product_id: product.id, quantity: qty, unit_price: unitPrice, deal_value: dealValue } };
    }

    case 'remove_deal_product': {
      const orgId = context.org_id || context.trigger_data?.org_id;
      const dealId = resolveDealId(config, context);
      if (!orgId) throw new Error('remove_deal_product: org_id ausente no contexto');
      if (!dealId) throw new Error('remove_deal_product: no deal_id resolved (provide deal_id_field, context.deal or run create_deal first)');

      const name = interpolateTemplate(String(config.product_name || ''), context).trim();
      const sku = interpolateTemplate(String(config.product_sku || ''), context).trim();
      if (!name && !sku) throw new Error('remove_deal_product requer product_name ou product_sku');

      let q = supabase.from('products_crmecoup').select('id, name, sku, price').eq('org_id', orgId);
      q = sku ? q.eq('sku', sku) : q.ilike('name', name);
      const { data: prods, error: prodErr } = await q.limit(1);
      if (prodErr) throw prodErr;
      const product = prods?.[0];

      let removedRows: any[] | null = null;
      let delErr: any = null;
      if (product) {
        const res = await supabase
          .from('deal_products_crmecoup')
          .delete()
          .eq('org_id', orgId)
          .eq('deal_id', dealId)
          .eq('product_id', product.id)
          .select('id');
        removedRows = res.data;
        delErr = res.error;
      } else if (name) {
        // Fallback por snapshot de nome: cobre itens cujo product_id virou NULL (produto
        // excluído do catálogo depois de adicionado ao deal — FK ON DELETE SET NULL).
        const res = await supabase
          .from('deal_products_crmecoup')
          .delete()
          .eq('org_id', orgId)
          .eq('deal_id', dealId)
          .ilike('name', name)
          .select('id');
        removedRows = res.data;
        delErr = res.error;
      }
      if (delErr) throw delErr;

      const removed = removedRows?.length ?? 0;
      if (removed > 0) {
        const dealValue = await recalcDealValue(supabase, orgId, dealId);
        console.log(`  ✓ Action remove_deal_product: ${removed} item(ns) removido(s) → deal ${dealId} (value=${dealValue})`);
        return { output: { products_removed: removed, deal_id: dealId, deal_value: dealValue } };
      }
      console.warn(`  ⚠️  remove_deal_product: nenhum item encontrado (produto "${sku || name}") deal=${dealId}`);
      return { output: { products_removed: 0, deal_id: dealId, reason: 'no_matching_item' } };
    }

    case 'set_deal_adjustments': {
      const orgId = context.org_id || context.trigger_data?.org_id;
      const dealId = resolveDealId(config, context);
      if (!orgId) throw new Error('set_deal_adjustments: org_id ausente no contexto');
      if (!dealId) throw new Error('set_deal_adjustments: no deal_id resolved (provide deal_id_field, context.deal or run create_deal first)');

      const updates: Record<string, number> = {};
      for (const field of ['discount', 'addition', 'freight'] as const) {
        const raw = config[field];
        if (raw === undefined || raw === null || raw === '') continue;
        const interpolated = typeof raw === 'string' ? interpolateTemplate(raw, context) : raw;
        const parsed = parseInterpolatedNumber(interpolated);
        if (parsed.kind !== 'number') {
          throw new Error(`set_deal_adjustments: ${field} "${interpolated}" não é um número válido`);
        }
        updates[field] = parsed.value;
      }
      if (Object.keys(updates).length === 0) {
        throw new Error('set_deal_adjustments requer discount, addition ou freight');
      }

      // recalcDealValue grava os ajustes + value recalculado no MESMO update.
      const dealValue = await recalcDealValue(supabase, orgId, dealId, updates);
      console.log(`  ✓ Action set_deal_adjustments: ${Object.keys(updates).join(',')} → deal ${dealId} (value=${dealValue})`);
      return { output: { adjustments_set: Object.keys(updates), deal_id: dealId, deal_value: dealValue } };
    }

    case 'field_operations': {
      // DSL de manipulação de variáveis/campos no contexto da execução.
      // Tipos: set, increment, append, concat, delete (puras, applyPureFieldOp), phone_parse,
      // date_format (impuras, 104-05c, seguem inline). Roots permitidos: variables, contact, deal.
      // Fase 104-06: contact/deal agora PERSISTEM no banco (fecha field-ops-frageis.md — antes
      // a mutação ficava só em memória e se perdia no fim da execução).
      const ops: Array<{ type: string; target: string; value?: any; format?: string; timezone?: string }> = Array.isArray(
        config.operations
      )
        ? config.operations
        : [];

      const applied: any[] = [];
      // Fase 104-06: campos tocados em contact/deal por QUALQUER op (pura ou impura) com
      // applied:true — fonte única pra persistência após o loop. variables nunca entra aqui
      // (é efêmero por design, vive só na execução).
      const touched: { contact: Set<string>; deal: Set<string> } = { contact: new Set(), deal: new Set() };

      // Fase 104-05c: resolveOrgTimezone é async — hoisted 1x fora do loop (mesma semântica de
      // timezone do business_hours: config do op > timezone da org > America/Sao_Paulo).
      const needsOrgTz = ops.some((o) => o.type === 'date_format' && !o.timezone);
      const orgTz = needsOrgTz
        ? await resolveOrgTimezone(supabase, context.org_id || context.trigger_data?.org_id, {})
        : null;

      for (const op of ops) {
        const target = String(op.target || '');
        const path = target.split('.').filter((s) => s.length > 0);
        if (path.length === 0) {
          applied.push({ ...op, applied: false, reason: 'invalid_target' });
          continue;
        }
        const root = path[0];
        let host: any;
        if (root === 'variables') host = (context.variables ||= {});
        else if (root === 'contact') host = context.contact;
        else if (root === 'deal') host = context.deal;
        else {
          applied.push({ ...op, applied: false, reason: 'unsupported_root' });
          continue;
        }

        if (!host) {
          applied.push({ ...op, applied: false, reason: 'host_unavailable' });
          continue;
        }

        const subPath = path.slice(1);
        const value =
          op.value !== undefined && typeof op.value === 'string'
            ? interpolateTemplate(op.value, context)
            : op.value;

        const get = (): any => subPath.reduce((acc: any, k: string) => acc?.[k], host);
        const setValue = (v: any) => {
          if (subPath.length === 0) return; // sem subpath, não dá pra setar diretamente o root
          let cur: any = host;
          for (let i = 0; i < subPath.length - 1; i++) {
            cur[subPath[i]] = cur[subPath[i]] ?? {};
            cur = cur[subPath[i]];
          }
          cur[subPath[subPath.length - 1]] = v;
        };

        let result: { applied: boolean; reason?: string };
        try {
          if ((PURE_FIELD_OP_TYPES as readonly string[]).includes(op.type)) {
            // Fase 104-06: as 5 ops puras delegam pra _logic.ts (applyPureFieldOp, testada em
            // fieldOps.logic.test.ts — inclui o fix do no-op com applied:true falso).
            result = applyPureFieldOp(op.type, host, subPath, value);
          } else if (op.type === 'phone_parse') {
            // Fonte única de telefone BR (_shared/phone.ts, PR #343) — nunca adiciona 9º
            // dígito a número legado. Grava o objeto parseado inteiro no target. NAO tocar
            // (Onda 6, BLOCKER-1): permanece inline, não migra pra applyPureFieldOp.
            const raw = String(value ?? get() ?? '').trim();
            const parsed = parsePhone(raw);
            if (!parsed.e164) {
              result = { applied: false, reason: 'invalid_phone' };
            } else {
              setValue(parsed);
              result = { applied: true };
            }
          } else if (op.type === 'date_format') {
            // Intl puro (padrão do executor, SEM date-fns). Timezone: op > org > fallback. NAO
            // tocar (Onda 6, BLOCKER-1): permanece inline, não migra pra applyPureFieldOp.
            const ms = parseDateInput(value ?? get());
            if (ms === null) {
              result = { applied: false, reason: 'invalid_date' };
            } else {
              setValue(formatDateInTimezone(ms, op.format || 'DD/MM/YYYY HH:mm', op.timezone || orgTz || 'America/Sao_Paulo'));
              result = { applied: true };
            }
          } else {
            result = { applied: false, reason: 'unknown_op' };
          }
        } catch (err: any) {
          result = { applied: false, reason: err?.message || String(err) };
        }

        applied.push({ ...op, ...result });

        // Fase 104-06: tracker uniforme (cobre ops puras E impuras). path[1] é o campo
        // imediato tocado (ex: contact.attributes_json.origem → 'attributes_json').
        if (result.applied && (root === 'contact' || root === 'deal') && path[1]) {
          touched[root].add(path[1]);
        }
      }

      console.log(
        `  ✓ Action field_operations: ${applied.filter((a) => a.applied).length}/${ops.length} ops applied`
      );

      // Fase 104-06: persistência única, após o loop. O guard `!context.simulate` aqui é
      // DEFENSIVO — field_operations já está em SIDE_EFFECT_SUBTYPES e o guard de dry-run no
      // topo de executeAction curto-circuita o case inteiro em context.simulate; nada abaixo
      // roda de verdade em dry-run, mas mantemos o guard explícito por clareza/segurança.
      const persisted = { contact: false, deal: false };
      const persistSkipped: Record<string, string> = {};

      if (!context.simulate) {
        const orgId = context.org_id;

        if (touched.contact.size > 0) {
          // Espelho EXATO da whitelist do update_contact (~2842): name/email/phone/avatar_url
          // vão direto pra coluna; o resto entra em attributes_json via merge.
          const ALLOWED_CONTACT = ['name', 'email', 'phone', 'avatar_url'] as const;
          const contactId = context.contact?.id;
          if (contactId && orgId) {
            const plan = planFieldOpsPersist(context.contact, [...touched.contact], ALLOWED_CONTACT);
            if (Object.keys(plan.attrs).length > 0) {
              const { data: cur } = await supabase
                .from('contacts_crmecoup')
                .select('attributes_json')
                .eq('id', contactId)
                .eq('org_id', orgId)
                .single();
              plan.direct.attributes_json = mergeAttrsPatch(cur?.attributes_json || {}, plan.attrs);
            }
            if (plan.hasChanges) {
              const { error } = await supabase
                .from('contacts_crmecoup')
                .update(plan.direct)
                .eq('id', contactId)
                .eq('org_id', orgId); // SECURITY #26: service-role bypassa RLS
              if (error) throw error; // padrão update_contact ~2873: erro honesto, não silencioso
              persisted.contact = true;
            }
          } else {
            persistSkipped.contact = 'no_contact_id';
          }
        }

        if (touched.deal.size > 0) {
          // stage_id/pipeline_id/outcome FICAM FORA de propósito: mover/ganhar deal é papel de
          // move_deal/set_deal_outcome, não do DSL genérico de field_operations.
          const ALLOWED_DEAL = ['title', 'value'] as const;
          const dealId = context.deal?.id;
          if (dealId && orgId) {
            const plan = planFieldOpsPersist(context.deal, [...touched.deal], ALLOWED_DEAL);
            if (Object.keys(plan.attrs).length > 0) {
              const { data: cur } = await supabase
                .from('deals_crmecoup')
                .select('attributes_json')
                .eq('id', dealId)
                .eq('org_id', orgId)
                .single();
              plan.direct.attributes_json = mergeAttrsPatch(cur?.attributes_json || {}, plan.attrs);
            }
            if (plan.hasChanges) {
              const { error } = await supabase
                .from('deals_crmecoup')
                .update(plan.direct)
                .eq('id', dealId)
                .eq('org_id', orgId); // SECURITY #26: service-role bypassa RLS
              if (error) throw error;
              persisted.deal = true;
            }
          } else {
            persistSkipped.deal = 'no_deal_id';
          }
        }
      }

      return {
        output: {
          ops_applied: applied.filter((a) => a.applied).length,
          details: applied,
          persisted,
          ...(Object.keys(persistSkipped).length > 0 ? { persist_skipped: persistSkipped } : {}),
        },
      };
    }

    case 'create_activity': {
      // Insere registro em crm_activities_crmecoup com interpolação de templates.
      const orgId = context.trigger_data?.org_id || context.contact?.org_id;
      if (!orgId) throw new Error('create_activity: org_id not found in context');

      const dueAtStr = config.due_at_template
        ? interpolateTemplate(config.due_at_template, context)
        : null;
      let dueAt: string | null = null;
      if (dueAtStr) {
        // Suporta delta relativo "+2 hours" ou ISO absoluto
        // Fase 74-06: HH:MM local usa o timezone da org (não mais UTC fixo).
        const tz = await resolveOrgTimezone(supabase, orgId, config);
        const parsed = parseTargetTime(dueAtStr, tz, context);
        if (!isNaN(parsed.getTime())) {
          dueAt = parsed.toISOString();
        }
      }

      const payload = {
        org_id: orgId,
        type: config.activity_type || 'task',
        title: interpolateTemplate(config.title || '', context) || 'Atividade',
        description: config.description
          ? interpolateTemplate(config.description, context)
          : null,
        due_at: dueAt,
        status: 'pending' as const,
        assignee_id: config.assignee_id || context.deal?.assignee_id || null,
        contact_id: context.contact?.id || null,
        deal_id: context.deal?.id || context.variables?.last_deal_id || null,
        created_by: context.trigger_data?.user_id || null,
      };

      const { data, error } = await supabase
        .from('crm_activities_crmecoup')
        .insert(payload)
        .select()
        .single();

      if (error) {
        throw new Error(`create_activity: ${error.message}`);
      }

      console.log(
        `  ✓ Action create_activity: type=${payload.type} title="${payload.title}" id=${data.id}`
      );
      return {
        output: {
          activity_created: true,
          activity_id: data.id,
          type: payload.type,
          due_at: dueAt,
        },
      };
    }

    case 'start_campaign': {
      // Clona uma campaign template e dispara campaigns-process.
      if (!config.campaign_id) throw new Error('start_campaign: campaign_id required');
      const orgId = context.trigger_data?.org_id || context.contact?.org_id;
      if (!orgId) throw new Error('start_campaign: org_id not found in context');

      // Buscar template + filters
      const { data: template, error: tErr } = await supabase
        .from('campaigns_crmecoup')
        .select('*, campaign_filters_crmecoup(*)')
        .eq('id', config.campaign_id)
        .eq('org_id', orgId)
        .single();

      if (tErr || !template) {
        throw new Error(
          `start_campaign: template ${config.campaign_id} not found: ${tErr?.message || 'not_found'}`
        );
      }

      // Clonar campos relevantes (excluindo id/timestamps/relacionamentos aninhados)
      const {
        campaign_filters_crmecoup: filters,
        id: _id,
        created_at: _ca,
        updated_at: _ua,
        ...cloneData
      } = template;

      const newName = `${template.name} [auto ${new Date().toISOString().slice(0, 16)}]`;
      const insertPayload = {
        ...cloneData,
        name: newName,
        // IMPORTANTE: campaigns-process.startCampaign aceita só ['draft','scheduled'].
        // Criamos como draft e o invoke abaixo dispara a transição pra running.
        status: 'draft',
        is_template: false,
        started_by_automation_id: context.trigger_data?.automation_id || null,
      };

      const { data: newCamp, error: cErr } = await supabase
        .from('campaigns_crmecoup')
        .insert(insertPayload)
        .select()
        .single();

      if (cErr) throw new Error(`start_campaign: failed to clone: ${cErr.message}`);

      // Clonar filtros (se houver)
      if (Array.isArray(filters) && filters.length > 0) {
        const filtersPayload = filters.map(
          (f: any) => {
            const { id: _fid, campaign_id: _cid, created_at: _cf, ...rest } = f;
            return { ...rest, campaign_id: newCamp.id };
          }
        );
        const { error: filtErr } = await supabase
          .from('campaign_filters_crmecoup')
          .insert(filtersPayload);
        if (filtErr) {
          console.error(`  ⚠️  start_campaign: failed to clone filters: ${filtErr.message}`);
          // Não falhar — campaign já foi criada
        }
      }

      // Disparar campaigns-process com action explícita (dispatcher exige action='start_campaign')
      // MSG-01 (Fase 100-03): antes só logava invokeErr e seguia reportando campaign_started:true
      // — a automação "tocava sucesso" com uma campanha órfã (draft, nunca processada) no banco.
      // Agora falha honesto E apaga a campanha órfã, checando invokeErr E data.error (o
      // dispatcher pode responder 200 com { error } em vez de status HTTP de erro).
      const { data: cp, error: invokeErr } = await supabase.functions.invoke('campaigns-process', {
        body: { action: 'start_campaign', campaign_id: newCamp.id },
      });
      const dispatch = interpretCampaignDispatch(invokeErr?.message ?? null, (cp as { error?: string } | null)?.error ?? null);
      if (!dispatch.ok) {
        await supabase.from('campaigns_crmecoup').delete().eq('id', newCamp.id).eq('org_id', orgId); // remove órfã
        throw new Error(`start_campaign: campaigns-process falhou: ${dispatch.error}`);
      }

      console.log(
        `  ✓ Action start_campaign: template=${template.id} → new=${newCamp.id} (${newName})`
      );
      return {
        output: {
          campaign_started: true,
          campaign_id: newCamp.id,
          template_id: template.id,
          campaign_name: newName,
        },
      };
    }

    case 'javascript': {
      // ────────────────────────────────────────────────────────────────────────
      // SEGURANÇA — JavaScript node (defesa em profundidade, não é sandbox real)
      // ────────────────────────────────────────────────────────────────────────
      // O modelo de segurança é em CAMADAS porque `new Function()` em isolate
      // compartilhado NÃO é um sandbox forte. As mitigações:
      //   1. Feature flag por org (`organizations.javascript_node_enabled`).
      //      Default: false. Liberação manual via super-admin com aceite de risco.
      //   2. Bloqueio de patterns perigosos no source antes de criar a Function.
      //      Pega tentativas óbvias de escape (constructor.constructor, __proto__,
      //      globalThis, import(), require(), process, Deno, this, Reflect, Proxy).
      //   3. Sombreamento de globais: `var fetch = undefined, ...` no wrapper.
      //   4. Limite de tamanho do código (10KB).
      //   5. Timeout absoluto via Promise.race (10s).
      //   6. Limite de tamanho do output serializado (100KB).
      //   7. "use strict" na DIRECTIVE PROLOGUE (primeira instrução do wrapper) —
      //      Fase 100-04 INT-01: antes vinha depois do `var <shadow>...`, deixando de ser
      //      diretiva (era só uma string no-op) → chamada sem receiver deixava `this ===
      //      globalThis` dentro da function, e `this.fetch`/`this.Deno` bypassavam o
      //      shadowing (que só cobre o escopo local, não o `this`). Com "use strict"
      //      primeiro, `this === undefined` numa chamada sem receiver.
      //
      // LIMITAÇÕES CONHECIDAS (documentadas, não corrigidas nesta fase):
      //   - new Function() ainda compartilha o realm do Edge Function. Um atacante
      //     suficientemente determinado pode achar caminhos de escape (ex: via
      //     prototype chain de objetos passados como input).
      //   - O timeout não é interruptivo: código síncrono em loop infinito vai
      //     bloquear o event loop até o setTimeout disparar (que só roda depois
      //     que o sync termina). Isso é uma limitação fundamental de JS sync.
      //     Mitigação: a Edge Function tem timeout próprio do Supabase.
      //   - Migração futura pra Deno Worker isolado real está planejada (Fase 30+).
      // ────────────────────────────────────────────────────────────────────────
      // GATED: requer organizations.javascript_node_enabled = true.
      const orgId = context.trigger_data?.org_id || context.contact?.org_id;
      if (!orgId) throw new Error('javascript: org_id not found in context');

      const { data: org, error: orgErr } = await supabase
        .from('organizations_crmecoup')
        .select('javascript_node_enabled')
        .eq('id', orgId)
        .single();

      if (orgErr) {
        throw new Error(`javascript: failed to fetch org flag: ${orgErr.message}`);
      }
      if (!org?.javascript_node_enabled) {
        throw new Error(
          'javascript node disabled for this org. Contact super-admin to enable.'
        );
      }

      const code = String(config.code || '').trim();
      if (!code) throw new Error('javascript: code required');
      if (code.length > 10000) {
        throw new Error('javascript: code too large (max 10KB)');
      }

      // Validação de patterns perigosos (defesa em profundidade) — ANTES de criar a Function.
      // Bloqueia tentativas comuns de escape do "sandbox". Fase 100-04 INT-01: helper puro
      // compartilhado com o vitest (src/lib/automation/executor-safety.ts via espelho Deno) —
      // inclui this/Reflect/Proxy além dos 10 patterns originais.
      const dangerous = matchDangerousPattern(code);
      if (dangerous) {
        throw new Error(`javascript: forbidden pattern detected: ${dangerous}`);
      }

      const timeoutMs = Math.min(Math.max(Number(config.timeout_ms) || 5000, 100), 10000);

      // Sandbox input (deep copy raso pra evitar mutação direta do contexto)
      const sandboxInput = {
        variables: { ...(context.variables || {}) },
        contact: context.contact ? { ...context.contact } : null,
        deal: context.deal ? { ...context.deal } : null,
        message: context.message ? { ...context.message } : null,
      };

      // Bloquear globais perigosos: declara como undefined dentro do escopo da Function
      const denied = [
        'fetch',
        'XMLHttpRequest',
        'WebSocket',
        'Deno',
        'process',
        'require',
        'eval',
        'globalThis',
        'window',
        'self',
        'crypto',
        'localStorage',
        'sessionStorage',
        'navigator',
        'document',
      ];
      // ATENÇÃO: 'Function' e 'import' não podem ser declarados como var (import é palavra reservada,
      // Function é construtor que tentamos sombrear — Function constructor usa o Function global do
      // próprio runtime ao criar a função; sombreamos só para o código user-supplied).
      // Fase 100-04 INT-01: wrapper agora vem do helper puro (fonte única com o vitest);
      // "use strict" é a PRIMEIRA instrução (directive prologue) → this === undefined.
      const wrapped = buildJsSandboxWrapper(code, denied);

      let result: any = undefined;
      const startedAt = Date.now();
      try {
        result = await Promise.race([
          new Promise<any>((resolve, reject) => {
            try {
              const fn = new Function('input', wrapped);
              const out = fn(sandboxInput);
              resolve(out);
            } catch (e: any) {
              reject(e);
            }
          }),
          new Promise<any>((_, reject) =>
            setTimeout(() => {
              console.error(
                `  ✗ Action javascript: TIMEOUT after ${timeoutMs}ms (org=${orgId}, code_len=${code.length})`
              );
              reject(new Error(`javascript: timeout after ${timeoutMs}ms`));
            }, timeoutMs)
          ),
        ]);
      } catch (err: any) {
        throw new Error(`javascript: ${err?.message || String(err)}`);
      }

      // Limite de tamanho do output (defesa contra exfiltração de dados massiva
      // ou estouro de memória ao salvar em context.variables).
      let serializedSize = 0;
      try {
        serializedSize = JSON.stringify(result ?? null).length;
      } catch {
        // Resultado não serializável (ex: BigInt, função, ciclo) — substituir por string segura.
        result = '[unserializable result]';
        serializedSize = (result as string).length;
      }
      if (serializedSize > 100_000) {
        console.warn(
          `  ⚠️  Action javascript: output truncated (size=${serializedSize}B > 100KB limit, org=${orgId})`
        );
        result = { js_result: '[truncated: result too large]', truncated: true, original_size: serializedSize };
      }

      // Salvar resultado em variável de contexto (se configurado)
      if (config.save_result_to) {
        context.variables[String(config.save_result_to)] = result;
      }

      const elapsedMs = Date.now() - startedAt;
      console.log(
        `  ✓ Action javascript: result type=${typeof result} size=${serializedSize}B elapsed=${elapsedMs}ms${
          config.save_result_to ? ` saved to '${config.save_result_to}'` : ''
        }`
      );
      return { output: { js_result: result } };
    }

    case 'ai_question': {
      // Pausa execução aguardando resposta do contato (via webhook futuro).
      // Mecanismo de pause similar a wait_until_time, com awaiting_answer_node_id/awaiting_contact_id.
      const orgId = context.trigger_data?.org_id || context.contact?.org_id;
      if (!orgId) throw new Error('ai_question: org_id not found in context');

      const contactId = context.contact?.id;
      if (!contactId) throw new Error('ai_question: contact required in context');

      const questionTemplate = config.question_text || 'Tenho uma pergunta:';
      const question = interpolateTemplate(questionTemplate, context);

      // timeout: aceita config.timeout_hours (1..168h) — converte de minutos se vier do form (timeout_minutes)
      let timeoutHours: number;
      if (config.timeout_hours !== undefined) {
        timeoutHours = Math.max(1, Math.min(Number(config.timeout_hours) || 24, 168));
      } else if (config.timeout_minutes !== undefined) {
        const minutes = Number(config.timeout_minutes) || 60;
        timeoutHours = Math.max(1, Math.min(minutes / 60, 168));
      } else {
        timeoutHours = 24;
      }

      // Enviar pergunta via canal apropriado
      try {
        await sendMessageToContact(supabase, contactId, question, context, {});
      } catch (err: any) {
        console.error(`  ⚠️  ai_question: failed to send question: ${err?.message}`);
        throw new Error(`ai_question: failed to send question: ${err?.message || err}`);
      }

      // Pausar execução (snapshot completo + flags awaiting)
      const now = new Date();
      const resumeAt = new Date(now.getTime() + timeoutHours * 60 * 60 * 1000);

      const snapshot = {
        variables: context.variables || {},
        contact: context.contact || null,
        deal: context.deal || null,
        message: context.message || null,
        user: context.user || null,
        channel_id: context.channel_id || null,
        channel_type: context.channel_type || null,
        trigger_data: context.trigger_data || null,
      };

      const { error: pauseError } = await supabase
        .from('automation_executions_crmecoup')
        .update({
          status: 'paused',
          paused_at: now.toISOString(),
          resume_at: resumeAt.toISOString(),
          current_node_id: node.id,
          awaiting_answer_node_id: node.id,
          awaiting_contact_id: contactId,
          context_snapshot: snapshot,
        })
        .eq('id', executionId);

      if (pauseError) {
        throw new Error(`ai_question: failed to pause execution: ${pauseError.message}`);
      }

      console.log(
        `  ⏸️  Action ai_question: execution ${executionId} paused, awaiting answer from contact ${contactId} (timeout: ${resumeAt.toISOString()})`
      );

      return {
        output: {
          paused: true,
          awaiting_answer: true,
          contact_id: contactId,
          timeout_at: resumeAt.toISOString(),
          question: question.substring(0, 100),
        },
        pause_propagation: true,
      };
    }

    case 'conversation': {
      // Fase 104-01c: bloco composto — steps sequenciais reusando sendMessageToContact
      // (zero duplicação de dispatch por canal). Flag imposta aqui (não só na UI/validator).
      const orgId = context.org_id || context.trigger_data?.org_id || context.contact?.org_id;
      if (!orgId) throw new Error('conversation: org_id não encontrado no contexto');

      const { data: orgRow } = await supabase
        .from('organizations_crmecoup')
        .select('feature_flags')
        .eq('id', orgId)
        .single();
      if (orgRow?.feature_flags?.conversation_node !== true) {
        throw new Error('conversation node desabilitado para esta org (flag conversation_node OFF)');
      }

      const contactId = context.contact?.id;
      if (!contactId) throw new Error('conversation: contact obrigatório no contexto');

      const steps = Array.isArray(config.steps) ? config.steps.slice(0, 30) : [];
      let startIndex = 0;

      // Resume: o próprio nó decide (via decideConversationResume) se avança de step,
      // re-pergunta ou sai por um branch (botão clicado/timeout) — ver 104-01 (re-entrada
      // em index.ts:executeAutomation) + CONTEXT.md §5.1.
      const st = context.conversation_state;
      if (st && st.node_id === node.id) {
        delete context.conversation_state; // nunca vazar pra outro nó conversation a jusante
        const decision = decideConversationResume(st, context.resume_signal || {});

        if (decision.kind === 'branch') {
          if (decision.clicked) {
            context.variables.conversation_clicked_button = decision.clicked.title;
            context.variables.conversation_clicked_button_id = decision.clicked.id;
          }
          return {
            branch: decision.handle,
            output: { resumed: true, handle: decision.handle, clicked: decision.clicked ?? null },
          };
        }

        if (decision.kind === 'reask') {
          if (decision.message) {
            await sendMessageToContact(
              supabase,
              contactId,
              interpolateTemplate(decision.message, context, { blankUnresolved: true }),
              context,
              {}
            );
          }
          const reaskStep = steps[decision.step_index];
          const resumeAt = new Date(Date.now() + conversationTimeoutMs(reaskStep?.timeout_value, reaskStep?.timeout_unit));
          return await pauseConversationExecution(supabase, executionId, node.id, contactId, resumeAt, context, {
            ...st,
            node_id: node.id,
            step_index: decision.step_index,
          });
        }

        // decision.kind === 'continue'
        if (decision.save) {
          context.variables[decision.save.name] = decision.save.value;
        }
        startIndex = decision.step_index;
      }

      let executed = 0;
      for (let i = startIndex; i < steps.length; i++) {
        const step = steps[i];
        switch (step?.kind) {
          case 'send_text': {
            const texto = interpolateTemplate(step.text || '', context, { blankUnresolved: true });
            const btns: ConversationButton[] = (Array.isArray(step.buttons) ? step.buttons : [])
              .filter((b: any) => b?.id && b?.title)
              .slice(0, 3);

            if (btns.length === 0) {
              await sendMessageToContact(supabase, contactId, texto, context, {});
              executed++;
              break;
            }

            // Espiar o canal atual do contato pra saber se degrada pra lista numerada
            // (ig/desconhecido) ou envia interactive nativo (uazapi/cloud/gupshup).
            const { data: conv } = await supabase
              .from('conversations_crmecoup')
              .select('channels_crmecoup(type)')
              .eq('contact_id', contactId)
              .eq('org_id', orgId)
              .order('last_message_at', { ascending: false })
              .limit(1)
              .maybeSingle();
            const mode = conversationButtonDeliveryMode(conv?.channels_crmecoup?.type ?? null);
            const degraded = mode === 'numbered';

            await sendMessageToContact(
              supabase,
              contactId,
              degraded ? renderButtonsFallbackText(texto, btns) : texto,
              context,
              degraded ? {} : { buttons: btns }
            );

            const resumeAt = new Date(Date.now() + conversationTimeoutMs(step.timeout_value, step.timeout_unit));
            return await pauseConversationExecution(supabase, executionId, node.id, contactId, resumeAt, context, {
              node_id: node.id,
              step_index: i,
              awaiting: 'buttons',
              buttons: btns,
              degraded,
            });
          }

          case 'user_input': {
            const question = interpolateTemplate(step.question || '', context, { blankUnresolved: true });
            await sendMessageToContact(supabase, contactId, question, context, {});
            const resumeAt = new Date(Date.now() + conversationTimeoutMs(step.timeout_value, step.timeout_unit));
            return await pauseConversationExecution(supabase, executionId, node.id, contactId, resumeAt, context, {
              node_id: node.id,
              step_index: i,
              awaiting: 'input',
              save_to: step.save_to,
              invalid_response_message: step.invalid_response_message,
            });
          }

          case 'delay': {
            const plan = conversationDelayPlan(step.seconds, WAIT_INPROCESS_MAX_MS);
            if (plan.inline) {
              if (plan.ms > 0) await new Promise((r) => setTimeout(r, plan.ms));
              executed++;
              break;
            }
            const resumeAt = new Date(Date.now() + plan.ms);
            // Delay pausa SEM contactId (awaiting_contact_id null) — o cron de timeout
            // não deve marcar timeout_no_answer nem o webhook sequestrar esta pausa.
            return await pauseConversationExecution(supabase, executionId, node.id, null, resumeAt, context, {
              node_id: node.id,
              step_index: i,
              awaiting: 'delay',
            });
          }

          case 'send_audio': {
            const url = interpolateTemplate(step.media_url || '', context);
            if (!url) throw new Error(`conversation: step ${i} (send_audio) sem media_url configurado`);
            await sendMessageToContact(
              supabase,
              contactId,
              interpolateTemplate(step.caption || '', context, { blankUnresolved: true }),
              context,
              { media_url: url, media_type: 'audio', voice: true }
            );
            executed++;
            break;
          }

          case 'send_file': {
            const url = interpolateTemplate(step.media_url || '', context);
            if (!url) throw new Error(`conversation: step ${i} (send_file) sem media_url configurado`);
            await sendMessageToContact(
              supabase,
              contactId,
              interpolateTemplate(step.caption || '', context, { blankUnresolved: true }),
              context,
              { media_url: url, media_type: 'document', filename: step.filename }
            );
            executed++;
            break;
          }

          default:
            console.warn(`  conversation: step ${i} kind desconhecido "${step?.kind}", pulando`);
        }
      }

      return {
        branch: 'default',
        output: { steps_total: steps.length, steps_executed: executed, completed: true },
      };
    }

    default:
      // Fase 85 Onda 4: antes o default retornava executed:true → subtypes legados/desconhecidos
      // (update_field, update_deal, send_webhook...) "rodavam" com sucesso sem fazer nada. Agora
      // falha explícito. Verificado: zero nós desses subtypes em prod (auditoria).
      throw new Error(`Ação desconhecida: "${node.node_subtype}" não tem implementação no executor`);
  }
}

// Fase 104-05c: nó for_each (advanced) — itera um array do contexto disparando o corpo
// (edges source_handle='loop') via executeNode, com teto duro e guard de nó pausável.
async function executeForEach(
  supabase: any,
  executionId: string,
  node: AutomationNode,
  allNodes: AutomationNode[],
  allEdges: AutomationEdge[],
  context: ExecutionContext,
  logs: any[],
  counters: { completedNodes: number; failedNodes: number; skippedNodes: number },
  branchPath: Set<string>
) {
  const config = node.config || {};
  // Guard runtime (espelho da validação estática do validator.ts, 104-05b): corpo sem nó
  // pausável — pausa não tem estado de iteração (wait_*/ai_question/conversation/for_each
  // aninhado, e send_message interativo aguardando resposta).
  const bodyIds = collectForEachBodyNodeIds(node.id, allEdges);
  const offenders = allNodes.filter((n) => bodyIds.has(n.id) && isForbiddenInLoopBody(n.node_subtype, n.config));
  if (offenders.length > 0) {
    throw new Error(`for_each: corpo contém nó não permitido em loop (${offenders.map((n) => n.node_subtype).join(', ')}). Pausa não tem estado de iteração.`);
  }

  // source: aceita "{{variables.lista}}" ou "variables.lista" cru.
  const rawPath = String(config.source || '').trim();
  const path = rawPath.startsWith('{{') ? rawPath.replace(/^\{\{\s*/, '').replace(/\s*\}\}$/, '') : rawPath;
  const resolved = path ? getValueFromContext(path, context) : undefined;
  const r = resolveLoopItems(resolved);
  if (r.items === null) throw new Error(`for_each: source "${rawPath}" não resolve para array (${r.reason})`);

  const cap = resolveLoopCap(config.max_iterations);
  const effectiveCap = context.simulate ? Math.min(cap, 3) : cap; // dry-run não infla node_executions
  const items = r.items.slice(0, effectiveCap);
  const itemVar = String(config.item_variable || 'item');
  const idxVar = String(config.index_variable || 'index');
  const loopEdges = allEdges.filter((e) => e.source_node_id === node.id && e.source_handle === 'loop');
  context.variables ||= {};

  let stopped = false;
  outer: for (let i = 0; i < items.length; i++) {
    context.variables[itemVar] = items[i];
    context.variables[idxVar] = i;
    for (const edge of loopEdges) {
      const target = allNodes.find((n) => n.id === edge.target_node_id);
      if (!target) continue;
      // branchPath FRESCO por iteração: cada volta é caminho novo (não é back-edge; guard de
      // ciclo do 100-04 continua intacto pra loops reais no grafo).
      const sig = await executeNode(supabase, executionId, target, allNodes, allEdges, context, logs, counters, 0, new Set(branchPath).add(node.id));
      if (sig === 'stop') { stopped = true; break outer; }
      if (sig === 'pause') throw new Error('for_each: nó pausável dentro do corpo escapou do guard (abortando: pausa não tem estado de iteração)');
    }
  }

  const output = {
    iterations: items.length,
    source_length: r.items.length,
    truncated: r.items.length > items.length,
    ...(r.reason ? { reason: r.reason } : {}),
    ...(context.simulate ? { simulated: true } : {}),
  };
  console.log(`  🔁 for_each: ${items.length} iteração(ões) de ${r.items.length} item(ns)`);
  // stop no corpo: propaga pro executeNode chamador (execução já marcada completed pelo nó
  // stop; o update de status lá é idempotente/guarded contra sobrescrever 'paused').
  if (stopped) return { branch: 'done', output: { ...output, stopped: true }, stop_propagation: true };
  return { branch: 'done', output };
}

async function executeDelay(
  supabase: any,
  node: AutomationNode,
  context: ExecutionContext,
  executionId: string
) {
  const config = node.config;

  // Fase 74-02: dry-run real não pausa o fluxo (não cria pause/cron real).
  if (context.simulate) {
    console.log(`  🧪 [simulate] would wait at ${node.node_subtype} (no pause)`);
    return { output: { simulated: true, would_wait: node.node_subtype } };
  }

  switch (node.node_subtype) {
    case 'wait_time': {
      const ms = convertToMilliseconds(Number(config.duration_value) || 0, config.duration_unit || 'minutes');
      console.log(`  ⏱️  Delay wait_time: ${config.duration_value} ${config.duration_unit} (${ms}ms)`);
      // ONDA3 AUT-11/17: acima do limiar, pause/resume (cron retoma); abaixo, in-process.
      if (ms > WAIT_INPROCESS_MAX_MS) {
        return await pauseExecutionUntil(supabase, executionId, node.id, new Date(Date.now() + ms), context, 'wait_time');
      }
      await new Promise((resolve) => setTimeout(resolve, ms));
      return { output: { delayed_ms: ms } };
    }

    case 'wait_random': {
      const unit = config.duration_unit || 'minutes';
      const min = convertToMilliseconds(Number(config.min_value ?? config.min) || 0, unit);
      const max = convertToMilliseconds(Number(config.max_value ?? config.max) || 0, unit);
      const lo = Math.min(min, max);
      const hi = Math.max(min, max);
      const ms = Math.floor(Math.random() * (hi - lo + 1)) + lo;
      console.log(`  ⏱️  Delay wait_random: ${ms}ms (entre ${lo} e ${hi})`);
      if (ms > WAIT_INPROCESS_MAX_MS) {
        return await pauseExecutionUntil(supabase, executionId, node.id, new Date(Date.now() + ms), context, 'wait_random');
      }
      await new Promise((resolve) => setTimeout(resolve, ms));
      return { output: { delayed_ms: ms } };
    }

    case 'wait_until_time': {
      // ONDA3 AUT-05/12: aceitar form (target_time/target_date) E legado (time ISO/+delta),
      // resolvendo HH:MM no timezone da config ou da org (proxima ocorrencia).
      const rawTime = config.target_time ?? config.time;
      if (!rawTime) throw new Error('wait_until_time requires target_time (or legacy time)');

      // Fase 100-05 ENG-07: dedup — mesma semântica (config.timezone → org.timezone →
      // America/Sao_Paulo) que já vivia inline aqui, agora via resolvedor único (74-06).
      const orgId = (context as any).org_id;
      const timezone = await resolveOrgTimezone(supabase, orgId, config);

      const interpolated = String(interpolateTemplate(String(rawTime), context)).trim();
      let targetTime: Date;
      if (/^\d{1,2}:\d{2}$/.test(interpolated)) {
        // Formato HH:MM do form: calcular proxima ocorrencia no timezone da org
        targetTime = nextOccurrenceInTz(interpolated, config.target_date || null, timezone);
      } else {
        // Legado: ISO absoluto, +delta, ou template
        targetTime = parseTargetTime(String(rawTime), timezone, context);
      }

      const now = new Date();
      if (!targetTime || isNaN(targetTime.getTime())) {
        throw new Error(`wait_until_time: invalid time config "${rawTime}"`);
      }

      console.log(
        `  ⏱️  Delay wait_until_time: target=${targetTime.toISOString()} now=${now.toISOString()} tz=${timezone}`
      );

      if (targetTime.getTime() <= now.getTime()) {
        // Ja passou (so no caminho legado; nextOccurrenceInTz nunca retorna passado)
        console.log(`  ⚡ wait_until_time: target_time_in_past, skipping pause`);
        return {
          output: {
            skipped: true,
            reason: 'target_time_in_past',
            target_time: targetTime.toISOString(),
          },
        };
      }

      return await pauseExecutionUntil(supabase, executionId, node.id, targetTime, context, 'wait_until_time');
    }

    default:
      return { output: {} };
  }
}

async function executeUtility(node: AutomationNode, context: ExecutionContext) {
  switch (node.node_subtype) {
    case 'note': {
      // Fase 85 Onda 7: o form salva 'content'; aceitar como alias de 'text'.
      const noteText = node.config?.text ?? node.config?.content ?? '';
      console.log(`  📝 Note: ${noteText}`);
      return { output: { note: noteText } };
    }

    case 'stop': {
      // Fase 85 Onda 7: o form salva 'description'; aceitar como alias de 'reason'.
      const reason = node.config?.reason ?? node.config?.description ?? null;
      console.log(`  🛑 Stop: Execution terminated${reason ? ` (reason: ${reason})` : ''}`);
      return {
        output: { stopped: true, reason },
        stop_propagation: true, // sinaliza ao caller que deve parar sem erro
      };
    }

    default:
      return { output: {} };
  }
}

// =====================================================
// HELPER FUNCTIONS
// =====================================================

// ONDA0 AUT-01: form grava keywords como string "a, b"; legado é array.
function normalizeKeywords(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((k) => String(k).trim()).filter(Boolean);
  if (typeof raw === 'string') return raw.split(',').map((k) => k.trim()).filter(Boolean);
  return [];
}

// "09:30" -> 570 minutos; tolera "9" e "9:5".
function parseHHMM(raw: unknown): number {
  const s = String(raw ?? '').trim();
  const m = s.match(/^(\d{1,2})(?::(\d{1,2}))?$/);
  if (!m) return 0;
  return Math.min(23, parseInt(m[1], 10)) * 60 + Math.min(59, m[2] ? parseInt(m[2], 10) : 0);
}

// ONDA3: generalizacao de getZonedNowParts pra qualquer Date (compat: wrapper abaixo).
function getZonedParts(date: Date, timeZone: string): { day: number; hour: number; minute: number; dateISO: string } {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone, hour12: false,
    weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  const dayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    day: dayMap[parts.weekday] ?? 0,
    hour: parseInt(parts.hour, 10) % 24, // Intl pode devolver "24" para meia-noite
    minute: parseInt(parts.minute, 10),
    dateISO: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

// Agora no timezone dado: day 0=Dom..6=Sab (convencao do form), hora/minuto locais, data ISO.
function getZonedNowParts(timeZone: string): { day: number; hour: number; minute: number; dateISO: string } {
  return getZonedParts(new Date(), timeZone);
}

// 'YYYY-MM-DD' + hora/minuto LOCAIS no timezone -> instante UTC (truque de 2 passos via Intl).
function zonedDateTimeToUtc(dateISO: string, hour: number, minute: number, timeZone: string): Date {
  const pad = (n: number) => String(n).padStart(2, '0');
  const utcGuess = new Date(`${dateISO}T${pad(hour)}:${pad(minute)}:00Z`);
  const p = getZonedParts(utcGuess, timeZone);
  const asTz = Date.UTC(
    parseInt(p.dateISO.slice(0, 4), 10), parseInt(p.dateISO.slice(5, 7), 10) - 1,
    parseInt(p.dateISO.slice(8, 10), 10), p.hour, p.minute
  );
  return new Date(utcGuess.getTime() - (asTz - utcGuess.getTime()));
}

// "HH:MM" (+ data opcional) -> proxima ocorrencia no timezone. Sem data e ja passou: amanha.
function nextOccurrenceInTz(hhmm: string, dateISO: string | null, timeZone: string): Date {
  const mins = parseHHMM(hhmm);
  const h = Math.floor(mins / 60), m = mins % 60;
  if (dateISO) return zonedDateTimeToUtc(dateISO, h, m, timeZone);
  const today = getZonedNowParts(timeZone).dateISO;
  let candidate = zonedDateTimeToUtc(today, h, m, timeZone);
  if (candidate.getTime() <= Date.now()) {
    const tomorrow = getZonedParts(new Date(candidate.getTime() + 24 * 60 * 60 * 1000), timeZone).dateISO;
    candidate = zonedDateTimeToUtc(tomorrow, h, m, timeZone);
  }
  return candidate;
}

const WAIT_INPROCESS_MAX_MS = 30_000;

async function pauseExecutionUntil(supabase: any, executionId: string, nodeId: string, resumeAt: Date, context: ExecutionContext, label: string) {
  const snapshot = {
    variables: context.variables || {},
    contact: context.contact || null,
    deal: context.deal || null,
    message: context.message || null,
    user: context.user || null,
    // Fase 85 Onda 5: org_id e conversation no snapshot (org_id também é re-garantido do
    // automation.org_id no resume, mas manter o snapshot completo é mais honesto).
    org_id: context.org_id || null,
    conversation: context.conversation || null,
    channel_id: context.channel_id || null,
    channel_type: context.channel_type || null,
    trigger_data: context.trigger_data || null,
  };
  const { error } = await supabase
    .from('automation_executions_crmecoup')
    .update({
      status: 'paused',
      paused_at: new Date().toISOString(),
      resume_at: resumeAt.toISOString(),
      current_node_id: nodeId,
      context_snapshot: snapshot,
    })
    .eq('id', executionId);
  if (error) throw new Error(`${label}: failed to pause execution: ${error.message}`);
  console.log(`  ⏸️  ${label}: execution ${executionId} paused until ${resumeAt.toISOString()}`);
  return {
    output: { paused: true, resume_at: resumeAt.toISOString(), current_node_id: nodeId },
    pause_propagation: true,
  };
}

// Fase 104-01c: pausa do nó conversation — mesmo snapshot de 10 campos do
// pauseExecutionUntil + conversation_state (o que o próprio nó reusa no resume via
// decideConversationResume). Delay pausa SEM awaiting_* (cron não deve marcar
// timeout_no_answer; webhook não tem o que correlacionar); buttons/input pausam
// COM awaiting_* (webhook correlaciona clique/resposta a este contato).
async function pauseConversationExecution(
  supabase: any,
  executionId: string,
  nodeId: string,
  contactId: string | null,
  resumeAt: Date,
  context: ExecutionContext,
  state: ConversationResumeState
) {
  const snapshot = {
    variables: context.variables || {},
    contact: context.contact || null,
    deal: context.deal || null,
    message: context.message || null,
    user: context.user || null,
    org_id: context.org_id || null,
    conversation: context.conversation || null,
    channel_id: context.channel_id || null,
    channel_type: context.channel_type || null,
    trigger_data: context.trigger_data || null,
    conversation_state: state,
  };
  const isDelay = state.awaiting === 'delay';
  const { error } = await supabase
    .from('automation_executions_crmecoup')
    .update({
      status: 'paused',
      paused_at: new Date().toISOString(),
      resume_at: resumeAt.toISOString(),
      current_node_id: nodeId,
      awaiting_answer_node_id: isDelay ? null : nodeId,
      awaiting_contact_id: isDelay ? null : contactId,
      context_snapshot: snapshot,
    })
    .eq('id', executionId);
  if (error) throw new Error(`conversation: failed to pause execution: ${error.message}`);
  console.log(
    `  ⏸️  conversation: execution ${executionId} paused at step ${state.step_index} (awaiting=${state.awaiting}) until ${resumeAt.toISOString()}`
  );
  return {
    output: {
      paused: true,
      conversation_step: state.step_index,
      awaiting: state.awaiting,
      resume_at: resumeAt.toISOString(),
    },
    pause_propagation: true,
  };
}

// Fase 74-06: resolvedor único de timezone para nós temporais.
// Mesma lógica já usada inline em business_hours e wait_until_time (DRY):
// config.timezone → organizations_crmecoup.timezone → America/Sao_Paulo.
async function resolveOrgTimezone(
  supabase: any,
  orgId: string | undefined,
  config: any,
): Promise<string> {
  if (config?.timezone) return config.timezone;
  if (orgId) {
    const { data: org } = await supabase
      .from('organizations_crmecoup')
      .select('timezone')
      .eq('id', orgId)
      .single();
    if (org?.timezone) return org.timezone;
  }
  return 'America/Sao_Paulo';
}

function evaluateCondition(config: any, context: ExecutionContext): boolean {
  // ONDA0 AUT-01: aceitar field_path (form) como alias de field (legado)
  // Fase 85 Onda 4: field_path (do form) vence o alias legado 'field' do defaultConfig.
  const leftValue = getValueFromContext(config.field_path || config.field, context);
  const rightValue = config.value;
  const operator = config.operator;

  switch (operator) {
    case 'equals':
      return leftValue == rightValue;
    case 'not_equals':
      return leftValue != rightValue;
    case 'contains':
      return String(leftValue).includes(rightValue);
    case 'not_contains':
      return !String(leftValue).includes(rightValue);
    case 'greater_than':
      return Number(leftValue) > Number(rightValue);
    case 'less_than':
      return Number(leftValue) < Number(rightValue);
    case 'is_empty':
      return !leftValue || leftValue === '';
    case 'is_not_empty':
      return !!leftValue && leftValue !== '';
    // EXT Fase 101-05: presenca de chave (distingue ausente de presente-mas-vazia).
    case 'key_exists':
      return keyExistsAtPath(context, config.field_path || config.field);
    case 'key_not_exists':
      return !keyExistsAtPath(context, config.field_path || config.field);
    default:
      return true;
  }
}

// Fase 100-02: getValueFromContext/interpolateTemplate movidos pra ../_shared/interpolate.ts
// (import no topo do arquivo). Mantido aqui só o comentário pra quem procurar pela âncora antiga.

// =====================================================
// jsonPathGet — extrai valor por path estilo JSONPath simples
//
// Suporte mínimo:
//   $.a.b.c            → obj.a.b.c
//   $.items[0].name    → obj.items[0].name
//   a.b.c              → também aceita sem prefixo $
//
// Retorna undefined se path inválido ou não encontrar.
// =====================================================
function jsonPathGet(obj: any, path: string): any {
  if (!obj || !path) return undefined;
  // Normalizar: remover prefixo $., $[ vira [
  let p = String(path).trim();
  if (p.startsWith('$')) p = p.slice(1);
  if (p.startsWith('.')) p = p.slice(1);
  if (!p) return obj;

  // Quebrar em tokens: pontos viram separadores; [N] vira token numérico
  // Estratégia: substituir [N] por .N e splitar por '.'
  const normalized = p.replace(/\[(\d+)\]/g, '.$1');
  const parts = normalized.split('.').filter((s) => s.length > 0);

  let cur: any = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined) return undefined;
    // Se part é numérico e cur é array → indexar
    if (/^\d+$/.test(part)) {
      const idx = Number(part);
      cur = Array.isArray(cur) ? cur[idx] : cur[part];
    } else {
      cur = cur[part];
    }
  }
  return cur;
}

function convertToMilliseconds(value: number, unit: string): number {
  switch (unit) {
    case 'seconds':
      return value * 1000;
    case 'minutes':
      return value * 60 * 1000;
    case 'hours':
      return value * 60 * 60 * 1000;
    case 'days':
      return value * 24 * 60 * 60 * 1000;
    default:
      return value;
  }
}

// =====================================================
// parseTargetTime — usado pelo wait_until_time
//
// Aceita:
//  - ISO 8601 absoluto:   "2026-04-25T15:00:00Z" | "2026-04-25T15:00:00-03:00"
//  - Delta relativo:      "+2 hours" | "+30 minutes" | "+1 day" | "+45s"
//  - Templates do ctx:    "{{variables.resume_at}}"
//
// Retorna Date (ou invalid Date se nao parsear — caller detecta via isNaN).
// =====================================================
function parseTargetTime(
  timeStr: string,
  tz: string,
  context: ExecutionContext
): Date {
  if (!timeStr) return new Date(NaN);

  // Interpolar templates antes de parsear.
  const interpolated = interpolateTemplate(timeStr, context).trim();

  // Delta relativo (independe de timezone — é offset)
  if (interpolated.startsWith('+')) {
    const ms = parseDeltaMs(interpolated);
    if (ms === null) return new Date(NaN);
    return new Date(Date.now() + ms);
  }

  // Fase 74-06: "HH:MM" local → próxima ocorrência nesse horário NO TIMEZONE dado
  // (org timezone resolvido por resolveOrgTimezone). Antes era ignorado (new Date("09:00")=NaN).
  if (/^\d{1,2}:\d{2}$/.test(interpolated)) {
    return nextOccurrenceInTz(interpolated, null, tz || 'America/Sao_Paulo');
  }

  // ISO absoluto (ou qualquer coisa aceita pelo Date)
  return new Date(interpolated);
}

// Parser simples pra deltas do tipo "+2 hours", "+30m", "+1 day", "+45s".
function parseDeltaMs(delta: string): number | null {
  const m = delta.match(
    /^\+\s*(\d+(?:\.\d+)?)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days)?\s*$/i
  );
  if (!m) return null;

  const value = parseFloat(m[1]);
  const unit = (m[2] || 'seconds').toLowerCase();

  if (unit.startsWith('s')) return value * 1000;
  if (unit === 'm' || unit.startsWith('mi')) return value * 60 * 1000;
  if (unit.startsWith('h')) return value * 60 * 60 * 1000;
  if (unit.startsWith('d')) return value * 24 * 60 * 60 * 1000;
  return value * 1000; // fallback: seconds
}

/**
 * ESPELHO de src/lib/automation/schemas — mudou um, muda o outro.
 * Contract test tests/e2e/74-onda5/74-01-schema-contract.mjs falha se divergirem.
 *
 * Este arquivo e importado pelo automation-executor (Deno) via import relativo.
 * Usa zod via esm.sh (identica versao 3.23.8 usada no frontend).
 *
 * CRITICO: validacao WARN-only — validateNodeConfig NUNCA lanca erro, NUNCA bloqueia execucao.
 */
import { z } from 'https://esm.sh/zod@3.23.8';

// ============================================================
// TRIGGERS
// ============================================================

const baseTrigger = z.object({ description: z.string().optional() }).passthrough();

const triggerSchemas: Record<string, z.ZodTypeAny> = {
  new_message: baseTrigger.extend({
    direction: z.enum(['in', 'out', 'both']).optional(),
    channel: z.string().optional(),
    // Fase 85 Onda 7: from_specific_contact removido (nunca usado).
  }),
  // Fase 85 Onda 7: deal_created removido (gatilho fantasma).
  deal_stage_change: baseTrigger.extend({
    pipeline_id: z.string().optional(),
    from_stage: z.string().optional(),
    to_stage: z.string().optional(),
  }),
  // Fase 107 O3: espelho de src/lib/automation/schemas/triggers.ts (dealOutcomeSchema).
  deal_outcome: baseTrigger.extend({
    outcome: z.string().optional(),
    pipeline_id: z.string().optional(),
  }),
  // Fase 100-05 TRG-05: filtros de origem/tag eram campos mortos (nenhum form/dispatcher os usava).
  new_contact: baseTrigger,
  tag_added: baseTrigger.extend({
    tag_name: z.string().optional(),
  }),
  scheduled: baseTrigger.extend({
    schedule_type: z.enum(['interval', 'cron', 'specific_time']).optional(),
    interval_minutes: z.number().optional(),
    cron_expression: z.string().optional(),
    specific_time: z.string().optional(),
    timezone: z.string().optional().default('America/Sao_Paulo'),
  }),
  webhook: baseTrigger.extend({
    // uuid quando preenchido em runtime; string vazia no defaultConfig (gerado pelo Automations.tsx)
    webhook_id: z.string().optional(),
    webhook_secret: z.string().optional(),
    // Fase 84-01: variáveis do payload registradas via JSON de exemplo (UI)
    payload_variables: z
      .array(
        z.object({
          path: z.string(),
          label: z.string().optional(),
          sample: z.string().optional(),
        })
      )
      .optional(),
  }),
  manual: baseTrigger,
};

// ============================================================
// CONDITIONS
// ============================================================

const conditionSchemas: Record<string, z.ZodTypeAny> = {
  if_else: z
    .object({
      field_path: z.string().optional(),
      field: z.string().optional(), // alias legado
      operator: z
        .enum([
          'equals',
          'not_equals',
          'contains',
          'not_contains',
          'greater_than',
          'less_than',
          'is_empty',
          'is_not_empty',
          'key_exists',
          'key_not_exists',
        ])
        .optional(),
      value: z.string().optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  text_contains: z
    .object({
      field_path: z.string().optional().default('message.body'),
      field: z.string().optional(), // alias legado
      keywords: z.union([z.string(), z.array(z.string())]).optional(),
      match_mode: z.enum(['any', 'all', 'exact']).optional().default('any'),
      case_sensitive: z.boolean().optional().default(false),
      description: z.string().optional(),
    })
    .passthrough(),

  business_hours: z
    .object({
      time_type: z.enum(['hour', 'day_of_week', 'date_range']).optional(),
      hour_start: z.string().optional(),
      hour_end: z.string().optional(),
      days_of_week: z.array(z.number()).optional(),
      date_start: z.string().optional(),
      date_end: z.string().optional(),
      timezone: z.string().optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  ai_intent: z
    .object({
      intents: z.array(z.object({ name: z.string(), description: z.string().optional() })).optional(),
      confidence_threshold: z.number().optional(),
      save_intent_to: z.string().optional(),
      save_confidence_to: z.string().optional(),
      provider: z.string().optional(),
      model: z.string().optional(),
      intent: z.string().optional(), // legado
      confidence: z.number().optional(), // legado
      description: z.string().optional(),
    })
    .passthrough(),

  ai_agent_handoff: z
    .object({
      handoff_strategy: z.string().optional(),
      intent_routes: z.array(z.any()).optional(),
      routing_variable: z.string().optional(),
      default_agent: z.string().optional(),
      target_agent: z.string().optional(),
      save_handoff_to: z.string().optional(),
      pass_conversation_history: z.boolean().optional(),
      max_history_messages: z.number().optional(),
      agent_name: z.string().optional(), // legado
      description: z.string().optional(),
    })
    .passthrough(),

  channel_type: z
    .object({
      allowed_channels: z.array(z.string()).optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  switch: z
    .object({
      field: z.string().optional(),
      cases: z
        .array(z.object({ value: z.string(), handle: z.string() }))
        .optional(),
      default_handle: z.string().optional().default('default'),
      description: z.string().optional(),
    })
    .passthrough(),

  randomizer: z
    .object({
      paths: z
        .array(z.object({ handle: z.string(), weight: z.number().min(0).max(100) }))
        .optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  // Fase 101-01 (#1): tag do contato/conversa/deal, modos any/all/none.
  has_tag: z
    .object({
      scope: z.enum(['contact', 'conversation', 'deal']).optional().default('contact'),
      mode: z.enum(['any', 'all', 'none']).optional().default('any'),
      tag_names: z.array(z.string()).optional(),
      tag_ids: z.array(z.string()).optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  // Fase 101-01 (#4): contato tem deal com outcome='open'.
  has_open_deal: z
    .object({
      pipeline_id: z.string().optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  // Fase 101-01 (#5): contato tem deal com outcome won/lost.
  is_customer: z
    .object({
      outcome: z.enum(['won', 'lost']).optional().default('won'),
      description: z.string().optional(),
    })
    .passthrough(),

  // Fase 101-01 (#20): now() - contact.created_at </> N (só math).
  contact_age: z
    .object({
      operator: z.enum(['greater_than', 'less_than']).optional().default('greater_than'),
      amount: z.number().optional(),
      unit: z.enum(['minutes', 'hours', 'days', 'weeks']).optional().default('days'),
      description: z.string().optional(),
    })
    .passthrough(),

  // Fase 101-01 (#17): message.body casa regex (guard ReDoS no executor).
  message_matches_regex: z
    .object({
      pattern: z.string().optional(),
      flags: z.string().optional(),
      field_path: z.string().optional().default('message.body'),
      description: z.string().optional(),
    })
    .passthrough(),

  // Fase 101-02 (#6): deal do contato está em uma das etapas selecionadas. Multi-branch (stage_id).
  deal_in_stage: z
    .object({
      pipeline_id: z.string().optional(),
      stages: z
        .array(z.object({ stage_id: z.string(), stage_name: z.string().optional() }))
        .optional(),
      default_handle: z.string().optional().default('default'),
      description: z.string().optional(),
    })
    .passthrough(),

  // Fase 101-02 (#7): SUM/MAX de deals.value </>/>= limite.
  deal_value_threshold: z
    .object({
      agg: z.enum(['sum', 'max']).optional().default('sum'),
      operator: z.enum(['greater_than', 'less_than', 'greater_or_equal', 'less_or_equal', 'equals']).optional().default('greater_or_equal'),
      value: z.string().optional(),
      only_open: z.boolean().optional().default(false),
      description: z.string().optional(),
    })
    .passthrough(),

  // Fase 101-02 (#8): deal parado no estágio há > N (deals.updated_at).
  days_in_stage: z
    .object({
      amount: z.number().optional(),
      unit: z.enum(['minutes', 'hours', 'days']).optional().default('days'),
      only_open: z.boolean().optional().default(true),
      description: z.string().optional(),
    })
    .passthrough(),

  // Fase 101-02 (#9): now() - MAX(deals.created_at) > N.
  days_since_last_deal: z
    .object({
      amount: z.number().optional(),
      unit: z.enum(['minutes', 'hours', 'days']).optional().default('days'),
      description: z.string().optional(),
    })
    .passthrough(),

  // Fase 101-02 (#2): contato ganhou tag X nos últimos N dias (contact_tags.added_at).
  tag_added_recently: z
    .object({
      tag_name: z.string().optional(),
      amount: z.number().optional(),
      unit: z.enum(['minutes', 'hours', 'days']).optional().default('days'),
      description: z.string().optional(),
    })
    .passthrough(),

  // Fase 101-02 (#3): COUNT de tags do contato </>/>= N.
  tag_count: z
    .object({
      operator: z.enum(['greater_than', 'less_than', 'greater_or_equal', 'less_or_equal', 'equals']).optional().default('greater_or_equal'),
      count: z.string().optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  // Fase 101-03 (#11): first_reply_at nulo + waiting_since excede o limite (só math).
  sla_waiting: z
    .object({
      amount: z.coerce.number().optional(),
      unit: z.enum(['seconds', 'minutes', 'hours', 'days']).optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  // Fase 101-03 (#12): now() - last_message_at > limite (só math).
  conversation_idle: z
    .object({
      amount: z.coerce.number().optional(),
      unit: z.enum(['seconds', 'minutes', 'hours', 'days']).optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  // Fase 101-03 (#13): is_read=false (ou unread_count>0) há > limite (só math).
  unread_aging: z
    .object({
      amount: z.coerce.number().optional(),
      unit: z.enum(['seconds', 'minutes', 'hours', 'days']).optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  // Fase 101-03 (#10): COUNT de conversas do contato > threshold (SELECT org-scoped).
  is_returning_contact: z
    .object({
      threshold: z.coerce.number().optional(),
      metric: z.enum(['conversations']).optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  // Fase 101-03 (#14): tasks_crmecoup (+ crm_activities_crmecoup opcional) pendentes.
  has_open_task: z
    .object({
      include_activities: z.boolean().optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  // Fase 101-04 (#15): COUNT messages da conversa (opcional so inbound/janela) >= N.
  message_count: z
    .object({
      min_count: z.number().optional(),
      only_inbound: z.boolean().optional().default(false),
      window_minutes: z.number().optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  // Fase 101-04 (#16): N mensagens inbound consecutivas sem resposta out do time.
  unanswered_streak: z
    .object({
      min_streak: z.number().optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  // Fase 101-04 (#18): ultima msg out da conversa com status='failed'.
  delivery_failing: z
    .object({
      description: z.string().optional(),
    })
    .passthrough(),

  // Fase 101-04 (#19): contato respondeu (inbound) apos um envio de template.
  replied_to_template: z
    .object({
      within_hours: z.number().optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  // Fase 101-04 (#21): esta automacao ja rodou pra este contato N vezes na janela (anti-spam).
  frequency_cap: z
    .object({
      max_runs: z.number().optional(),
      window_minutes: z.number().optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  // Fase 101-04 (#26): contato em campaign_recipients de campanha status running/scheduled.
  in_active_campaign: z
    .object({
      statuses: z.array(z.string()).optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  // Fase 101-05 (#22): hoje casa lista de datas/feriados (timezone da org).
  date_blocklist: z
    .object({
      dates: z.array(z.string()).optional(),
      recurring: z.boolean().optional().default(true),
      timezone: z.string().optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  // Fase 101-05 (#23): data em contact.attributes.<campo> a +/-N dias de hoje.
  date_field_proximity: z
    .object({
      field_path: z.string().optional(),
      field: z.string().optional(),
      days: z.number().optional(),
      recurring: z.boolean().optional().default(false),
      description: z.string().optional(),
    })
    .passthrough(),

  // Fase 101-05 (#24): role do responsavel (conversation/deal) pertence a roles-alvo.
  assignee_role: z
    .object({
      scope: z.enum(['conversation', 'deal']).optional().default('conversation'),
      roles: z.array(z.string()).optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  // Fase 101-05 (#25): COUNT de conversas abertas do responsavel vs limite.
  assignee_load: z
    .object({
      scope: z.enum(['conversation', 'deal']).optional().default('conversation'),
      operator: z.enum(['greater_than', 'greater_equal', 'less_than', 'less_equal', 'equals']).optional().default('greater_than'),
      threshold: z.number().optional().default(5),
      description: z.string().optional(),
    })
    .passthrough(),
};

// ============================================================
// ACTIONS
// ============================================================

const actionSchemas: Record<string, z.ZodTypeAny> = {
  send_message: z
    .object({
      channel: z.string().optional(),
      to: z.string().optional(),
      contact_ids: z.array(z.string()).optional(),
      message_template: z.string().optional(),
      template: z.string().optional(), // alias legado
      variables: z.record(z.string()).optional(),
      // Fase 104-02: botões de resposta rápida (máx 3, denominador Meta/Gupshup). Flag interactive_messages.
      // id segue a convenção de handle da Onda 1 (contrato no header do dynamicHandles.ts): ^btn_[a-z0-9]+$
      buttons: z.array(z.object({ id: z.string().regex(/^btn_[a-z0-9]+$/), text: z.string().min(1).max(20) })).max(3).optional(),
      wait_for_reply: z.boolean().optional().default(true),
      timeout_value: z.number().min(1).optional(),
      timeout_unit: z.enum(['minutes', 'hours']).optional(),
      split_messages: z.boolean().optional().default(true),
      max_chars_per_message: z.number().min(50).max(4096).optional().default(200),
      description: z.string().optional(),
    })
    .passthrough(),

  send_message_media: z
    .object({
      channel: z.string().optional(),
      to: z.string().optional(),
      contact_ids: z.array(z.string()).optional(),
      message_template: z.string().optional().default(''),
      template: z.string().optional(), // alias legado
      media_url: z.string().optional(),
      media_type: z.enum(['image', 'video', 'audio', 'document']).optional().default('image'),
      variables: z.record(z.string()).optional(),
      split_messages: z.boolean().optional().default(false),
      max_chars_per_message: z.number().min(50).max(4096).optional().default(200),
      description: z.string().optional(),
    })
    .passthrough(),

  // send_template — Fase 88 (Gupshup BSP) + Fase 97 (Meta Cloud oficial). Toque frio fora
  // da janela 24h. Discriminador = tipo do canal em channel_id. Gupshup usa `variables`
  // (posicional); whatsapp_cloud usa `template_config` (template + mapping, reuso Fase 99).
  // ESPELHADO em src/lib/automation/schemas/actions.ts (contract test 74-01).
  send_template: z
    .object({
      channel_id: z.string().optional(),
      template_id: z.string().optional(),
      contact_ids: z.array(z.string()).optional(),
      variables: z.record(z.string()).optional(), // Gupshup: posicional '1'..'N'
      template_config: z.any().optional(), // Cloud: { template:{...}, mapping:{...} } (Fase 97)
      // Fase 107-02: botões QUICK_REPLY do template viram saídas no canvas (flag interactive_messages).
      // id segue a convenção de handle (contrato no header do dynamicHandles.ts): ^btn_[a-z0-9]+$.
      // index = posição do botão no array de botões do template (injeta payload Cloud/postback Gupshup).
      // Limites de TEMPLATE Meta: máx 10 quick_reply, texto até 25 chars (sessão send_message: 3/20).
      buttons: z.array(z.object({ id: z.string().regex(/^btn_[a-z0-9]+$/), index: z.number().int().min(0), text: z.string().min(1).max(25) })).max(10).optional(),
      wait_for_reply: z.boolean().optional().default(true),
      timeout_value: z.number().min(1).optional(),
      timeout_unit: z.enum(['minutes', 'hours']).optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  create_deal: z
    .object({
      pipeline_id: z.string().optional(),
      stage_id: z.string().optional(),
      title: z.string().optional(),
      value: z.string().optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  move_deal: z
    .object({
      deal_id: z.string().optional(),
      deal_id_field: z.string().optional(),
      target_stage_id: z.string().optional(),
      value: z.string().optional(),
      custom_fields: z.record(z.string()).optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  // Fase 84-03: upsert por phone/email; templates interpolados no executor
  create_contact: z
    .object({
      match_by: z.enum(['phone', 'email']).optional().default('phone'),
      name_template: z.string().optional(),
      phone_template: z.string().optional(),
      email_template: z.string().optional(),
      attributes: z.record(z.string()).optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  update_contact: z
    .object({
      field_path: z.string().optional(),
      field: z.string().optional(), // alias legado
      value: z.string().optional(),
      value_type: z.enum(['static', 'dynamic', 'expression']).optional().default('static'),
      description: z.string().optional(),
    })
    .passthrough(),

  add_tag: z
    .object({
      tag_name: z.string().optional(),
      target_type: z.enum(['contact', 'deal']).optional().default('contact'),
      color: z.string().optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  remove_tag: z
    .object({
      tag_name: z.string().optional(),
      target_type: z.enum(['contact', 'deal']).optional().default('contact'),
      description: z.string().optional(),
    })
    .passthrough(),

  webhook_http: z
    .object({
      url: z.string().optional(),
      method: z.enum(['GET', 'POST', 'PUT', 'PATCH']).optional().default('POST'),
      headers: z.record(z.string()).optional(),
      body: z.string().optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  ai_chat: z
    .object({
      agent_name: z.string().optional(),
      input_variable: z.string().optional(),
      output_variable: z.string().optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  ai_knowledge_search: z
    .object({
      query: z.string().optional(),
      output_variable: z.string().optional(),
      top_k: z.number().optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  assign_user: z
    .object({
      target_type: z.enum(['deal', 'contact']).optional().default('deal'),
      user_id: z.string().optional(),
      user_id_field: z.string().optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  update_custom_field: z
    .object({
      target_type: z.enum(['contact', 'deal']).optional().default('contact'),
      field_name: z.string().optional(),
      value: z.string().optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  api_request: z
    .object({
      url: z.string().optional(),
      method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).optional().default('POST'),
      headers_text: z.string().optional(),
      headers: z.record(z.string()).optional(),
      body: z.string().optional(),
      response_mapping_text: z.string().optional(),
      response_mapping: z.record(z.string()).optional(),
      retry_count: z.number().int().min(0).max(5).optional().default(2),
      timeout_ms: z.number().int().min(1000).max(60000).optional().default(10000),
      description: z.string().optional(),
    })
    .passthrough(),

  // field_operations — Fase 104-05: enum estendido com phone_parse/date_format.
  field_operations: z
    .object({
      operations: z
        .array(
          z.object({
            type: z.enum(['set', 'increment', 'append', 'concat', 'delete', 'phone_parse', 'date_format']),
            target: z.string(),
            value: z.string().optional(),
            format: z.string().optional(),
            timezone: z.string().optional(),
          })
        )
        .optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  create_activity: z
    .object({
      activity_type: z.enum(['call', 'meeting', 'note', 'task']).optional().default('task'),
      title: z.string().optional(),
      description: z.string().optional(),
      due_at_template: z.string().optional(),
      assignee_id: z.string().optional(),
      timezone: z.string().optional(),
    })
    .passthrough(),

  start_campaign: z
    .object({ campaign_id: z.string().optional(), description: z.string().optional() })
    .passthrough(),

  // Fase 100-05 INT-08: executor le config.save_result_to/config.timeout_ms; output_variable
  // era campo fantasma.
  javascript: z
    .object({
      code: z.string().optional(),
      save_result_to: z.string().optional(),
      timeout_ms: z.number().int().min(1000).max(60000).optional().default(10000),
      description: z.string().optional(),
    })
    .passthrough(),

  ai_question: z
    .object({
      question: z.string().optional(),
      output_variable: z.string().optional(),
      agent_name: z.string().optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  // conversation (Fase 104-01) — ESPELHO literal de src/lib/automation/schemas/actions.ts.
  conversation: z
    .object({
      steps: z
        .array(
          z
            .object({
              id: z.string().optional(),
              kind: z.enum(['send_text', 'user_input', 'delay', 'send_audio', 'send_file']),
              text: z.string().optional(),
              buttons: z.array(z.object({ id: z.string(), title: z.string() }).passthrough()).max(3).optional(),
              question: z.string().optional(),
              save_to: z.string().optional(),
              invalid_response_message: z.string().optional(),
              timeout_value: z.number().optional(),
              timeout_unit: z.enum(['minutes', 'hours']).optional(),
              seconds: z.number().min(1).max(86400).optional(),
              media_url: z.string().optional(),
              mode: z.enum(['upload', 'url']).optional(),
              filename: z.string().optional(),
              caption: z.string().optional(),
            })
            .passthrough()
        )
        .max(20)
        .optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  update_field: z
    .object({
      field_path: z.string().optional(),
      value: z.string().optional(),
      value_type: z.enum(['static', 'dynamic', 'expression']).optional().default('static'),
      description: z.string().optional(),
    })
    .passthrough(),

  // set_deal_outcome (Fase 104-05, P2-9) — replica useDeals.ts setDealOutcome
  set_deal_outcome: z
    .object({
      outcome: z.enum(['won', 'lost', 'open']).optional(),
      loss_reason: z.string().optional(),
      deal_id_field: z.string().optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  // add_deal_product (Fase 104-05, P2-9)
  add_deal_product: z
    .object({
      product_name: z.string().optional(),
      product_sku: z.string().optional(),
      quantity: z.union([z.string(), z.number()]).optional(),
      unit_price: z.union([z.string(), z.number()]).optional(),
      create_if_missing: z.boolean().optional().default(false),
      deal_id_field: z.string().optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  // remove_deal_product (Fase 104-05, P2-9)
  remove_deal_product: z
    .object({
      product_name: z.string().optional(),
      product_sku: z.string().optional(),
      deal_id_field: z.string().optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  // set_deal_adjustments (Fase 104-05, P2-9) — desconto/acrescimo/frete, fórmula em computeDealTotal
  set_deal_adjustments: z
    .object({
      discount: z.union([z.string(), z.number()]).optional(),
      addition: z.union([z.string(), z.number()]).optional(),
      freight: z.union([z.string(), z.number()]).optional(),
      deal_id_field: z.string().optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  // for_each (Fase 104-05, P2-7) — teto duro 100 iterações (resolveLoopCap em _logic.ts)
  for_each: z
    .object({
      source: z.string().optional(),
      item_variable: z.string().optional().default('item'),
      index_variable: z.string().optional().default('index'),
      max_iterations: z.number().int().min(1).max(100).optional().default(100),
      description: z.string().optional(),
    })
    .passthrough(),
};

// ============================================================
// DELAYS
// ============================================================

const delaySchemas: Record<string, z.ZodTypeAny> = {
  wait_time: z
    .object({
      duration_value: z.number().min(1).optional(),
      duration_unit: z.enum(['seconds', 'minutes', 'hours', 'days']).optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  wait_random: z
    .object({
      min_value: z.number().min(0).optional(),
      max_value: z.number().min(1).optional(),
      min: z.number().optional(), // alias legado
      max: z.number().optional(), // alias legado
      duration_unit: z.enum(['seconds', 'minutes', 'hours', 'days']).optional(),
      description: z.string().optional(),
    })
    .passthrough(),

  wait_until_time: z
    .object({
      target_time: z.string().optional(),
      time: z.string().optional(), // alias legado
      target_date: z.string().optional(),
      timezone: z.string().optional(),
      description: z.string().optional(),
    })
    .passthrough(),
};

// ============================================================
// UTILITY
// ============================================================

const utilitySchemas: Record<string, z.ZodTypeAny> = {
  note: z
    .object({ text: z.string().optional(), description: z.string().optional() })
    .passthrough(),
  stop: z
    .object({ reason: z.string().optional(), description: z.string().optional() })
    .passthrough(),
};

// ============================================================
// MAPA UNIFICADO
// ============================================================

export const NODE_CONFIG_SCHEMAS: Record<string, z.ZodTypeAny> = {
  ...triggerSchemas,
  ...conditionSchemas,
  ...actionSchemas,
  ...delaySchemas,
  ...utilitySchemas,
};

/**
 * Valida config de um node contra o schema do seu subtype.
 * WARN-only: NUNCA lanca erro, NUNCA bloqueia execucao.
 * Retorna { ok: true } para subtypes desconhecidos (backward-compat).
 */
export function validateNodeConfig(
  subtype: string,
  config: unknown
): { ok: boolean; issues?: string[] } {
  const schema = NODE_CONFIG_SCHEMAS[subtype];
  if (!schema) return { ok: true }; // subtype desconhecido = nao valida
  const r = schema.safeParse(config ?? {});
  if (r.success) return { ok: true };
  return {
    ok: false,
    issues: r.error.issues.map((i: { path: (string | number)[]; message: string }) =>
      `${i.path.join('.')}: ${i.message}`
    ),
  };
}

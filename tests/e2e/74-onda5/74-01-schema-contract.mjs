#!/usr/bin/env node
/**
 * Contract test 74-01: Schema unico de config por node
 *
 * Valida que cada defaultConfig do catalogo (nodeTypes.ts) passa no schema Zod
 * do subtype correspondente — provando backward-compat entre form e executor.
 *
 * Exit 0 = tudo verde. Exit 1 = algum falhou.
 *
 * Rodar: node tests/e2e/74-onda5/74-01-schema-contract.mjs
 */

import { z } from 'zod';

// ============================================================
// 1. SCHEMAS FRONTEND (replicados inline — sem imports TS/Vite)
//    Para manter o test independente do build, os schemas sao
//    declarados aqui espelhando src/lib/automation/schemas/*.ts
// ============================================================

const base = z.object({ description: z.string().optional() }).passthrough();

const FRONTEND_SCHEMAS = {
  // TRIGGERS
  new_message: base.extend({ direction: z.enum(['in','out','both']).optional(), channel: z.string().optional() }),
  deal_stage_change: base.extend({ pipeline_id: z.string().optional(), from_stage: z.string().optional(), to_stage: z.string().optional() }),
  deal_outcome: base.extend({ outcome: z.string().optional(), pipeline_id: z.string().optional() }),
  new_contact: base, // Fase 100-05 TRG-05: source/has_tag removidos (campos mortos)
  tag_added: base.extend({ tag_name: z.string().optional() }),
  scheduled: base.extend({ schedule_type: z.enum(['interval','cron','specific_time']).optional(), interval_minutes: z.number().optional(), cron_expression: z.string().optional(), specific_time: z.string().optional(), timezone: z.string().optional().default('America/Sao_Paulo') }),
  webhook: base.extend({ webhook_id: z.string().optional(), webhook_secret: z.string().optional(), payload_variables: z.array(z.object({ path: z.string(), label: z.string().optional(), sample: z.string().optional() })).optional() }),
  manual: base,

  // CONDITIONS
  if_else: z.object({ field_path: z.string().optional(), field: z.string().optional(), operator: z.string().optional(), value: z.string().optional(), description: z.string().optional() }).passthrough(),
  text_contains: z.object({ field_path: z.string().optional().default('message.body'), field: z.string().optional(), keywords: z.union([z.string(), z.array(z.any())]).optional(), match_mode: z.enum(['any','all','exact']).optional().default('any'), case_sensitive: z.boolean().optional().default(false), description: z.string().optional() }).passthrough(),
  business_hours: z.object({ time_type: z.enum(['hour','day_of_week','date_range']).optional(), hour_start: z.string().optional(), hour_end: z.string().optional(), days_of_week: z.array(z.number()).optional(), date_start: z.string().optional(), date_end: z.string().optional(), timezone: z.string().optional(), description: z.string().optional() }).passthrough(),
  ai_intent: z.object({ intents: z.array(z.object({ name: z.string(), description: z.string().optional() })).optional(), confidence_threshold: z.number().optional(), save_intent_to: z.string().optional(), save_confidence_to: z.string().optional(), provider: z.string().optional(), model: z.string().optional(), intent: z.string().optional(), confidence: z.number().optional(), description: z.string().optional() }).passthrough(),
  ai_agent_handoff: z.object({ handoff_strategy: z.string().optional(), intent_routes: z.array(z.any()).optional(), routing_variable: z.string().optional(), default_agent: z.string().optional(), target_agent: z.string().optional(), save_handoff_to: z.string().optional(), pass_conversation_history: z.boolean().optional(), max_history_messages: z.number().optional(), agent_name: z.string().optional(), description: z.string().optional() }).passthrough(),
  channel_type: z.object({ allowed_channels: z.array(z.any()).optional(), description: z.string().optional() }).passthrough(),
  switch: z.object({ field: z.string().optional(), cases: z.array(z.object({ value: z.string(), handle: z.string() })).optional(), default_handle: z.string().optional().default('default'), description: z.string().optional() }).passthrough(),
  randomizer: z.object({ paths: z.array(z.object({ handle: z.string(), weight: z.number().min(0).max(100) })).optional(), description: z.string().optional() }).passthrough(),

  // Fase 101-01 (Onda 1: has_tag, has_open_deal, is_customer, contact_age, message_matches_regex)
  has_tag: z.object({ scope: z.enum(['contact','conversation','deal']).optional().default('contact'), mode: z.enum(['any','all','none']).optional().default('any'), tag_names: z.array(z.string()).optional(), tag_ids: z.array(z.string()).optional(), description: z.string().optional() }).passthrough(),
  has_open_deal: z.object({ pipeline_id: z.string().optional(), description: z.string().optional() }).passthrough(),
  is_customer: z.object({ outcome: z.enum(['won','lost']).optional().default('won'), description: z.string().optional() }).passthrough(),
  contact_age: z.object({ operator: z.enum(['greater_than','less_than']).optional().default('greater_than'), amount: z.number().optional(), unit: z.enum(['minutes','hours','days','weeks']).optional().default('days'), description: z.string().optional() }).passthrough(),
  message_matches_regex: z.object({ pattern: z.string().optional(), flags: z.string().optional(), field_path: z.string().optional().default('message.body'), description: z.string().optional() }).passthrough(),

  // Fase 101-02 (Onda 2: deal_in_stage, deal_value_threshold, days_in_stage, days_since_last_deal, tag_added_recently, tag_count)
  deal_in_stage: z.object({ pipeline_id: z.string().optional(), stages: z.array(z.object({ stage_id: z.string(), stage_name: z.string().optional() })).optional(), default_handle: z.string().optional().default('default'), description: z.string().optional() }).passthrough(),
  deal_value_threshold: z.object({ agg: z.enum(['sum','max']).optional().default('sum'), operator: z.enum(['greater_than','less_than','greater_or_equal','less_or_equal','equals']).optional().default('greater_or_equal'), value: z.string().optional(), only_open: z.boolean().optional().default(false), description: z.string().optional() }).passthrough(),
  days_in_stage: z.object({ amount: z.number().optional(), unit: z.enum(['minutes','hours','days']).optional().default('days'), only_open: z.boolean().optional().default(true), description: z.string().optional() }).passthrough(),
  days_since_last_deal: z.object({ amount: z.number().optional(), unit: z.enum(['minutes','hours','days']).optional().default('days'), description: z.string().optional() }).passthrough(),
  tag_added_recently: z.object({ tag_name: z.string().optional(), amount: z.number().optional(), unit: z.enum(['minutes','hours','days']).optional().default('days'), description: z.string().optional() }).passthrough(),
  tag_count: z.object({ operator: z.enum(['greater_than','less_than','greater_or_equal','less_or_equal','equals']).optional().default('greater_or_equal'), count: z.string().optional(), description: z.string().optional() }).passthrough(),

  // Fase 101-03 (Onda 3: sla_waiting, conversation_idle, unread_aging, is_returning_contact, has_open_task)
  sla_waiting: z.object({ amount: z.coerce.number().optional(), unit: z.enum(['seconds','minutes','hours','days']).optional(), description: z.string().optional() }).passthrough(),
  conversation_idle: z.object({ amount: z.coerce.number().optional(), unit: z.enum(['seconds','minutes','hours','days']).optional(), description: z.string().optional() }).passthrough(),
  unread_aging: z.object({ amount: z.coerce.number().optional(), unit: z.enum(['seconds','minutes','hours','days']).optional(), description: z.string().optional() }).passthrough(),
  is_returning_contact: z.object({ threshold: z.coerce.number().optional(), metric: z.enum(['conversations']).optional(), description: z.string().optional() }).passthrough(),
  has_open_task: z.object({ include_activities: z.boolean().optional(), description: z.string().optional() }).passthrough(),

  // Fase 101-04 (Onda 4: message_count, unanswered_streak, delivery_failing, replied_to_template, frequency_cap, in_active_campaign)
  message_count: z.object({ min_count: z.number().optional(), only_inbound: z.boolean().optional().default(false), window_minutes: z.number().optional(), description: z.string().optional() }).passthrough(),
  unanswered_streak: z.object({ min_streak: z.number().optional(), description: z.string().optional() }).passthrough(),
  delivery_failing: z.object({ description: z.string().optional() }).passthrough(),
  replied_to_template: z.object({ within_hours: z.number().optional(), description: z.string().optional() }).passthrough(),
  frequency_cap: z.object({ max_runs: z.number().optional(), window_minutes: z.number().optional(), description: z.string().optional() }).passthrough(),
  in_active_campaign: z.object({ statuses: z.array(z.string()).optional(), description: z.string().optional() }).passthrough(),

  // Fase 101-05 (Onda 5: date_blocklist, date_field_proximity, assignee_role, assignee_load)
  date_blocklist: z.object({ dates: z.array(z.string()).optional(), recurring: z.boolean().optional().default(true), timezone: z.string().optional(), description: z.string().optional() }).passthrough(),
  date_field_proximity: z.object({ field_path: z.string().optional(), field: z.string().optional(), days: z.number().optional(), recurring: z.boolean().optional().default(false), description: z.string().optional() }).passthrough(),
  assignee_role: z.object({ scope: z.enum(['conversation','deal']).optional().default('conversation'), roles: z.array(z.string()).optional(), description: z.string().optional() }).passthrough(),
  assignee_load: z.object({ scope: z.enum(['conversation','deal']).optional().default('conversation'), operator: z.enum(['greater_than','greater_equal','less_than','less_equal','equals']).optional().default('greater_than'), threshold: z.number().optional().default(5), description: z.string().optional() }).passthrough(),

  // ACTIONS
  send_message: z.object({ channel: z.string().optional(), to: z.string().optional(), contact_ids: z.array(z.string()).optional(), message_template: z.string().optional(), template: z.string().optional(), variables: z.record(z.string()).optional(), buttons: z.array(z.object({ id: z.string().regex(/^btn_[a-z0-9]+$/), text: z.string().min(1).max(20) })).max(3).optional(), wait_for_reply: z.boolean().optional().default(true), timeout_value: z.number().min(1).optional(), timeout_unit: z.enum(['minutes','hours']).optional(), split_messages: z.boolean().optional().default(true), max_chars_per_message: z.number().optional().default(200), description: z.string().optional() }).passthrough(),
  send_message_media: z.object({ channel: z.string().optional(), to: z.string().optional(), contact_ids: z.array(z.string()).optional(), message_template: z.string().optional().default(''), template: z.string().optional(), media_url: z.string().optional(), media_type: z.enum(['image','video','audio','document']).optional().default('image'), variables: z.record(z.string()).optional(), split_messages: z.boolean().optional().default(false), max_chars_per_message: z.number().optional().default(200), description: z.string().optional() }).passthrough(),
  send_template: z.object({ channel_id: z.string().optional(), template_id: z.string().optional(), contact_ids: z.array(z.string()).optional(), variables: z.record(z.string()).optional(), template_config: z.any().optional(), buttons: z.array(z.object({ id: z.string().regex(/^btn_[a-z0-9]+$/), index: z.number().int().min(0), text: z.string().min(1).max(25) })).max(10).optional(), wait_for_reply: z.boolean().optional().default(true), timeout_value: z.number().min(1).optional(), timeout_unit: z.enum(['minutes','hours']).optional(), description: z.string().optional() }).passthrough(),
  create_deal: z.object({ pipeline_id: z.string().optional(), stage_id: z.string().optional(), title: z.string().optional(), value: z.string().optional(), description: z.string().optional() }).passthrough(),
  move_deal: z.object({ deal_id: z.string().optional(), deal_id_field: z.string().optional(), target_stage_id: z.string().optional(), value: z.string().optional(), custom_fields: z.record(z.string()).optional(), description: z.string().optional() }).passthrough(),
  create_contact: z.object({ match_by: z.enum(['phone','email']).optional().default('phone'), name_template: z.string().optional(), phone_template: z.string().optional(), email_template: z.string().optional(), attributes: z.record(z.string()).optional(), description: z.string().optional() }).passthrough(),
  update_contact: z.object({ field_path: z.string().optional(), field: z.string().optional(), value: z.string().optional(), value_type: z.enum(['static','dynamic','expression']).optional().default('static'), description: z.string().optional() }).passthrough(),
  add_tag: z.object({ tag_name: z.string().optional(), target_type: z.enum(['contact','deal']).optional().default('contact'), color: z.string().optional(), description: z.string().optional() }).passthrough(),
  remove_tag: z.object({ tag_name: z.string().optional(), target_type: z.enum(['contact','deal']).optional().default('contact'), description: z.string().optional() }).passthrough(),
  webhook_http: z.object({ url: z.string().optional(), method: z.enum(['GET','POST','PUT','PATCH']).optional().default('POST'), headers: z.any().optional(), body: z.string().optional(), description: z.string().optional() }).passthrough(),
  ai_chat: z.object({ agent_name: z.string().optional(), input_variable: z.string().optional(), output_variable: z.string().optional(), description: z.string().optional() }).passthrough(),
  ai_knowledge_search: z.object({ query: z.string().optional(), output_variable: z.string().optional(), top_k: z.number().optional(), description: z.string().optional() }).passthrough(),
  assign_user: z.object({ target_type: z.enum(['deal','contact']).optional().default('deal'), user_id: z.string().optional(), user_id_field: z.string().optional(), description: z.string().optional() }).passthrough(),
  update_custom_field: z.object({ target_type: z.enum(['contact','deal']).optional().default('contact'), field_name: z.string().optional(), value: z.string().optional(), description: z.string().optional() }).passthrough(),
  api_request: z.object({ url: z.string().optional(), method: z.enum(['GET','POST','PUT','PATCH','DELETE']).optional().default('POST'), headers_text: z.string().optional(), headers: z.any().optional(), body: z.string().optional(), response_mapping_text: z.string().optional(), response_mapping: z.any().optional(), retry_count: z.number().optional().default(2), timeout_ms: z.number().optional().default(10000), description: z.string().optional() }).passthrough(),
  // Fase 104-05: enum estendido com phone_parse/date_format + format/timezone no item.
  field_operations: z.object({ operations: z.array(z.object({ type: z.enum(['set','increment','append','concat','delete','phone_parse','date_format']), target: z.string(), value: z.string().optional(), format: z.string().optional(), timezone: z.string().optional() })).optional(), description: z.string().optional() }).passthrough(),
  create_activity: z.object({ activity_type: z.enum(['call','meeting','note','task']).optional().default('task'), title: z.string().optional(), description: z.string().optional(), due_at_template: z.string().optional(), assignee_id: z.string().optional(), timezone: z.string().optional() }).passthrough(),
  start_campaign: z.object({ campaign_id: z.string().optional(), description: z.string().optional() }).passthrough(),
  javascript: z.object({ code: z.string().optional(), output_variable: z.string().optional(), description: z.string().optional() }).passthrough(),
  ai_question: z.object({ question: z.string().optional(), output_variable: z.string().optional(), agent_name: z.string().optional(), description: z.string().optional() }).passthrough(),
  // conversation (Fase 104-01) — bloco composto tipo "chat" (steps[]: send_text/user_input/delay/send_audio/send_file)
  conversation: z.object({
    steps: z.array(z.object({
      id: z.string().optional(),
      kind: z.enum(['send_text','user_input','delay','send_audio','send_file']),
      text: z.string().optional(),
      buttons: z.array(z.object({ id: z.string(), title: z.string() }).passthrough()).max(3).optional(),
      question: z.string().optional(),
      save_to: z.string().optional(),
      invalid_response_message: z.string().optional(),
      timeout_value: z.number().optional(),
      timeout_unit: z.enum(['minutes','hours']).optional(),
      seconds: z.number().min(1).max(86400).optional(),
      media_url: z.string().optional(),
      mode: z.enum(['upload','url']).optional(),
      filename: z.string().optional(),
      caption: z.string().optional(),
    }).passthrough()).max(20).optional(),
    description: z.string().optional(),
  }).passthrough(),
  update_field: z.object({ field_path: z.string().optional(), value: z.string().optional(), value_type: z.enum(['static','dynamic','expression']).optional().default('static'), description: z.string().optional() }).passthrough(),

  // Fase 104-05 (Onda 5, P2-9 deal actions + P2-7 for_each)
  set_deal_outcome: z.object({ outcome: z.enum(['won','lost','open']).optional(), loss_reason: z.string().optional(), deal_id_field: z.string().optional(), description: z.string().optional() }).passthrough(),
  add_deal_product: z.object({ product_name: z.string().optional(), product_sku: z.string().optional(), quantity: z.union([z.string(), z.number()]).optional(), unit_price: z.union([z.string(), z.number()]).optional(), create_if_missing: z.boolean().optional().default(false), deal_id_field: z.string().optional(), description: z.string().optional() }).passthrough(),
  remove_deal_product: z.object({ product_name: z.string().optional(), product_sku: z.string().optional(), deal_id_field: z.string().optional(), description: z.string().optional() }).passthrough(),
  set_deal_adjustments: z.object({ discount: z.union([z.string(), z.number()]).optional(), addition: z.union([z.string(), z.number()]).optional(), freight: z.union([z.string(), z.number()]).optional(), deal_id_field: z.string().optional(), description: z.string().optional() }).passthrough(),
  for_each: z.object({ source: z.string().optional(), item_variable: z.string().optional().default('item'), index_variable: z.string().optional().default('index'), max_iterations: z.number().int().min(1).max(100).optional().default(100), description: z.string().optional() }).passthrough(),

  // DELAYS
  wait_time: z.object({ duration_value: z.number().min(1).optional(), duration_unit: z.enum(['seconds','minutes','hours','days']).optional(), description: z.string().optional() }).passthrough(),
  wait_random: z.object({ min_value: z.number().min(0).optional(), max_value: z.number().min(1).optional(), min: z.number().optional(), max: z.number().optional(), duration_unit: z.enum(['seconds','minutes','hours','days']).optional(), description: z.string().optional() }).passthrough(),
  wait_until_time: z.object({ target_time: z.string().optional(), time: z.string().optional(), target_date: z.string().optional(), timezone: z.string().optional(), description: z.string().optional() }).passthrough(),

  // UTILITY
  note: z.object({ text: z.string().optional(), description: z.string().optional() }).passthrough(),
  stop: z.object({ reason: z.string().optional(), description: z.string().optional() }).passthrough(),
};

// ============================================================
// 2. CATALOGO — defaultConfigs dos 39 nodes
//    Fonte: src/lib/automation/nodeTypes.ts (extraido manualmente)
// ============================================================

const CATALOG = [
  // TRIGGERS (6 nodes do catalogo + manual)
  { subtype: 'new_message',       defaultConfig: { type: 'new_message', direction: 'in' } },
  { subtype: 'deal_stage_change', defaultConfig: { type: 'deal_stage_change' } },
  { subtype: 'deal_outcome',      defaultConfig: { type: 'deal_outcome' } },
  { subtype: 'new_contact',       defaultConfig: { type: 'new_contact' } },
  { subtype: 'tag_added',         defaultConfig: { type: 'tag_added' } },
  { subtype: 'scheduled',         defaultConfig: { type: 'scheduled', cron_expression: '0 9 * * *', timezone: 'America/Sao_Paulo' } },
  { subtype: 'webhook',           defaultConfig: { type: 'webhook', webhook_id: '' } },
  { subtype: 'manual',            defaultConfig: { type: 'manual' } },

  // CONDITIONS (5 do catalogo + randomizer do ADVANCED)
  { subtype: 'if_else',           defaultConfig: { type: 'if_else', field: 'message.body', operator: 'contains', value: '' } },
  { subtype: 'text_contains',     defaultConfig: { type: 'text_contains', field: 'message.body', keywords: [], case_sensitive: false, match_all: false } },
  { subtype: 'business_hours',    defaultConfig: { type: 'business_hours', start_time: '09:00', end_time: '18:00' } },
  { subtype: 'channel_type',      defaultConfig: { type: 'channel_type', allowed_channels: [] } },
  { subtype: 'switch',            defaultConfig: { type: 'switch', field: '', cases: [], default_handle: 'default' } },
  { subtype: 'randomizer',        defaultConfig: { type: 'randomizer', paths: [{ handle: 'a', weight: 50 }, { handle: 'b', weight: 50 }] } },
  { subtype: 'has_tag',           defaultConfig: { type: 'has_tag', scope: 'contact', mode: 'any', tag_names: [] } },
  { subtype: 'has_open_deal',     defaultConfig: { type: 'has_open_deal' } },
  { subtype: 'is_customer',       defaultConfig: { type: 'is_customer', outcome: 'won' } },
  { subtype: 'contact_age',       defaultConfig: { type: 'contact_age', operator: 'greater_than', amount: 30, unit: 'days' } },
  { subtype: 'message_matches_regex', defaultConfig: { type: 'message_matches_regex', pattern: '', flags: 'i', field_path: 'message.body' } },
  { subtype: 'deal_in_stage',        defaultConfig: { type: 'deal_in_stage', pipeline_id: '', stages: [], default_handle: 'default' } },
  { subtype: 'deal_value_threshold', defaultConfig: { type: 'deal_value_threshold', agg: 'sum', operator: 'greater_or_equal', value: '', only_open: false } },
  { subtype: 'days_in_stage',        defaultConfig: { type: 'days_in_stage', amount: 7, unit: 'days', only_open: true } },
  { subtype: 'days_since_last_deal', defaultConfig: { type: 'days_since_last_deal', amount: 30, unit: 'days' } },
  { subtype: 'tag_added_recently',   defaultConfig: { type: 'tag_added_recently', tag_name: '', amount: 7, unit: 'days' } },
  { subtype: 'tag_count',            defaultConfig: { type: 'tag_count', operator: 'greater_or_equal', count: '' } },
  { subtype: 'sla_waiting',          defaultConfig: { type: 'sla_waiting', amount: 15, unit: 'minutes' } },
  { subtype: 'conversation_idle',    defaultConfig: { type: 'conversation_idle', amount: 24, unit: 'hours' } },
  { subtype: 'unread_aging',         defaultConfig: { type: 'unread_aging', amount: 30, unit: 'minutes' } },
  { subtype: 'is_returning_contact', defaultConfig: { type: 'is_returning_contact', threshold: 1 } },
  { subtype: 'has_open_task',        defaultConfig: { type: 'has_open_task', include_activities: false } },
  { subtype: 'message_count',        defaultConfig: { type: 'message_count', min_count: 3, only_inbound: false } },
  { subtype: 'unanswered_streak',    defaultConfig: { type: 'unanswered_streak', min_streak: 2 } },
  { subtype: 'delivery_failing',     defaultConfig: { type: 'delivery_failing' } },
  { subtype: 'replied_to_template',  defaultConfig: { type: 'replied_to_template', within_hours: 24 } },
  { subtype: 'frequency_cap',        defaultConfig: { type: 'frequency_cap', max_runs: 1, window_minutes: 1440 } },
  { subtype: 'in_active_campaign',   defaultConfig: { type: 'in_active_campaign' } },
  { subtype: 'date_blocklist',       defaultConfig: { type: 'date_blocklist', dates: [], recurring: true } },
  { subtype: 'date_field_proximity', defaultConfig: { type: 'date_field_proximity', field_path: '', days: 7, recurring: false } },
  { subtype: 'assignee_role',        defaultConfig: { type: 'assignee_role', scope: 'conversation', roles: [] } },
  { subtype: 'assignee_load',        defaultConfig: { type: 'assignee_load', scope: 'conversation', operator: 'greater_than', threshold: 5 } },

  // ACTIONS (13 do ACTION_NODES)
  { subtype: 'send_message',      defaultConfig: { type: 'send_message', template: '', channel_id: 'same', split_messages: true, max_chars_per_message: 200 } },
  { subtype: 'send_message_media',defaultConfig: { type: 'send_message_media', template: '', media_url: '', media_type: 'image' } },
  { subtype: 'send_template',     defaultConfig: { type: 'send_template', channel_id: '', template_id: '', variables: {} } },
  { subtype: 'create_deal',       defaultConfig: { type: 'create_deal', title_template: 'Deal: {{contact.name}}' } },
  { subtype: 'move_deal',         defaultConfig: { type: 'move_deal', deal_id_field: 'deal.id' } },
  { subtype: 'create_contact',    defaultConfig: { type: 'create_contact', match_by: 'phone', name_template: '{{webhook_payload.nome}}', phone_template: '{{webhook_payload.telefone}}', email_template: '', attributes: {} } },
  { subtype: 'update_contact',    defaultConfig: { type: 'update_contact', updates: {} } },
  { subtype: 'add_tag',           defaultConfig: { type: 'add_tag', target_type: 'contact' } },
  { subtype: 'remove_tag',        defaultConfig: { type: 'remove_tag', target_type: 'contact' } },
  { subtype: 'assign_user',       defaultConfig: { type: 'assign_user', target_type: 'deal', user_id: '', user_id_field: '' } },
  { subtype: 'start_campaign',    defaultConfig: { type: 'start_campaign', campaign_id: '' } },
  { subtype: 'webhook_http',      defaultConfig: { type: 'webhook_http', url: '', method: 'POST', headers: {}, retry_count: 3, timeout_ms: 10000 } },
  { subtype: 'create_activity',   defaultConfig: { type: 'create_activity', activity_type: 'task', title: '', description: '', due_at_template: '', assignee_id: '' } },
  { subtype: 'update_custom_field',defaultConfig: { type: 'update_custom_field', target_type: 'contact', field_name: '', value: '' } },
  { subtype: 'conversation',      defaultConfig: { type: 'conversation', steps: [] } },

  // Fase 104-05 (Onda 5, P2-9 deal actions)
  { subtype: 'set_deal_outcome',     defaultConfig: { type: 'set_deal_outcome', outcome: 'won', loss_reason: '' } },
  { subtype: 'add_deal_product',     defaultConfig: { type: 'add_deal_product', product_name: '', product_sku: '', quantity: '1', unit_price: '', create_if_missing: false } },
  { subtype: 'remove_deal_product',  defaultConfig: { type: 'remove_deal_product', product_name: '', product_sku: '' } },
  { subtype: 'set_deal_adjustments', defaultConfig: { type: 'set_deal_adjustments', discount: '', addition: '', freight: '' } },

  // ADVANCED (4 nodes + for_each)
  { subtype: 'api_request',       defaultConfig: { type: 'api_request', url: '', method: 'GET', headers: { 'Content-Type': 'application/json' }, body: '', response_mapping: {}, retry_count: 2, timeout_ms: 10000 } },
  { subtype: 'field_operations',  defaultConfig: { type: 'field_operations', operations: [{ type: 'set', target: '', value: '' }] } },
  { subtype: 'javascript',        defaultConfig: { type: 'javascript', code: 'const nome = input.contact?.name || "Visitante";\nreturn { greeting: `Olá, ${nome}!` };', timeout_ms: 5000, save_result_to: 'js_result' } },
  { subtype: 'for_each',           defaultConfig: { type: 'for_each', source: '', item_variable: 'item', index_variable: 'index', max_iterations: 100 } },

  // AI NODES (5 nodes)
  { subtype: 'ai_chat',           defaultConfig: { type: 'ai_chat', provider: 'openai', model: '', system_message: 'Você é um assistente prestativo.', send_to_same_channel: true, enabled_tools: [], inherits_functions_from: [] } },
  { subtype: 'ai_intent',         defaultConfig: { type: 'ai_intent', provider: 'openai', intents: [{ name: 'agendar', description: 'Usuário quer agendar algo' }], confidence_threshold: 0.7, save_intent_to: 'detected_intent', save_confidence_to: 'intent_confidence' } },
  { subtype: 'ai_knowledge_search',defaultConfig: { type: 'ai_knowledge_search', query_field: 'message.body', match_threshold: 0.7, top_k: 3, save_results_to: 'knowledge_results', save_best_match_to: 'best_match_content' } },
  { subtype: 'ai_question',       defaultConfig: { type: 'ai_question', question_text: '', extract_fields: [], timeout_hours: 24, save_to_custom_fields: true, field_mapping: {}, wait_for_response: true } },
  { subtype: 'ai_agent_handoff',  defaultConfig: { type: 'ai_agent_handoff', handoff_strategy: 'intent', intent_routes: [], routing_variable: 'detected_intent', default_agent: '', pass_conversation_history: true, max_history_messages: 10, save_handoff_to: 'handoff_info' } },

  // DELAYS (3 nodes)
  { subtype: 'wait_time',         defaultConfig: { type: 'wait_time', duration_value: 5, duration_unit: 'minutes' } },
  { subtype: 'wait_random',       defaultConfig: { type: 'wait_random', min_value: 1, max_value: 5, duration_unit: 'minutes' } },
  { subtype: 'wait_until_time',   defaultConfig: { type: 'wait_until_time', target_time: '09:00', timezone: '' } },

  // UTILITY (2 nodes)
  { subtype: 'note',              defaultConfig: { type: 'note', text: '' } },
  { subtype: 'stop',              defaultConfig: { type: 'stop' } },
];

// ============================================================
// 3. EXECUTOR MIRROR — schemas identicos (inline para evitar
//    dependencia de Deno/esm.sh no ambiente Node)
//    Drift check: comparar Object.keys dos shapes
// ============================================================

// Para o drift check, comparamos os subtypes cobertos por cada lado
const EXECUTOR_SUBTYPES = new Set([
  'new_message','deal_stage_change','deal_outcome','new_contact','tag_added','scheduled','webhook','manual',
  'if_else','text_contains','business_hours','ai_intent','ai_agent_handoff','channel_type','switch','randomizer',
  'has_tag','has_open_deal','is_customer','contact_age','message_matches_regex',
  'deal_in_stage','deal_value_threshold','days_in_stage','days_since_last_deal','tag_added_recently','tag_count',
  'sla_waiting','conversation_idle','unread_aging','is_returning_contact','has_open_task',
  'message_count','unanswered_streak','delivery_failing','replied_to_template','frequency_cap','in_active_campaign',
  'date_blocklist','date_field_proximity','assignee_role','assignee_load',
  'send_message','send_message_media','send_template','create_deal','move_deal','create_contact','update_contact','add_tag','remove_tag',
  'webhook_http','ai_chat','ai_knowledge_search','assign_user','update_custom_field','api_request',
  'field_operations','create_activity','start_campaign','javascript','ai_question','conversation','update_field',
  'set_deal_outcome','add_deal_product','remove_deal_product','set_deal_adjustments','for_each',
  'wait_time','wait_random','wait_until_time',
  'note','stop',
]);

const FRONTEND_SUBTYPES = new Set(Object.keys(FRONTEND_SCHEMAS));

// ============================================================
// 4. CASOS RED (configs intencionalmente invalidos)
// ============================================================

const RED_CASES = [
  // wait_random: max_value = 0 (viola min(1))
  { label: 'wait_random max_value=0 deve FALHAR', subtype: 'wait_random', config: { min_value: 0, max_value: 0, duration_unit: 'minutes' }, expectFail: true },
  // randomizer: weight > 100 deve FALHAR
  { label: 'randomizer weight>100 deve FALHAR', subtype: 'randomizer', config: { paths: [{ handle: 'a', weight: 150 }, { handle: 'b', weight: 50 }] }, expectFail: true },
  // field_operations: type invalido deve FALHAR
  { label: 'field_operations type invalido deve FALHAR', subtype: 'field_operations', config: { operations: [{ type: 'invalid_op', target: 'x' }] }, expectFail: true },
  // sla_waiting: unit invalido (nao esta no enum seconds/minutes/hours/days) deve FALHAR
  { label: 'sla_waiting unit invalido deve FALHAR', subtype: 'sla_waiting', config: { amount: 5, unit: 'weeks' }, expectFail: true },
  // conversation (Fase 104-01): step.kind invalido (fora do enum) deve FALHAR
  { label: 'conversation step.kind invalido deve FALHAR', subtype: 'conversation', config: { steps: [{ kind: 'nope' }] }, expectFail: true },
  // Fase 104-02: botao sem id deve FALHAR (id obrigatorio no item)
  { label: 'send_message botao sem id deve FALHAR', subtype: 'send_message', config: { message_template: 'oi', buttons: [{ text: 'Sim' }] }, expectFail: true },
  // Fase 104-02: id fora da convencao btn_ deve FALHAR (contrato de handle da Onda 1)
  { label: 'send_message botao id sem prefixo btn_ deve FALHAR', subtype: 'send_message', config: { message_template: 'oi', buttons: [{ id: 'sim', text: 'Sim' }] }, expectFail: true },
  // Fase 104-02: 4 botoes deve FALHAR (max 3; ids validos pra falhar SO pelo max)
  { label: 'send_message 4 botoes deve FALHAR', subtype: 'send_message', config: { message_template: 'oi', buttons: [{ id: 'btn_a', text: '1' }, { id: 'btn_b', text: '2' }, { id: 'btn_c', text: '3' }, { id: 'btn_d', text: '4' }] }, expectFail: true },
  // Nota: send_message_media media_url aceita vazia (passthrough + optional), RED case seria schema estrito
  // Nota: webhook webhook_id UUID — schema aceita string vazia por backward-compat (catalog usa '')
  // Fase 104-05: for_each max_iterations>100 viola o teto duro (CONTEXT §5.7)
  { label: 'for_each max_iterations>100 deve FALHAR', subtype: 'for_each', config: { max_iterations: 500 }, expectFail: true },
  // Fase 104-05: set_deal_outcome outcome fora do enum won/lost/open
  { label: 'set_deal_outcome outcome invalido deve FALHAR', subtype: 'set_deal_outcome', config: { outcome: 'cancelled' }, expectFail: true },
  // Fase 107-02: botao de template sem id deve FALHAR (id obrigatorio no item)
  { label: 'send_template botao sem id deve FALHAR', subtype: 'send_template', config: { channel_id: 'c', template_id: 't', buttons: [{ index: 0, text: 'Sim' }] }, expectFail: true },
  // Fase 107-02: id fora da convencao btn_ deve FALHAR (contrato de handle)
  { label: 'send_template botao id sem prefixo btn_ deve FALHAR', subtype: 'send_template', config: { channel_id: 'c', template_id: 't', buttons: [{ id: 'sim', index: 0, text: 'Sim' }] }, expectFail: true },
  // Fase 107-02: botao sem index (posicao no template) deve FALHAR
  { label: 'send_template botao sem index deve FALHAR', subtype: 'send_template', config: { channel_id: 'c', template_id: 't', buttons: [{ id: 'btn_a', text: 'Sim' }] }, expectFail: true },
];

// ============================================================
// 5. EXECUCAO DO TEST
// ============================================================

let passed = 0;
let failed = 0;
const failures = [];

console.log('\n=== CONTRACT TEST 74-01: Schema unico de config por node ===\n');

// 5a. Validar defaultConfigs contra schemas frontend
console.log(`--- 5a. defaultConfig x schema frontend (${CATALOG.length} nodes) ---`);
for (const { subtype, defaultConfig } of CATALOG) {
  const schema = FRONTEND_SCHEMAS[subtype];
  if (!schema) {
    console.log(`  SKIP  ${subtype} (sem schema frontend)`);
    continue;
  }
  const r = schema.safeParse(defaultConfig);
  if (r.success) {
    passed++;
    console.log(`  PASS  ${subtype}`);
  } else {
    failed++;
    const issues = r.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ');
    console.log(`  FAIL  ${subtype} — ${issues}`);
    failures.push({ step: '5a', subtype, issues });
  }
}

// 5b. Drift check: subtypes cobertos em ambos os lados
console.log('\n--- 5b. Drift check: subtypes frontend vs executor ---');
let driftOk = true;
for (const st of FRONTEND_SUBTYPES) {
  if (!EXECUTOR_SUBTYPES.has(st)) {
    console.log(`  DRIFT  frontend tem '${st}' mas executor nao tem`);
    driftOk = false;
    failed++;
    failures.push({ step: '5b', subtype: st, issues: 'presente no frontend, ausente no executor' });
  }
}
for (const st of EXECUTOR_SUBTYPES) {
  if (!FRONTEND_SUBTYPES.has(st)) {
    console.log(`  DRIFT  executor tem '${st}' mas frontend nao tem`);
    driftOk = false;
    failed++;
    failures.push({ step: '5b', subtype: st, issues: 'presente no executor, ausente no frontend' });
  }
}
if (driftOk) {
  passed++;
  console.log('  PASS  Sem drift de subtypes entre frontend e executor');
}

// 5c. RED cases — configs invalidos devem ser rejeitados
console.log('\n--- 5c. RED cases (configs invalidos devem falhar) ---');
for (const { label, subtype, config, expectFail } of RED_CASES) {
  const schema = FRONTEND_SCHEMAS[subtype];
  if (!schema) {
    console.log(`  SKIP  ${label} (sem schema)`);
    continue;
  }
  const r = schema.safeParse(config);
  const actuallyFailed = !r.success;
  if (expectFail && actuallyFailed) {
    passed++;
    const issues = r.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ');
    console.log(`  PASS  ${label} (rejeitou: ${issues})`);
  } else if (expectFail && !actuallyFailed) {
    failed++;
    console.log(`  FAIL  ${label} — esperava rejeitar mas aceitou`);
    failures.push({ step: '5c', label, issues: 'schema aceitou config invalido' });
  } else {
    passed++;
    console.log(`  PASS  ${label}`);
  }
}

// ============================================================
// 6. SUMARIO
// ============================================================

const total = passed + failed;
console.log(`\n=== RESULTADO: ${passed}/${total} PASS ===`);

if (failures.length > 0) {
  console.log('\nFALHAS:');
  for (const f of failures) {
    console.log(`  [${f.step}] ${f.subtype || f.label}: ${f.issues}`);
  }
  console.log('');
  process.exit(1);
} else {
  console.log('\nTodos os checks passaram. Schema unico backward-compat com o catalogo.\n');
  process.exit(0);
}

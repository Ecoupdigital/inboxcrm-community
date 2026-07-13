import { z } from 'zod';

// FONTE UNICA: schemas de conditions — espelhado em supabase/functions/automation-executor/_schemas.ts
// Mudou aqui? Mude la tambem. Contract test 74-01 falha se divergirem.

// if_else: aceita field_path (novo) e field (alias legado)
const ifElseSchema = z
  .object({
    field_path: z.string().optional(),
    field: z.string().optional(), // alias legado — executor: config.field || config.field_path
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
  .passthrough();

// text_contains: field_path (novo) e field (alias legado); keywords string ou array (executor normaliza)
const textContainsSchema = z
  .object({
    field_path: z.string().optional().default('message.body'),
    field: z.string().optional(), // alias legado
    keywords: z.union([z.string(), z.array(z.string())]).optional(),
    match_mode: z.enum(['any', 'all', 'exact']).optional().default('any'),
    case_sensitive: z.boolean().optional().default(false),
    description: z.string().optional(),
  })
  .passthrough();

// business_hours: timezone opcional (executor faz fallback para org timezone)
const businessHoursSchema = z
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
  .passthrough();

// ai_intent — Fase 85 Onda 7: campos reais do AIConfigForm/executor (antes intent/confidence fantasmas)
const aiIntentSchema = z
  .object({
    intents: z.array(z.object({ name: z.string(), description: z.string().optional() })).optional(),
    confidence_threshold: z.number().optional(),
    save_intent_to: z.string().optional(),
    save_confidence_to: z.string().optional(),
    provider: z.string().optional(),
    model: z.string().optional(),
    // aliases legados
    intent: z.string().optional(),
    confidence: z.number().optional(),
    description: z.string().optional(),
  })
  .passthrough();

// ai_agent_handoff — Fase 85 Onda 7: campos reais (antes só agent_name fantasma)
const aiAgentHandoffSchema = z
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
  .passthrough();

// channel_type: allowed_channels array
const channelTypeSchema = z
  .object({
    allowed_channels: z.array(z.string()).optional(),
    description: z.string().optional(),
  })
  .passthrough();

// switch: field + cases + default_handle
const switchSchema = z
  .object({
    field: z.string().optional(),
    cases: z
      .array(
        z.object({
          value: z.string(),
          handle: z.string(),
        })
      )
      .optional(),
    default_handle: z.string().optional().default('default'),
    description: z.string().optional(),
  })
  .passthrough();

// randomizer: paths com handle + weight
const randomizerSchema = z
  .object({
    paths: z
      .array(
        z.object({
          handle: z.string(),
          weight: z.number().min(0).max(100),
        })
      )
      .optional(),
    description: z.string().optional(),
  })
  .passthrough();

// has_tag — Fase 101-01 (#1): tag do contato/conversa/deal, modos any/all/none.
// Absorve DUPLICATE_OF_SEED (has_tags_multi, has_tag_name_pattern, conversation_has_tag).
const hasTagSchema = z
  .object({
    scope: z.enum(['contact', 'conversation', 'deal']).optional().default('contact'),
    mode: z.enum(['any', 'all', 'none']).optional().default('any'),
    tag_names: z.array(z.string()).optional(),
    tag_ids: z.array(z.string()).optional(),
    description: z.string().optional(),
  })
  .passthrough();

// has_open_deal — Fase 101-01 (#4): contato tem deal com outcome='open'.
const hasOpenDealSchema = z
  .object({
    pipeline_id: z.string().optional(),
    description: z.string().optional(),
  })
  .passthrough();

// is_customer — Fase 101-01 (#5): contato tem deal com outcome won/lost (via deals.outcome).
const isCustomerSchema = z
  .object({
    outcome: z.enum(['won', 'lost']).optional().default('won'),
    description: z.string().optional(),
  })
  .passthrough();

// contact_age — Fase 101-01 (#20): now() - contact.created_at </> N (só math, sem SELECT).
const contactAgeSchema = z
  .object({
    operator: z.enum(['greater_than', 'less_than']).optional().default('greater_than'),
    amount: z.number().optional(),
    unit: z.enum(['minutes', 'hours', 'days', 'weeks']).optional().default('days'),
    description: z.string().optional(),
  })
  .passthrough();

// message_matches_regex — Fase 101-01 (#17): message.body casa regex (guard ReDoS no executor).
const messageMatchesRegexSchema = z
  .object({
    pattern: z.string().optional(),
    flags: z.string().optional(),
    field_path: z.string().optional().default('message.body'),
    description: z.string().optional(),
  })
  .passthrough();

// deal_in_stage — Fase 101-02 (#6): deal do contato está em uma das etapas selecionadas.
// Multi-branch: branch = stage_id (ou default_handle).
const dealInStageSchema = z
  .object({
    pipeline_id: z.string().optional(),
    stages: z
      .array(
        z.object({
          stage_id: z.string(),
          stage_name: z.string().optional(),
        })
      )
      .optional(),
    default_handle: z.string().optional().default('default'),
    description: z.string().optional(),
  })
  .passthrough();

// deal_value_threshold — Fase 101-02 (#7): SUM/MAX de deals.value </>/>= limite.
const dealValueThresholdSchema = z
  .object({
    agg: z.enum(['sum', 'max']).optional().default('sum'),
    operator: z.enum(['greater_than', 'less_than', 'greater_or_equal', 'less_or_equal', 'equals']).optional().default('greater_or_equal'),
    value: z.string().optional(),
    only_open: z.boolean().optional().default(false),
    description: z.string().optional(),
  })
  .passthrough();

// days_in_stage — Fase 101-02 (#8): deal parado no estágio há > N (deals.updated_at).
const daysInStageSchema = z
  .object({
    amount: z.number().optional(),
    unit: z.enum(['minutes', 'hours', 'days']).optional().default('days'),
    only_open: z.boolean().optional().default(true),
    description: z.string().optional(),
  })
  .passthrough();

// days_since_last_deal — Fase 101-02 (#9): now() - MAX(deals.created_at) > N.
const daysSinceLastDealSchema = z
  .object({
    amount: z.number().optional(),
    unit: z.enum(['minutes', 'hours', 'days']).optional().default('days'),
    description: z.string().optional(),
  })
  .passthrough();

// tag_added_recently — Fase 101-02 (#2): contato ganhou tag X nos últimos N dias (contact_tags.added_at).
const tagAddedRecentlySchema = z
  .object({
    tag_name: z.string().optional(),
    amount: z.number().optional(),
    unit: z.enum(['minutes', 'hours', 'days']).optional().default('days'),
    description: z.string().optional(),
  })
  .passthrough();

// tag_count — Fase 101-02 (#3): COUNT de tags do contato </>/>= N.
const tagCountSchema = z
  .object({
    operator: z.enum(['greater_than', 'less_than', 'greater_or_equal', 'less_or_equal', 'equals']).optional().default('greater_or_equal'),
    count: z.string().optional(),
    description: z.string().optional(),
  })
  .passthrough();

// Fase 101-03: Conversa/SLA/Inbox. Shape de tempo compartilhado entre sla_waiting/
// conversation_idle/unread_aging — z.coerce pois o input numerico pode chegar como string.
const timeThresholdShape = {
  amount: z.coerce.number().optional(),
  unit: z.enum(['seconds', 'minutes', 'hours', 'days']).optional(),
  description: z.string().optional(),
};

// sla_waiting — Fase 101-03 (#11): first_reply_at nulo + waiting_since excede o limite.
const slaWaitingSchema = z.object(timeThresholdShape).passthrough();

// conversation_idle — Fase 101-03 (#12): now() - last_message_at > limite.
const conversationIdleSchema = z.object(timeThresholdShape).passthrough();

// unread_aging — Fase 101-03 (#13): is_read=false (ou unread_count>0) há > limite.
const unreadAgingSchema = z.object(timeThresholdShape).passthrough();

// is_returning_contact — Fase 101-03 (#10): COUNT de conversas do contato > threshold.
const isReturningContactSchema = z
  .object({
    threshold: z.coerce.number().optional(),
    metric: z.enum(['conversations']).optional(),
    description: z.string().optional(),
  })
  .passthrough();

// has_open_task — Fase 101-03 (#14): tasks_crmecoup (+ crm_activities_crmecoup opcional) pendentes.
const hasOpenTaskSchema = z
  .object({
    include_activities: z.boolean().optional(),
    description: z.string().optional(),
  })
  .passthrough();

// Fase 101-04: Mensagem/Entrega + anti-spam (#15/#16/#18/#19/#21/#26).
const messageCountSchema = z
  .object({
    min_count: z.number().optional(),
    only_inbound: z.boolean().optional().default(false),
    window_minutes: z.number().optional(),
    description: z.string().optional(),
  })
  .passthrough();

const unansweredStreakSchema = z
  .object({
    min_streak: z.number().optional(),
    description: z.string().optional(),
  })
  .passthrough();

const deliveryFailingSchema = z
  .object({
    description: z.string().optional(),
  })
  .passthrough();

const repliedToTemplateSchema = z
  .object({
    within_hours: z.number().optional(),
    description: z.string().optional(),
  })
  .passthrough();

const frequencyCapSchema = z
  .object({
    max_runs: z.number().optional(),
    window_minutes: z.number().optional(),
    description: z.string().optional(),
  })
  .passthrough();

const inActiveCampaignSchema = z
  .object({
    statuses: z.array(z.string()).optional(),
    description: z.string().optional(),
  })
  .passthrough();

// date_blocklist — Fase 101-05 (#22): hoje casa lista de datas/feriados (timezone da org).
const dateBlocklistSchema = z
  .object({
    dates: z.array(z.string()).optional(),
    recurring: z.boolean().optional().default(true),
    timezone: z.string().optional(),
    description: z.string().optional(),
  })
  .passthrough();

// date_field_proximity — Fase 101-05 (#23): data em contact.attributes.<campo> a +/-N dias de hoje.
const dateFieldProximitySchema = z
  .object({
    field_path: z.string().optional(),
    field: z.string().optional(),
    days: z.number().optional(),
    recurring: z.boolean().optional().default(false),
    description: z.string().optional(),
  })
  .passthrough();

// assignee_role — Fase 101-05 (#24): role do responsavel (conversation/deal) pertence a roles-alvo.
const assigneeRoleSchema = z
  .object({
    scope: z.enum(['conversation', 'deal']).optional().default('conversation'),
    roles: z.array(z.string()).optional(),
    description: z.string().optional(),
  })
  .passthrough();

// assignee_load — Fase 101-05 (#25): COUNT de conversas abertas do responsavel vs limite.
const assigneeLoadSchema = z
  .object({
    scope: z.enum(['conversation', 'deal']).optional().default('conversation'),
    operator: z.enum(['greater_than', 'greater_equal', 'less_than', 'less_equal', 'equals']).optional().default('greater_than'),
    threshold: z.number().optional().default(5),
    description: z.string().optional(),
  })
  .passthrough();

export const conditionSchemas: Record<string, z.ZodTypeAny> = {
  if_else: ifElseSchema,
  text_contains: textContainsSchema,
  business_hours: businessHoursSchema,
  ai_intent: aiIntentSchema,
  ai_agent_handoff: aiAgentHandoffSchema,
  channel_type: channelTypeSchema,
  switch: switchSchema,
  randomizer: randomizerSchema,
  has_tag: hasTagSchema,
  has_open_deal: hasOpenDealSchema,
  is_customer: isCustomerSchema,
  contact_age: contactAgeSchema,
  message_matches_regex: messageMatchesRegexSchema,
  deal_in_stage: dealInStageSchema,
  deal_value_threshold: dealValueThresholdSchema,
  days_in_stage: daysInStageSchema,
  days_since_last_deal: daysSinceLastDealSchema,
  tag_added_recently: tagAddedRecentlySchema,
  tag_count: tagCountSchema,
  sla_waiting: slaWaitingSchema,
  conversation_idle: conversationIdleSchema,
  unread_aging: unreadAgingSchema,
  is_returning_contact: isReturningContactSchema,
  has_open_task: hasOpenTaskSchema,
  message_count: messageCountSchema,
  unanswered_streak: unansweredStreakSchema,
  delivery_failing: deliveryFailingSchema,
  replied_to_template: repliedToTemplateSchema,
  frequency_cap: frequencyCapSchema,
  in_active_campaign: inActiveCampaignSchema,
  date_blocklist: dateBlocklistSchema,
  date_field_proximity: dateFieldProximitySchema,
  assignee_role: assigneeRoleSchema,
  assignee_load: assigneeLoadSchema,
};

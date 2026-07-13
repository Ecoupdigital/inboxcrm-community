import { z } from 'zod';

// FONTE UNICA: schemas de actions — espelhado em supabase/functions/automation-executor/_schemas.ts
// Mudou aqui? Mude la tambem. Contract test 74-01 falha se divergirem.

// send_message: aceita message_template (novo) e template (alias legado)
const sendMessageSchema = z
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
  .passthrough();

// send_message_media
const sendMessageMediaSchema = z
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
  .passthrough();

// send_template — Fase 88 (Gupshup BSP) + Fase 97 (Meta Cloud oficial). Toque frio fora
// da janela 24h. Discriminador = tipo do canal em channel_id. Gupshup usa `variables`
// (posicional); whatsapp_cloud usa `template_config` (template + mapping, reuso Fase 99).
// ESPELHADO em supabase/functions/automation-executor/_schemas.ts (contract test 74-01).
const sendTemplateSchema = z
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
  .passthrough();

// create_deal
const createDealSchema = z
  .object({
    pipeline_id: z.string().optional(),
    stage_id: z.string().optional(),
    title: z.string().optional(),
    value: z.string().optional(),
    description: z.string().optional(),
  })
  .passthrough();

// move_deal (update_deal)
const moveDealSchema = z
  .object({
    deal_id: z.string().optional(),
    deal_id_field: z.string().optional(),
    target_stage_id: z.string().optional(),
    value: z.string().optional(),
    custom_fields: z.record(z.string()).optional(),
    description: z.string().optional(),
  })
  .passthrough();

// create_contact (Fase 84-03): upsert por phone/email; templates interpolados no executor
const createContactSchema = z
  .object({
    match_by: z.enum(['phone', 'email']).optional().default('phone'),
    name_template: z.string().optional(),
    phone_template: z.string().optional(),
    email_template: z.string().optional(),
    attributes: z.record(z.string()).optional(),
    description: z.string().optional(),
  })
  .passthrough();

// update_contact: field_path obrigatorio no form, alias field aceito pelo executor
const updateContactSchema = z
  .object({
    field_path: z.string().optional(),
    field: z.string().optional(), // alias legado — executor: config.field_path
    value: z.string().optional(),
    value_type: z.enum(['static', 'dynamic', 'expression']).optional().default('static'),
    description: z.string().optional(),
  })
  .passthrough();

// add_tag — Fase 85 Onda 6: target_type/color expostos no form e lidos pelo executor
const addTagSchema = z
  .object({
    tag_name: z.string().optional(),
    target_type: z.enum(['contact', 'deal']).optional().default('contact'),
    color: z.string().optional(),
    description: z.string().optional(),
  })
  .passthrough();

// remove_tag
const removeTagSchema = z
  .object({
    tag_name: z.string().optional(),
    target_type: z.enum(['contact', 'deal']).optional().default('contact'),
    description: z.string().optional(),
  })
  .passthrough();

// webhook_http
const webhookHttpSchema = z
  .object({
    url: z.string().optional(),
    method: z.enum(['GET', 'POST', 'PUT', 'PATCH']).optional().default('POST'),
    headers: z.record(z.string()).optional(),
    body: z.string().optional(),
    description: z.string().optional(),
  })
  .passthrough();

// ai_chat
const aiChatSchema = z
  .object({
    agent_name: z.string().optional(),
    input_variable: z.string().optional(),
    output_variable: z.string().optional(),
    description: z.string().optional(),
  })
  .passthrough();

// ai_knowledge_search
const aiKnowledgeSearchSchema = z
  .object({
    query: z.string().optional(),
    output_variable: z.string().optional(),
    top_k: z.number().optional(),
    description: z.string().optional(),
  })
  .passthrough();

// assign_user
const assignUserSchema = z
  .object({
    target_type: z.enum(['deal', 'contact']).optional().default('deal'),
    user_id: z.string().optional(),
    user_id_field: z.string().optional(),
    description: z.string().optional(),
  })
  .passthrough();

// update_custom_field
const updateCustomFieldSchema = z
  .object({
    target_type: z.enum(['contact', 'deal']).optional().default('contact'),
    field_name: z.string().optional(),
    value: z.string().optional(),
    description: z.string().optional(),
  })
  .passthrough();

// api_request
const apiRequestSchema = z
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
  .passthrough();

// field_operations — Fase 104-05: enum estendido com phone_parse/date_format
// (extração/formatação de telefone e data direto no field_operations, sem node dedicado).
const fieldOperationsSchema = z
  .object({
    operations: z
      .array(
        z.object({
          type: z.enum(['set', 'increment', 'append', 'concat', 'delete', 'phone_parse', 'date_format']),
          target: z.string(),
          value: z.string().optional(),
          format: z.string().optional(), // date_format: pattern (YYYY/MM/DD/HH/mm/ss)
          timezone: z.string().optional(), // date_format: tz IANA
        })
      )
      .optional(),
    description: z.string().optional(),
  })
  .passthrough();

// set_deal_outcome (Fase 104-05, P2-9) — replica useDeals.ts setDealOutcome
const setDealOutcomeSchema = z
  .object({
    outcome: z.enum(['won', 'lost', 'open']).optional(),
    loss_reason: z.string().optional(),
    deal_id_field: z.string().optional(),
    description: z.string().optional(),
  })
  .passthrough();

// add_deal_product (Fase 104-05, P2-9)
const addDealProductSchema = z
  .object({
    product_name: z.string().optional(),
    product_sku: z.string().optional(),
    quantity: z.union([z.string(), z.number()]).optional(),
    unit_price: z.union([z.string(), z.number()]).optional(),
    create_if_missing: z.boolean().optional().default(false),
    deal_id_field: z.string().optional(),
    description: z.string().optional(),
  })
  .passthrough();

// remove_deal_product (Fase 104-05, P2-9)
const removeDealProductSchema = z
  .object({
    product_name: z.string().optional(),
    product_sku: z.string().optional(),
    deal_id_field: z.string().optional(),
    description: z.string().optional(),
  })
  .passthrough();

// set_deal_adjustments (Fase 104-05, P2-9) — desconto/acrescimo/frete, fórmula em computeDealTotal
const setDealAdjustmentsSchema = z
  .object({
    discount: z.union([z.string(), z.number()]).optional(),
    addition: z.union([z.string(), z.number()]).optional(),
    freight: z.union([z.string(), z.number()]).optional(),
    deal_id_field: z.string().optional(),
    description: z.string().optional(),
  })
  .passthrough();

// for_each (Fase 104-05, P2-7) — teto duro 100 iterações (resolveLoopCap em _logic.ts)
const forEachSchema = z
  .object({
    source: z.string().optional(),
    item_variable: z.string().optional().default('item'),
    index_variable: z.string().optional().default('index'),
    max_iterations: z.number().int().min(1).max(100).optional().default(100),
    description: z.string().optional(),
  })
  .passthrough();

// create_activity
const createActivitySchema = z
  .object({
    activity_type: z.enum(['call', 'meeting', 'note', 'task']).optional().default('task'),
    title: z.string().optional(),
    description: z.string().optional(),
    due_at_template: z.string().optional(),
    assignee_id: z.string().optional(),
    timezone: z.string().optional(),
  })
  .passthrough();

// start_campaign
const startCampaignSchema = z
  .object({
    campaign_id: z.string().optional(),
    description: z.string().optional(),
  })
  .passthrough();

// javascript — Fase 100-05 INT-08: o executor le config.save_result_to/config.timeout_ms;
// output_variable era campo fantasma (nunca lido no runtime).
const javascriptSchema = z
  .object({
    code: z.string().optional(),
    save_result_to: z.string().optional(),
    timeout_ms: z.number().int().min(1000).max(60000).optional().default(10000),
    description: z.string().optional(),
  })
  .passthrough();

// ai_question
const aiQuestionSchema = z
  .object({
    question: z.string().optional(),
    output_variable: z.string().optional(),
    agent_name: z.string().optional(),
    description: z.string().optional(),
  })
  .passthrough();

// conversation (Fase 104-01) — bloco composto tipo "chat" do DataCrazy: sequencia de
// steps (send_text com botoes, user_input, delay, send_audio, send_file) num unico no.
// button.id SEMPRE prefixo btn_ (contrato com handles/Onda 2, ver CONTEXT.md §5).
const conversationStepSchema = z
  .object({
    id: z.string().optional(),
    kind: z.enum(['send_text', 'user_input', 'delay', 'send_audio', 'send_file']),
    text: z.string().optional(), // send_text
    buttons: z.array(z.object({ id: z.string(), title: z.string() }).passthrough()).max(3).optional(),
    question: z.string().optional(), // user_input
    save_to: z.string().optional(),
    invalid_response_message: z.string().optional(),
    timeout_value: z.number().optional(), // send_text com botoes E user_input
    timeout_unit: z.enum(['minutes', 'hours']).optional(),
    seconds: z.number().min(1).max(86400).optional(), // delay
    media_url: z.string().optional(), // send_audio / send_file
    mode: z.enum(['upload', 'url']).optional(), // send_file
    filename: z.string().optional(),
    caption: z.string().optional(),
  })
  .passthrough();

const conversationSchema = z
  .object({
    steps: z.array(conversationStepSchema).max(20).optional(),
    description: z.string().optional(),
  })
  .passthrough();

// update_field (alias de update_contact, mantido por compat)
const updateFieldSchema = z
  .object({
    field_path: z.string().optional(),
    value: z.string().optional(),
    value_type: z.enum(['static', 'dynamic', 'expression']).optional().default('static'),
    description: z.string().optional(),
  })
  .passthrough();

export const actionSchemas: Record<string, z.ZodTypeAny> = {
  send_message: sendMessageSchema,
  send_message_media: sendMessageMediaSchema,
  send_template: sendTemplateSchema,
  create_deal: createDealSchema,
  move_deal: moveDealSchema,
  create_contact: createContactSchema,
  update_contact: updateContactSchema,
  add_tag: addTagSchema,
  remove_tag: removeTagSchema,
  webhook_http: webhookHttpSchema,
  ai_chat: aiChatSchema,
  ai_knowledge_search: aiKnowledgeSearchSchema,
  assign_user: assignUserSchema,
  update_custom_field: updateCustomFieldSchema,
  api_request: apiRequestSchema,
  field_operations: fieldOperationsSchema,
  create_activity: createActivitySchema,
  start_campaign: startCampaignSchema,
  javascript: javascriptSchema,
  ai_question: aiQuestionSchema,
  conversation: conversationSchema,
  update_field: updateFieldSchema, // alias legado
  set_deal_outcome: setDealOutcomeSchema,
  add_deal_product: addDealProductSchema,
  remove_deal_product: removeDealProductSchema,
  set_deal_adjustments: setDealAdjustmentsSchema,
  for_each: forEachSchema,
};

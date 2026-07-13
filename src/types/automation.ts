/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
// =====================================================
// TIPOS TYPESCRIPT PARA SISTEMA DE AUTOMAÇÕES
// =====================================================

// =====================================================
// ENUMS E TIPOS BASE
// =====================================================

export type TriggerType =
  | 'new_message'
  | 'deal_stage_change'
  | 'deal_outcome'
  | 'new_contact'
  | 'tag_added'
  | 'scheduled'
  | 'webhook'
  | 'manual';

export type NodeType = 'trigger' | 'condition' | 'action' | 'delay' | 'utility';

// Fase 104-06b: unions derivados de arrays `as const`, copiados 1:1 do catálogo real em
// src/lib/automation/nodeTypes.ts (agrupados por item.type, não pela categoria da paleta —
// as categorias ai/advanced misturam subtypes de type condition/action). Travado por
// src/lib/automation/typesCatalog.drift.test.ts: subtype novo em nodeTypes.ts sem entrar
// aqui quebra a suite. Estes unions e as config interfaces abaixo têm ZERO consumidores
// fora deste arquivo (revalidar com grep antes de assumir o contrário).
export const TRIGGER_SUBTYPES = [
  'new_message',
  'deal_stage_change',
  'deal_outcome',
  'new_contact',
  'tag_added',
  'scheduled',
  'webhook',
  'manual',
] as const;
export type TriggerSubtype = (typeof TRIGGER_SUBTYPES)[number];

export const CONDITION_SUBTYPES = [
  'if_else',
  'text_contains',
  'business_hours',
  'channel_type',
  'switch',
  'has_tag',
  'has_open_deal',
  'is_customer',
  'contact_age',
  'message_matches_regex',
  'deal_in_stage',
  'deal_value_threshold',
  'days_in_stage',
  'days_since_last_deal',
  'tag_added_recently',
  'tag_count',
  'sla_waiting',
  'conversation_idle',
  'unread_aging',
  'is_returning_contact',
  'has_open_task',
  'message_count',
  'unanswered_streak',
  'delivery_failing',
  'replied_to_template',
  'frequency_cap',
  'in_active_campaign',
  'date_blocklist',
  'date_field_proximity',
  'assignee_role',
  'assignee_load',
  // advanced/ai com item.type==='condition'
  'randomizer',
  'ai_intent',
  'ai_agent_handoff',
] as const;
export type ConditionSubtype = (typeof CONDITION_SUBTYPES)[number];

export const ACTION_SUBTYPES = [
  'conversation',
  'send_message',
  'send_message_media',
  'send_template',
  'create_deal',
  'move_deal',
  'create_contact',
  'update_contact',
  'add_tag',
  'remove_tag',
  'assign_user',
  'start_campaign',
  'webhook_http',
  'create_activity',
  'update_custom_field',
  'set_deal_outcome',
  'add_deal_product',
  'remove_deal_product',
  'set_deal_adjustments',
  // advanced com item.type==='action'
  'api_request',
  'field_operations',
  'javascript',
  'for_each',
  // ai com item.type==='action'
  'ai_chat',
  'ai_knowledge_search',
  'ai_question',
] as const;
export type ActionSubtype = (typeof ACTION_SUBTYPES)[number];

export const DELAY_SUBTYPES = ['wait_time', 'wait_random', 'wait_until_time'] as const;
export type DelaySubtype = (typeof DELAY_SUBTYPES)[number];

export const UTILITY_SUBTYPES = ['note', 'stop'] as const;
export type UtilitySubtype = (typeof UTILITY_SUBTYPES)[number];

export type AutomationStatus = 'running' | 'completed' | 'failed' | 'paused' | 'cancelled';
export type NodeExecutionStatus = 'pending' | 'running' | 'completed' | 'failed' | 'skipped';

export type ComparisonOperator = 'equals' | 'not_equals' | 'greater' | 'less' | 'greater_equal' | 'less_equal' | 'contains' | 'not_contains' | 'starts_with' | 'ends_with' | 'regex' | 'in' | 'not_in';

// Fase 104-06b: corrigido pros discriminadores reais de channels_crmecoup.type (zero
// consumidores externos, confirmado via grep). 'instagram'/'email'/'webchat' nunca existiram
// como valor de canal no sistema.
export type ChannelType = 'whatsapp' | 'whatsapp_cloud' | 'whatsapp_gupshup' | 'ig';

// =====================================================
// INTERFACES PRINCIPAIS
// =====================================================

export interface Automation {
  id: string;
  org_id: string;
  name: string;
  description?: string;
  is_active: boolean;
  trigger_type: TriggerType;
  trigger_config: Record<string, any>;
  canvas_data: CanvasData;
  created_by?: string;
  created_at: string;
  updated_at: string;
  last_run_at?: string;
  execution_count: number;
  success_count: number;
  failure_count: number;
  // Fase 74-07: frequency cap (gated por flag automation_frequency_cap)
  once_per_contact?: boolean;
  cooldown_minutes?: number | null;
  // Fase 107-05: grupo nomeado na listagem (NULL/ausente = sem grupo; coluna
  // pode não existir no banco antes da migration - ver hasGroupColumn)
  group_name?: string | null;
}

export interface AutomationNode {
  id: string;
  automation_id: string;
  node_type: NodeType;
  node_subtype: string;
  label?: string;
  config: NodeConfig;
  position_x: number;
  position_y: number;
  created_at: string;
  updated_at: string;
}

export interface AutomationEdge {
  id: string;
  automation_id: string;
  source_node_id: string;
  target_node_id: string;
  source_handle?: string;
  target_handle?: string;
  condition_type?: string;
  label?: string;
  created_at: string;
}

export interface AutomationExecution {
  id: string;
  automation_id: string;
  org_id: string;
  trigger_data?: Record<string, any>;
  context_data?: ExecutionContext;
  status: AutomationStatus;
  started_at: string;
  completed_at?: string;
  error_message?: string;
  execution_log: ExecutionLogEntry[];
  total_nodes: number;
  completed_nodes: number;
  failed_nodes: number;
  skipped_nodes: number;
}

export interface AutomationNodeExecution {
  id: string;
  execution_id: string;
  node_id: string;
  status: NodeExecutionStatus;
  input_data?: Record<string, any>;
  output_data?: Record<string, any>;
  error_message?: string;
  error_details?: Record<string, any>;
  started_at?: string;
  completed_at?: string;
  duration_ms?: number;
}

export interface AutomationTemplate {
  id: string;
  name: string;
  description?: string;
  category?: string;
  icon?: string;
  template_data: TemplateData;
  is_public: boolean;
  created_by?: string;
  created_at: string;
  usage_count: number;
}

// =====================================================
// CONFIGURAÇÕES DE NÓS
// =====================================================

export type NodeConfig =
  | TriggerConfig
  | ConditionConfig
  | ActionConfig
  | DelayConfig
  | UtilityConfig;

// Trigger Configs
export interface BaseTriggerConfig {
  type: TriggerSubtype;
}

export interface NewMessageTriggerConfig extends BaseTriggerConfig {
  type: 'new_message';
  channel_ids?: string[]; // Filtrar por canais específicos
  keywords?: string[]; // Palavras-chave para filtrar
  regex_pattern?: string; // Padrão regex
  direction?: 'in' | 'out' | 'both'; // Direção da mensagem
}

export interface DealStageChangeTriggerConfig extends BaseTriggerConfig {
  type: 'deal_stage_change';
  pipeline_id?: string;
  from_stage_id?: string;
  to_stage_id?: string;
}

export interface NewContactTriggerConfig extends BaseTriggerConfig {
  type: 'new_contact';
  channel_type?: ChannelType;
  attribute_filters?: Record<string, any>;
}

export interface ScheduledTriggerConfig extends BaseTriggerConfig {
  type: 'scheduled';
  cron_expression: string; // Ex: "0 9 * * *" (9h todos os dias)
  timezone?: string;
}

export interface WebhookTriggerConfig extends BaseTriggerConfig {
  type: 'webhook';
  webhook_token?: string; // Token de segurança
  allowed_ips?: string[]; // IPs permitidos
}

export type TriggerConfig =
  | NewMessageTriggerConfig
  | DealStageChangeTriggerConfig
  | NewContactTriggerConfig
  | ScheduledTriggerConfig
  | WebhookTriggerConfig;

// Condition Configs — cobrem só os subtypes "originais" (fase 1-28), sem interface por
// nó dos 26+ novos das Fases 100/101/104 (70+ configs; não vale duplicar o schema Zod aqui).
// FONTE ÚNICA de config real: src/lib/automation/schemas/ (espelhado em
// supabase/functions/automation-executor/_schemas.ts, contrato 74-01). Estas interfaces NÃO
// são travadas por drift test — só os unions de subtype acima são.
export interface IfElseConditionConfig {
  type: 'if_else';
  field: string; // Ex: "contact.name", "message.body", "deal.value"
  operator: ComparisonOperator;
  value: any;
}

export interface TextContainsConditionConfig {
  type: 'text_contains';
  field: string; // Campo a verificar
  keywords: string[]; // Palavras-chave
  case_sensitive?: boolean;
  match_mode?: 'any' | 'all' | 'exact'; // Fase 104-06b: era match_all?:boolean (fantasma) — executor lê match_mode (index.ts ~956, schemas/conditions.ts)
}

export interface BusinessHoursConditionConfig {
  type: 'business_hours';
  start_time: string; // Ex: "09:00"
  end_time: string; // Ex: "18:00"
  timezone?: string;
  weekdays?: number[]; // 0-6 (Domingo-Sábado) — alias legado
  days_of_week?: number[]; // Fase 104-06b: nome que o form grava; executor aceita os dois (index.ts ~985)
}

export interface ChannelTypeConditionConfig {
  type: 'channel_type';
  allowed_channels: ChannelType[];
}

export interface SwitchConditionConfig {
  type: 'switch';
  field: string;
  cases: Array<{
    value: any;
    output_handle: string;
  }>;
  default_handle?: string;
}

export type ConditionConfig =
  | IfElseConditionConfig
  | TextContainsConditionConfig
  | BusinessHoursConditionConfig
  | ChannelTypeConditionConfig
  | SwitchConditionConfig;

// Action Configs
export interface SendMessageActionConfig {
  type: 'send_message';
  channel_id?: string; // Canal específico ou 'same' para usar o mesmo do trigger
  template: string; // Template com variáveis {{}}
  media_url?: string;
  media_type?: string;
  split_messages?: boolean; // Quebrar mensagens longas em múltiplas mensagens
  max_chars_per_message?: number; // Máximo de caracteres por mensagem (default: 200)
}

export interface CreateDealActionConfig {
  type: 'create_deal';
  pipeline_id?: string;
  stage_id?: string;
  title_template: string;
  value?: number | string; // Pode ser variável
  assignee_id?: string;
  intent?: string;
}

export interface MoveDealActionConfig {
  type: 'move_deal';
  deal_id_field: string; // Campo de onde pegar o deal_id
  target_stage_id: string;
}

export interface UpdateContactActionConfig {
  type: 'update_contact';
  contact_id_field?: string;
  updates: Record<string, any>; // Campos a atualizar
}

export interface AddTagActionConfig {
  type: 'add_tag';
  tag_id?: string;
  tag_name?: string; // Criar se não existir
  target_type: 'contact' | 'deal' | 'conversation';
  target_id_field?: string;
}

export interface WebhookActionConfig {
  type: 'webhook_http';
  url: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  headers?: Record<string, string>;
  body_template?: string; // JSON template
  retry_count?: number;
  timeout_ms?: number;
}

export type ActionConfig =
  | SendMessageActionConfig
  | CreateDealActionConfig
  | MoveDealActionConfig
  | UpdateContactActionConfig
  | AddTagActionConfig
  | WebhookActionConfig;

// Delay Configs
export interface WaitTimeDelayConfig {
  type: 'wait_time';
  duration_value: number;
  duration_unit: 'seconds' | 'minutes' | 'hours' | 'days';
}

export interface WaitRandomDelayConfig {
  type: 'wait_random';
  min_value: number;
  max_value: number;
  duration_unit: 'seconds' | 'minutes' | 'hours' | 'days';
}

export interface WaitUntilTimeDelayConfig {
  type: 'wait_until_time';
  time: string; // Ex: "14:30"
  timezone?: string;
}

export type DelayConfig =
  | WaitTimeDelayConfig
  | WaitRandomDelayConfig
  | WaitUntilTimeDelayConfig;

// Utility Configs
export interface NoteUtilityConfig {
  type: 'note';
  text: string;
}

export interface StopUtilityConfig {
  type: 'stop';
  reason?: string;
}

export type UtilityConfig =
  | NoteUtilityConfig
  | StopUtilityConfig;

// =====================================================
// CONTEXTO DE EXECUÇÃO
// =====================================================

export interface ExecutionContext {
  trigger: {
    type: TriggerType;
    data: any;
  };
  contact?: {
    id: string;
    name?: string;
    email?: string;
    phone?: string;
    attributes_json?: Record<string, any>;
    [key: string]: any;
  };
  message?: {
    id: string;
    body?: string;
    direction: 'in' | 'out';
    media_url?: string;
    [key: string]: any;
  };
  deal?: {
    id: string;
    title?: string;
    value?: number;
    stage_id?: string;
    pipeline_id?: string;
    [key: string]: any;
  };
  conversation?: {
    id: string;
    channel_id?: string;
    [key: string]: any;
  };
  channel?: {
    id: string;
    type: ChannelType;
    [key: string]: any;
  };
  variables: Record<string, any>; // Variáveis customizadas
  previous_outputs: Record<string, any>; // Outputs de nós anteriores (key = node_id)
}

export interface ExecutionLogEntry {
  node_id: string;
  node_label?: string;
  status: NodeExecutionStatus;
  timestamp: string;
  duration_ms?: number;
  error?: string;
  input?: any;
  output?: any;
}

// =====================================================
// CANVAS E VISUALIZAÇÃO
// =====================================================

export interface CanvasData {
  zoom: number;
  position: [number, number];
  viewport?: {
    x: number;
    y: number;
    zoom: number;
  };
}

export interface TemplateData {
  trigger: {
    type: TriggerType;
    config: Record<string, any>;
  };
  nodes: Array<{
    id: string;
    type: NodeType;
    subtype: string;
    label?: string;
    config?: Record<string, any>;
    position: { x: number; y: number };
  }>;
  edges: Array<{
    source: string;
    target: string;
    condition?: string;
    label?: string;
  }>;
}

// =====================================================
// CATÁLOGO DE NÓS (Para UI)
// =====================================================

export interface NodeCatalogItem {
  id: string;
  type: NodeType;
  subtype: string;
  label: string;
  description: string;
  icon: string; // Nome do ícone Lucide
  category: string;
  color?: string; // Cor do nó
  defaultConfig?: Record<string, any>;
  featureFlag?: string; // item só aparece na paleta/dialog com a flag ON (Fase 104)
}

export interface NodeCategory {
  id: string;
  label: string;
  icon: string;
  items: NodeCatalogItem[];
}

// =====================================================
// HOOKS E QUERY TYPES
// =====================================================

export interface CreateAutomationInput {
  name: string;
  description?: string;
  trigger_type: TriggerType;
  trigger_config?: Record<string, any>;
  group_name?: string | null;
}

export interface UpdateAutomationInput {
  name?: string;
  description?: string;
  is_active?: boolean;
  trigger_config?: Record<string, any>;
  canvas_data?: CanvasData;
  group_name?: string | null;
}

export interface CreateNodeInput {
  /** Fase 107-04: id opcional para import/instalação de template preservar os ids
   *  regenerados pelo prepareImportData (as edges importadas referenciam esses ids).
   *  Omitido = banco gera (comportamento anterior intacto). */
  id?: string;
  automation_id: string;
  node_type: NodeType;
  node_subtype: string;
  label?: string;
  config: Record<string, any>;
  position_x: number;
  position_y: number;
}

export interface UpdateNodeInput {
  label?: string;
  config?: Record<string, any>;
  position_x?: number;
  position_y?: number;
  /** Fase 104-03c: troca de sub-tipo dentro da mesma categoria, sem deletar o nó */
  node_subtype?: string;
}

export interface CreateEdgeInput {
  automation_id: string;
  source_node_id: string;
  target_node_id: string;
  source_handle?: string;
  target_handle?: string;
  condition_type?: string;
  label?: string;
}

export interface AutomationWithDetails extends Automation {
  nodes: AutomationNode[];
  edges: AutomationEdge[];
}

// =====================================================
// REACT FLOW TYPES (Para integração)
// =====================================================

export interface ReactFlowNode {
  id: string;
  type: string;
  position: { x: number; y: number };
  data: {
    label: string;
    nodeType: NodeType;
    nodeSubtype: string;
    config: NodeConfig;
    automationId: string;
    onEdit?: (nodeId: string) => void;
    onDelete?: (nodeId: string) => void;
  };
}

export interface ReactFlowEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  type?: string;
  label?: string;
  data?: {
    conditionType?: string;
    automationId: string;
  };
}

// =====================================================
// VALIDAÇÃO E TESTES
// =====================================================

export interface AutomationValidationError {
  node_id?: string;
  edge_id?: string;
  field?: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface AutomationValidationResult {
  is_valid: boolean;
  errors: AutomationValidationError[];
  warnings: AutomationValidationError[];
}

export interface TestExecutionInput {
  automation_id: string;
  trigger_data: Record<string, any>;
  context_data?: Partial<ExecutionContext>;
  dry_run?: boolean; // Se true, não executa ações reais
}

export interface TestExecutionResult {
  success: boolean;
  execution_id?: string;
  node_results: Array<{
    node_id: string;
    status: NodeExecutionStatus;
    input?: any;
    output?: any;
    error?: string;
    duration_ms?: number;
  }>;
  final_context: ExecutionContext;
}

export interface NodeTestResult {
  nodeId: string;
  nodeLabel: string;
  nodeType: NodeType;
  nodeSubtype: string;
  status: 'success' | 'error';
  input: Record<string, any>;
  output: Record<string, any>;
  error?: string;
  duration: number;
}

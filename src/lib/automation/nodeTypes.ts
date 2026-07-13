import {
  MessageSquare,
  GitBranch,
  UserPlus,
  Tag,
  Clock,
  Webhook,
  Zap,
  HelpCircle,
  Binary,
  Filter,
  Timer,
  CheckCircle2,
  Send,
  Image,
  Briefcase,
  ArrowRight,
  UserCog,
  Plus,
  Minus,
  Play,
  Globe,
  FileText,
  Settings,
  StickyNote,
  GitMerge,
  GitCommit,
  StopCircle,
  Target,
  Bot,
  BrainCircuit,
  Search,
  MessageCircle,
  Shuffle,
  Code,
  Database,
  Columns,
  DollarSign,
  CalendarClock,
  Hash,
  CalendarX2,
  UserCheck,
  Scale,
  MessagesSquare,
  ArrowRightLeft,
  Trophy,
  PackagePlus,
  PackageMinus,
  Percent,
  Repeat,
  type LucideIcon,
} from 'lucide-react';

import type { NodeCategory, NodeCatalogItem } from '@/types/automation';
import { AI_CHAT_DEFAULT_CONFIG } from './types/aiChat';
export type { AIChatNodeConfig } from './types/aiChat';
export { AI_CHAT_DEFAULT_CONFIG } from './types/aiChat';

// =================================================
// CATÁLOGO COMPLETO DE NÓS
// =================================================

export const TRIGGER_NODES: NodeCatalogItem[] = [
  {
    id: 'trigger_new_message',
    type: 'trigger',
    subtype: 'new_message',
    label: 'Nova Mensagem',
    description: 'Dispara quando uma nova mensagem é recebida',
    icon: 'MessageSquare',
    category: 'triggers',
    color: 'hsl(var(--node-trigger))', // green
    defaultConfig: {
      type: 'new_message',
      direction: 'in',
    },
  },
  {
    id: 'trigger_deal_stage_change',
    type: 'trigger',
    subtype: 'deal_stage_change',
    label: 'Mudança de Stage',
    description: 'Dispara quando um deal muda de estágio',
    icon: 'GitBranch',
    category: 'triggers',
    color: 'hsl(var(--node-trigger))',
    defaultConfig: {
      type: 'deal_stage_change',
    },
  },
  {
    // Fase 107 O3: dispara quando deals_crmecoup.outcome muda pra won/lost (DB trigger
    // automation_trigger_deal_outcome, migration 20260713000000). Reabertura (open) NAO dispara.
    id: 'trigger_deal_outcome',
    type: 'trigger',
    subtype: 'deal_outcome',
    label: 'Negócio Ganho/Perdido',
    description: 'Dispara quando um negócio é marcado como ganho ou perdido',
    icon: 'Trophy',
    category: 'triggers',
    color: 'hsl(var(--node-trigger))',
    defaultConfig: {
      type: 'deal_outcome',
    },
  },
  {
    id: 'trigger_new_contact',
    type: 'trigger',
    subtype: 'new_contact',
    label: 'Novo Contato',
    description: 'Dispara quando um novo contato é criado',
    icon: 'UserPlus',
    category: 'triggers',
    color: 'hsl(var(--node-trigger))',
    defaultConfig: {
      type: 'new_contact',
    },
  },
  {
    id: 'trigger_tag_added',
    type: 'trigger',
    subtype: 'tag_added',
    label: 'Tag Adicionada',
    // TRG-02 (Fase 100-03): só dispara em tag de CONTATO — trigger em deal_tags_crmecoup
    // é fast-follow (não existe hoje).
    description: 'Dispara quando uma tag é aplicada a um CONTATO (tags de negócio/deal não disparam — fast-follow)',
    icon: 'Tag',
    category: 'triggers',
    color: 'hsl(var(--node-trigger))',
    defaultConfig: {
      type: 'tag_added',
    },
  },
  {
    id: 'trigger_scheduled',
    type: 'trigger',
    subtype: 'scheduled',
    label: 'Agendado',
    description: 'Executa em horário/data específica',
    icon: 'Clock',
    category: 'triggers',
    color: 'hsl(var(--node-trigger))',
    defaultConfig: {
      type: 'scheduled',
      cron_expression: '0 9 * * *', // 9h todos os dias
      timezone: 'America/Sao_Paulo',
    },
  },
  {
    id: 'trigger_webhook',
    type: 'trigger',
    subtype: 'webhook',
    label: 'Webhook',
    description: 'Dispara via chamada HTTP externa',
    icon: 'Webhook',
    category: 'triggers',
    color: 'hsl(var(--node-trigger))',
    // webhook_id is generated at node creation time (see Automations.tsx handleAddNode).
    // Left empty here so each new webhook trigger gets a fresh UUID.
    // Fase 85 Onda 2: 'authentication' era config morta (nada lê). Auth real = webhook_secret +
    // header X-Webhook-Secret (edge automation-webhook). Removido pra não enganar.
    defaultConfig: {
      type: 'webhook',
      webhook_id: '',
    },
  },
  {
    // Fase 85 Onda 4: manual já tinha schema/executor e 9 automações vivas, mas não era criável
    // pela UI. Adicionado ao catálogo. Dispara pelo botão "Testar/Executar" da automação.
    id: 'trigger_manual',
    type: 'trigger',
    subtype: 'manual',
    label: 'Manual',
    description: 'Dispara manualmente pelo botão de execução',
    icon: 'Play',
    category: 'triggers',
    color: 'hsl(var(--node-trigger))',
    defaultConfig: {
      type: 'manual',
    },
  },
];

export const CONDITION_NODES: NodeCatalogItem[] = [
  {
    id: 'condition_if_else',
    type: 'condition',
    subtype: 'if_else',
    label: 'Se/Senão',
    description: 'Divide o fluxo baseado em uma condição',
    icon: 'GitBranch',
    category: 'conditions',
    color: 'hsl(var(--node-condition))', // amber
    defaultConfig: {
      type: 'if_else',
      field: 'message.body',
      operator: 'contains',
      value: '',
    },
  },
  {
    id: 'condition_text_contains',
    type: 'condition',
    subtype: 'text_contains',
    label: 'Texto Contém',
    description: 'Verifica se texto contém palavras-chave',
    icon: 'Filter',
    category: 'conditions',
    color: 'hsl(var(--node-condition))',
    defaultConfig: {
      type: 'text_contains',
      field: 'message.body',
      keywords: [],
      case_sensitive: false,
      match_all: false,
    },
  },
  {
    id: 'condition_business_hours',
    type: 'condition',
    subtype: 'business_hours',
    label: 'Horário Comercial',
    description: 'Verifica se está dentro do horário comercial',
    icon: 'Clock',
    category: 'conditions',
    color: 'hsl(var(--node-condition))',
    // Fase 85 Onda 4: timezone e weekdays saíram do defaultConfig — o form não os edita, então
    // ficavam invisíveis e congelavam SP/seg-sex. Sem eles, o executor usa o fuso da org.
    defaultConfig: {
      type: 'business_hours',
      start_time: '09:00',
      end_time: '18:00',
    },
  },
  {
    id: 'condition_channel_type',
    type: 'condition',
    subtype: 'channel_type',
    label: 'Tipo de Canal',
    description: 'Filtra por canal (WhatsApp, Instagram, etc)',
    icon: 'MessageSquare',
    category: 'conditions',
    color: 'hsl(var(--node-condition))',
    defaultConfig: {
      type: 'channel_type',
      allowed_channels: [],
    },
  },
  {
    id: 'condition_switch',
    type: 'condition',
    subtype: 'switch',
    label: 'Switch',
    description: 'Múltiplas condições (case/switch)',
    icon: 'Binary',
    category: 'conditions',
    color: 'hsl(var(--node-condition))',
    defaultConfig: {
      type: 'switch',
      field: '',
      cases: [], // [{ value, handle }]
      default_handle: 'default',
    },
  },
  {
    id: 'condition_has_tag',
    type: 'condition',
    subtype: 'has_tag',
    label: 'Tem Tag',
    description: 'Verifica se contato/conversa/deal tem (ou não) as tags escolhidas',
    icon: 'Tag',
    category: 'conditions',
    color: 'hsl(var(--node-condition))',
    defaultConfig: {
      type: 'has_tag',
      scope: 'contact',
      mode: 'any',
      tag_names: [],
    },
  },
  {
    id: 'condition_has_open_deal',
    type: 'condition',
    subtype: 'has_open_deal',
    label: 'Tem Deal Aberto',
    description: 'Verifica se o contato tem algum deal em aberto',
    icon: 'Briefcase',
    category: 'conditions',
    color: 'hsl(var(--node-condition))',
    defaultConfig: {
      type: 'has_open_deal',
    },
  },
  {
    id: 'condition_is_customer',
    type: 'condition',
    subtype: 'is_customer',
    label: 'É Cliente',
    description: 'Verifica se o contato já ganhou um deal (é cliente)',
    icon: 'Target',
    category: 'conditions',
    color: 'hsl(var(--node-condition))',
    defaultConfig: {
      type: 'is_customer',
      outcome: 'won',
    },
  },
  {
    id: 'condition_contact_age',
    type: 'condition',
    subtype: 'contact_age',
    label: 'Idade do Contato',
    description: 'Verifica há quanto tempo o contato foi criado',
    icon: 'Clock',
    category: 'conditions',
    color: 'hsl(var(--node-condition))',
    defaultConfig: {
      type: 'contact_age',
      operator: 'greater_than',
      amount: 30,
      unit: 'days',
    },
  },
  {
    id: 'condition_message_matches_regex',
    type: 'condition',
    subtype: 'message_matches_regex',
    label: 'Mensagem Casa Regex',
    description: 'Verifica se o texto casa uma expressão regular',
    icon: 'Search',
    category: 'conditions',
    color: 'hsl(var(--node-condition))',
    defaultConfig: {
      type: 'message_matches_regex',
      pattern: '',
      flags: 'i',
      field_path: 'message.body',
    },
  },
  { id:'condition_deal_in_stage', type:'condition', subtype:'deal_in_stage', label:'Deal na Etapa', description:'Roteia pela etapa do funil onde o deal do contato está (multi-saída)', icon:'Columns', category:'conditions', color:'hsl(var(--node-condition))', defaultConfig:{ type:'deal_in_stage', pipeline_id:'', stages:[], default_handle:'default' } },
  { id:'condition_deal_value_threshold', type:'condition', subtype:'deal_value_threshold', label:'Valor de Deals', description:'Compara a soma ou o maior valor dos deals do contato com um limite', icon:'DollarSign', category:'conditions', color:'hsl(var(--node-condition))', defaultConfig:{ type:'deal_value_threshold', agg:'sum', operator:'greater_or_equal', value:'', only_open:false } },
  { id:'condition_days_in_stage', type:'condition', subtype:'days_in_stage', label:'Dias na Etapa', description:'Verifica se algum deal está parado na etapa há mais de N dias', icon:'Timer', category:'conditions', color:'hsl(var(--node-condition))', defaultConfig:{ type:'days_in_stage', amount:7, unit:'days', only_open:true } },
  { id:'condition_days_since_last_deal', type:'condition', subtype:'days_since_last_deal', label:'Dias desde o Último Deal', description:'Verifica se o contato está há mais de N dias sem um novo deal', icon:'CalendarClock', category:'conditions', color:'hsl(var(--node-condition))', defaultConfig:{ type:'days_since_last_deal', amount:30, unit:'days' } },
  { id:'condition_tag_added_recently', type:'condition', subtype:'tag_added_recently', label:'Tag Recente', description:'Verifica se o contato ganhou uma tag nos últimos N dias', icon:'Tag', category:'conditions', color:'hsl(var(--node-condition))', defaultConfig:{ type:'tag_added_recently', tag_name:'', amount:7, unit:'days' } },
  { id:'condition_tag_count', type:'condition', subtype:'tag_count', label:'Quantidade de Tags', description:'Compara quantas tags o contato tem com um limite', icon:'Hash', category:'conditions', color:'hsl(var(--node-condition))', defaultConfig:{ type:'tag_count', operator:'greater_or_equal', count:'' } },
  { id: 'condition_sla_waiting', type: 'condition', subtype: 'sla_waiting', label: 'SLA de 1ª resposta', description: 'Cliente aguardando a primeira resposta há mais que o limite', icon: 'Clock', category: 'conditions', color: 'hsl(var(--node-condition))', defaultConfig: { type: 'sla_waiting', amount: 15, unit: 'minutes' } },
  { id: 'condition_conversation_idle', type: 'condition', subtype: 'conversation_idle', label: 'Conversa parada', description: 'Sem novas mensagens há mais que o limite', icon: 'Timer', category: 'conditions', color: 'hsl(var(--node-condition))', defaultConfig: { type: 'conversation_idle', amount: 24, unit: 'hours' } },
  { id: 'condition_unread_aging', type: 'condition', subtype: 'unread_aging', label: 'Não-lida envelhecendo', description: 'Conversa segue não-lida há mais que o limite', icon: 'MessageSquare', category: 'conditions', color: 'hsl(var(--node-condition))', defaultConfig: { type: 'unread_aging', amount: 30, unit: 'minutes' } },
  { id: 'condition_is_returning_contact', type: 'condition', subtype: 'is_returning_contact', label: 'Contato recorrente', description: 'Primeira vez vs retorno (conta conversas do contato)', icon: 'UserCog', category: 'conditions', color: 'hsl(var(--node-condition))', defaultConfig: { type: 'is_returning_contact', threshold: 1 } },
  { id: 'condition_has_open_task', type: 'condition', subtype: 'has_open_task', label: 'Tem tarefa aberta', description: 'Contato tem tarefa ou atividade pendente', icon: 'Target', category: 'conditions', color: 'hsl(var(--node-condition))', defaultConfig: { type: 'has_open_task', include_activities: false } },
  {
    id: 'condition_message_count', type: 'condition', subtype: 'message_count',
    label: 'Contagem de Mensagens',
    description: 'Ramifica pela quantidade de mensagens da conversa (opcional so recebidas / janela)',
    icon: 'MessageSquare', category: 'conditions', color: 'hsl(var(--node-condition))',
    defaultConfig: { type: 'message_count', min_count: 3, only_inbound: false },
  },
  {
    id: 'condition_unanswered_streak', type: 'condition', subtype: 'unanswered_streak',
    label: 'Sequencia Sem Resposta',
    description: 'Verifica N mensagens recebidas seguidas sem nenhuma resposta enviada',
    icon: 'MessageCircle', category: 'conditions', color: 'hsl(var(--node-condition))',
    defaultConfig: { type: 'unanswered_streak', min_streak: 2 },
  },
  {
    id: 'condition_delivery_failing', type: 'condition', subtype: 'delivery_failing',
    label: 'Entrega Falhando',
    description: 'Verdadeiro quando a ultima mensagem enviada da conversa esta com status falha',
    icon: 'Send', category: 'conditions', color: 'hsl(var(--node-condition))',
    defaultConfig: { type: 'delivery_failing' },
  },
  {
    id: 'condition_replied_to_template', type: 'condition', subtype: 'replied_to_template',
    label: 'Respondeu a Template',
    description: 'Contato respondeu apos um envio de template (janela 24h reaberta)',
    icon: 'FileText', category: 'conditions', color: 'hsl(var(--node-condition))',
    defaultConfig: { type: 'replied_to_template', within_hours: 24 },
  },
  {
    id: 'condition_frequency_cap', type: 'condition', subtype: 'frequency_cap',
    label: 'Limite de Frequencia',
    description: 'Anti-spam: verdadeiro quando esta automacao ja rodou demais para o contato na janela',
    icon: 'Timer', category: 'conditions', color: 'hsl(var(--node-condition))',
    defaultConfig: { type: 'frequency_cap', max_runs: 1, window_minutes: 1440 },
  },
  {
    id: 'condition_in_active_campaign', type: 'condition', subtype: 'in_active_campaign',
    label: 'Em Campanha Ativa',
    description: 'Contato esta em campanha em andamento ou agendada (evita colisao de envio)',
    icon: 'Target', category: 'conditions', color: 'hsl(var(--node-condition))',
    defaultConfig: { type: 'in_active_campaign' },
  },
  { id: 'condition_date_blocklist', type: 'condition', subtype: 'date_blocklist',
    label: 'Data na Lista (Feriados)',
    description: 'Verifica se hoje esta numa lista de datas/feriados (MM-DD ou YYYY-MM-DD), no fuso da org',
    icon: 'CalendarX2', category: 'conditions', color: 'hsl(var(--node-condition))',
    defaultConfig: { type: 'date_blocklist', dates: [], recurring: true } },
  { id: 'condition_date_field_proximity', type: 'condition', subtype: 'date_field_proximity',
    label: 'Proximidade de Data',
    description: 'Data de um campo do contato (aniversario/vencimento) a +/-N dias de hoje',
    icon: 'CalendarClock', category: 'conditions', color: 'hsl(var(--node-condition))',
    defaultConfig: { type: 'date_field_proximity', field_path: '', days: 7, recurring: false } },
  { id: 'condition_assignee_role', type: 'condition', subtype: 'assignee_role',
    label: 'Cargo do Responsavel',
    description: 'Verifica o cargo (role) do responsavel pela conversa ou deal',
    icon: 'UserCheck', category: 'conditions', color: 'hsl(var(--node-condition))',
    defaultConfig: { type: 'assignee_role', scope: 'conversation', roles: [] } },
  { id: 'condition_assignee_load', type: 'condition', subtype: 'assignee_load',
    label: 'Carga do Responsavel',
    description: 'Compara quantas conversas abertas o responsavel tem com um limite (balanceamento)',
    icon: 'Scale', category: 'conditions', color: 'hsl(var(--node-condition))',
    defaultConfig: { type: 'assignee_load', scope: 'conversation', operator: 'greater_than', threshold: 5 } },
];

export const ACTION_NODES: NodeCatalogItem[] = [
  {
    // Fase 104-01b: bloco composto (P0-1) — sequência de mensagens/botões/entrada/mídia
    // num único nó, atrás da flag conversation_node (default OFF).
    id: 'action_conversation',
    type: 'action',
    subtype: 'conversation',
    label: 'Conversa',
    description: 'Sequência de mensagens num único bloco: textos, botões de resposta, entrada do usuário, áudio e arquivo',
    icon: 'MessagesSquare',
    category: 'actions',
    color: 'hsl(var(--node-action))',
    featureFlag: 'conversation_node',
    defaultConfig: { type: 'conversation', steps: [] },
  },
  {
    id: 'action_send_message',
    type: 'action',
    subtype: 'send_message',
    label: 'Enviar Mensagem',
    description: 'Envia mensagem de texto',
    icon: 'Send',
    category: 'actions',
    color: 'hsl(var(--node-action))', // blue
    defaultConfig: {
      type: 'send_message',
      template: '',
      channel_id: 'same',
      split_messages: true,
      max_chars_per_message: 200,
    },
  },
  {
    id: 'action_send_message_media',
    type: 'action',
    subtype: 'send_message_media',
    label: 'Enviar Mídia',
    description: 'Envia mensagem com imagem/vídeo',
    icon: 'Image',
    category: 'actions',
    color: 'hsl(var(--node-action))',
    defaultConfig: {
      type: 'send_message_media',
      template: '',
      media_url: '',
      media_type: 'image',
    },
  },
  {
    id: 'action_send_template',
    type: 'action',
    subtype: 'send_template',
    label: 'Enviar Template',
    description: 'Envia template WhatsApp aprovado (Meta Cloud ou Gupshup). Toque frio fora da janela 24h.',
    icon: 'FileText',
    category: 'actions',
    color: 'hsl(var(--node-action))',
    defaultConfig: {
      type: 'send_template',
      channel_id: '',
      template_id: '',
      variables: {},
    },
  },
  {
    id: 'action_create_deal',
    type: 'action',
    subtype: 'create_deal',
    label: 'Criar Deal',
    description: 'Cria um novo deal no pipeline',
    icon: 'Briefcase',
    category: 'actions',
    color: 'hsl(var(--node-action))',
    defaultConfig: {
      type: 'create_deal',
      title_template: 'Deal: {{contact.name}}',
    },
  },
  {
    id: 'action_move_deal',
    type: 'action',
    subtype: 'move_deal',
    label: 'Mover Deal',
    description: 'Move deal para outro estágio',
    icon: 'ArrowRight',
    category: 'actions',
    color: 'hsl(var(--node-action))',
    defaultConfig: {
      type: 'move_deal',
      deal_id_field: 'deal.id',
    },
  },
  {
    // Fase 84-03: upsert de contato a partir de dados do contexto (ex: payload de webhook).
    // Único node de ação que CRIA contato — injeta context.contact para os nodes seguintes.
    id: 'action_create_contact',
    type: 'action',
    subtype: 'create_contact',
    label: 'Criar/Atualizar Contato',
    description: 'Cria contato (ou atualiza se já existir) a partir de variáveis do contexto',
    icon: 'UserPlus',
    category: 'actions',
    color: 'hsl(var(--node-action))',
    defaultConfig: {
      type: 'create_contact',
      match_by: 'phone',
      name_template: '{{webhook_payload.nome}}',
      phone_template: '{{webhook_payload.telefone}}',
      email_template: '',
      attributes: {},
    },
  },
  {
    id: 'action_update_contact',
    type: 'action',
    subtype: 'update_contact',
    label: 'Atualizar Contato',
    description: 'Atualiza dados do contato',
    icon: 'UserCog',
    category: 'actions',
    color: 'hsl(var(--node-action))',
    defaultConfig: {
      type: 'update_contact',
      updates: {},
    },
  },
  {
    id: 'action_add_tag',
    type: 'action',
    subtype: 'add_tag',
    label: 'Adicionar Tag',
    description: 'Adiciona tag ao contato/deal',
    icon: 'Plus',
    category: 'actions',
    color: 'hsl(var(--node-action))',
    defaultConfig: {
      type: 'add_tag',
      target_type: 'contact',
    },
  },
  {
    id: 'action_remove_tag',
    type: 'action',
    subtype: 'remove_tag',
    label: 'Remover Tag',
    description: 'Remove tag do contato/deal',
    icon: 'Minus',
    category: 'actions',
    color: 'hsl(var(--node-action))',
    defaultConfig: {
      type: 'remove_tag',
      target_type: 'contact',
    },
  },
  {
    id: 'action_assign_user',
    type: 'action',
    subtype: 'assign_user',
    label: 'Atribuir a Usuário',
    description: 'Atribui deal/conversa a um usuário',
    icon: 'UserCog',
    category: 'actions',
    color: 'hsl(var(--node-action))',
    defaultConfig: {
      type: 'assign_user',
      target_type: 'deal',
      user_id: '',
      user_id_field: '',
    },
  },
  {
    id: 'action_start_campaign',
    type: 'action',
    subtype: 'start_campaign',
    label: 'Iniciar Campanha',
    description: 'Dispara uma campanha existente',
    icon: 'Zap',
    category: 'actions',
    color: 'hsl(var(--node-action))',
    defaultConfig: {
      type: 'start_campaign',
      campaign_id: '',
    },
  },
  {
    id: 'action_webhook_http',
    type: 'action',
    subtype: 'webhook_http',
    label: 'Webhook HTTP',
    description: 'Chama API externa',
    icon: 'Globe',
    category: 'actions',
    color: 'hsl(var(--node-action))',
    defaultConfig: {
      type: 'webhook_http',
      url: '',
      method: 'POST',
      headers: {},
      retry_count: 3,
      timeout_ms: 10000,
    },
  },
  {
    id: 'action_create_activity',
    type: 'action',
    subtype: 'create_activity',
    label: 'Criar Atividade',
    description: 'Cria call/meeting/note/task vinculada a contato/deal',
    icon: 'FileText',
    category: 'actions',
    color: 'hsl(var(--node-action))',
    defaultConfig: {
      type: 'create_activity',
      activity_type: 'task', // 'call' | 'meeting' | 'note' | 'task'
      title: '',
      description: '',
      due_at_template: '',
      assignee_id: '',
    },
  },
  {
    id: 'action_update_custom_field',
    type: 'action',
    subtype: 'update_custom_field',
    label: 'Atualizar Campo Personalizado',
    description: 'Atualiza campo customizado em contato ou deal',
    icon: 'Settings',
    category: 'actions',
    color: 'hsl(var(--node-action))',
    defaultConfig: {
      type: 'update_custom_field',
      target_type: 'contact', // 'contact' | 'deal'
      field_name: '',
      value: '',
    },
  },
  {
    // Fase 104-05b (P2-9): desfecho do deal — replica useDeals.ts setDealOutcome.
    id: 'action_set_deal_outcome',
    type: 'action',
    subtype: 'set_deal_outcome',
    label: 'Ganhar/Perder Negócio',
    description: 'Marca o negócio como ganho, perdido (com motivo) ou reaberto',
    icon: 'Trophy',
    category: 'actions',
    color: 'hsl(var(--node-action))',
    defaultConfig: {
      type: 'set_deal_outcome',
      outcome: 'won',
      loss_reason: '',
    },
  },
  {
    id: 'action_add_deal_product',
    type: 'action',
    subtype: 'add_deal_product',
    label: 'Adicionar Produto',
    description: 'Adiciona produto do catálogo ao negócio e recalcula o valor',
    icon: 'PackagePlus',
    category: 'actions',
    color: 'hsl(var(--node-action))',
    defaultConfig: {
      type: 'add_deal_product',
      product_name: '',
      product_sku: '',
      quantity: '1',
      unit_price: '',
      create_if_missing: false,
    },
  },
  {
    id: 'action_remove_deal_product',
    type: 'action',
    subtype: 'remove_deal_product',
    label: 'Remover Produto',
    description: 'Remove produto do negócio e recalcula o valor',
    icon: 'PackageMinus',
    category: 'actions',
    color: 'hsl(var(--node-action))',
    defaultConfig: {
      type: 'remove_deal_product',
      product_name: '',
      product_sku: '',
    },
  },
  {
    id: 'action_set_deal_adjustments',
    type: 'action',
    subtype: 'set_deal_adjustments',
    label: 'Ajustes do Negócio',
    description: 'Define desconto, acréscimo e frete do negócio e recalcula o valor',
    icon: 'Percent',
    category: 'actions',
    color: 'hsl(var(--node-action))',
    defaultConfig: {
      type: 'set_deal_adjustments',
      discount: '',
      addition: '',
      freight: '',
    },
  },
];

export const DELAY_NODES: NodeCatalogItem[] = [
  {
    id: 'delay_wait_time',
    type: 'delay',
    subtype: 'wait_time',
    label: 'Esperar Tempo',
    description: 'Aguarda um período fixo de tempo',
    icon: 'Timer',
    category: 'delays',
    color: 'hsl(var(--node-delay))', // purple
    defaultConfig: {
      type: 'wait_time',
      duration_value: 5,
      duration_unit: 'minutes',
    },
  },
  {
    id: 'delay_wait_random',
    type: 'delay',
    subtype: 'wait_random',
    label: 'Esperar Aleatório',
    description: 'Aguarda tempo aleatório entre min e max',
    icon: 'Timer',
    category: 'delays',
    color: 'hsl(var(--node-delay))',
    defaultConfig: {
      type: 'wait_random',
      min_value: 1,
      max_value: 5,
      duration_unit: 'minutes',
    },
  },
  {
    id: 'delay_wait_until_time',
    type: 'delay',
    subtype: 'wait_until_time',
    label: 'Esperar até Horário',
    description: 'Aguarda até horário específico',
    icon: 'Clock',
    category: 'delays',
    color: 'hsl(var(--node-delay))',
    // Fase 85 Onda 4: usa os nomes que o form grava (target_time) e timezone vazio = fuso da org
    // (antes {time, America/Sao_Paulo} esperava até 9h de SP mesmo em org de outro fuso).
    defaultConfig: {
      type: 'wait_until_time',
      target_time: '09:00',
      timezone: '',
    },
  },
];

export const UTILITY_NODES: NodeCatalogItem[] = [
  {
    id: 'utility_note',
    type: 'utility',
    subtype: 'note',
    label: 'Nota',
    description: 'Adiciona comentário/documentação',
    icon: 'StickyNote',
    category: 'utilities',
    color: 'hsl(var(--node-utility))', // slate
    defaultConfig: {
      type: 'note',
      text: '',
    },
  },
  {
    id: 'utility_stop',
    type: 'utility',
    subtype: 'stop',
    label: 'Parar',
    description: 'Finaliza a execução',
    icon: 'StopCircle',
    category: 'utilities',
    color: 'hsl(var(--node-utility))',
    defaultConfig: {
      type: 'stop',
    },
  },
];

// =================================================
// ADVANCED NODES - Randomizador, API, Field Ops, JS
// =================================================

export const ADVANCED_NODES: NodeCatalogItem[] = [
  {
    id: 'advanced_randomizer',
    type: 'condition',
    subtype: 'randomizer',
    label: 'Randomizador',
    description: 'Distribui aleatoriamente entre caminhos (A/B test)',
    icon: 'Shuffle',
    category: 'advanced',
    color: 'hsl(var(--node-advanced))', // pink
    defaultConfig: {
      type: 'randomizer',
      // [{ handle, weight }] — pesos somam 100, executor escolhe o handle
      paths: [
        { handle: 'a', weight: 50 },
        { handle: 'b', weight: 50 },
      ],
    },
  },
  {
    id: 'advanced_api_request',
    type: 'action',
    subtype: 'api_request',
    label: 'Requisição API',
    description: 'Chamada HTTP com mapeamento de resposta',
    icon: 'Globe',
    category: 'advanced',
    color: 'hsl(var(--node-advanced))',
    defaultConfig: {
      type: 'api_request',
      url: '',
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
      body: '',
      // response_mapping: { var_name: '$.json.path' }
      response_mapping: {},
      retry_count: 2,
      timeout_ms: 10000,
    },
  },
  {
    id: 'advanced_field_operations',
    type: 'action',
    subtype: 'field_operations',
    label: 'Operações de Campos',
    description: 'Manipulação avançada de dados e variáveis',
    icon: 'Database',
    category: 'advanced',
    color: 'hsl(var(--node-advanced))',
    defaultConfig: {
      type: 'field_operations',
      // [{ type: 'set'|'increment'|'append'|'concat'|'delete', target, value }]
      operations: [
        {
          type: 'set',
          target: '',
          value: '',
        },
      ],
    },
  },
  {
    id: 'advanced_javascript',
    type: 'action',
    subtype: 'javascript',
    label: 'JavaScript',
    description: 'Código JavaScript customizado (requer flag por org)',
    icon: 'Code',
    category: 'advanced',
    color: 'hsl(var(--node-advanced))',
    defaultConfig: {
      type: 'javascript',
      code: '// Acesse: input.variables, input.contact, input.deal, input.message\n// Retorne via `return` ou atribua a `result`\n\nconst nome = input.contact?.name || "Visitante";\nreturn { greeting: `Olá, ${nome}!` };',
      timeout_ms: 5000,
      save_result_to: 'js_result',
    },
  },
  {
    // Fase 104-05b (P2-7): loop sobre array — corpo pelo handle 'loop', teto duro 100.
    id: 'advanced_for_each',
    type: 'action',
    subtype: 'for_each',
    label: 'Loop (Para Cada)',
    description: 'Itera sobre um array executando o ramo "loop" por item (máx. 100)',
    icon: 'Repeat',
    category: 'advanced',
    color: 'hsl(var(--node-advanced))',
    defaultConfig: {
      type: 'for_each',
      source: '',
      item_variable: 'item',
      index_variable: 'index',
      max_iterations: 100,
    },
  },
];

// =================================================
// AI NODES - Nós de Inteligência Artificial
// =================================================

export const AI_NODES: NodeCatalogItem[] = [
  {
    id: 'ai_chat_response',
    type: 'action',
    subtype: 'ai_chat',
    label: 'AI Response',
    description: 'Gera resposta usando IA (OpenAI, Claude, Gemini)',
    icon: 'Bot',
    category: 'ai',
    color: 'hsl(var(--node-ai))', // purple
    // Fase 44: defaults centralizados em AI_CHAT_DEFAULT_CONFIG (src/lib/automation/types/aiChat.ts)
    defaultConfig: {
      ...AI_CHAT_DEFAULT_CONFIG,
      type: 'ai_chat',
      // Legado — mantido para compatibilidade com automation-executor
      provider: 'openai',
      model: '',
      system_message: 'Você é um assistente prestativo.',
      send_to_same_channel: true,
      enabled_tools: [],
      inherits_functions_from: [],
    },
  },
  {
    id: 'ai_intent_detection',
    type: 'condition',
    subtype: 'ai_intent',
    label: 'AI Intent Detection',
    description: 'Detecta intenção do usuário usando IA',
    icon: 'BrainCircuit',
    category: 'ai',
    color: 'hsl(var(--node-ai))',
    defaultConfig: {
      type: 'ai_intent',
      provider: 'openai',
      intents: [
        { name: 'agendar', description: 'Usuário quer agendar algo' },
        { name: 'cancelar', description: 'Usuário quer cancelar' },
        { name: 'informacoes', description: 'Usuário quer informações' },
        { name: 'outros', description: 'Outras intenções' },
      ],
      confidence_threshold: 0.7,
      save_intent_to: 'detected_intent',
      save_confidence_to: 'intent_confidence',
    },
  },
  {
    id: 'ai_knowledge_search',
    type: 'action',
    subtype: 'ai_knowledge_search',
    label: 'Knowledge Base Search',
    description: 'Busca semântica na base de conhecimento',
    icon: 'Search',
    category: 'ai',
    color: 'hsl(var(--node-ai))',
    defaultConfig: {
      type: 'ai_knowledge_search',
      query_field: 'message.body',
      match_threshold: 0.7,
      top_k: 3,
      save_results_to: 'knowledge_results',
      save_best_match_to: 'best_match_content',
    },
  },
  {
    id: 'ai_question',
    type: 'action',
    subtype: 'ai_question',
    label: 'AI Question',
    description: 'Pergunta ao usuário, aguarda resposta e extrai informações',
    icon: 'MessageCircle',
    category: 'ai',
    color: 'hsl(var(--node-ai))',
    defaultConfig: {
      type: 'ai_question',
      question_text: '',
      // Lista de campos pra IA extrair da resposta (ex: ["nome", "email"])
      extract_fields: [],
      // Hours (1-168 = 7 dias). Executor pausa execução até resposta chegar.
      timeout_hours: 24,
      // Compat com forms antigos
      save_to_custom_fields: true,
      field_mapping: {},
      wait_for_response: true,
    },
  },
  {
    id: 'ai_agent_handoff',
    type: 'condition',
    subtype: 'ai_agent_handoff',
    label: 'AI Agent Handoff',
    description: 'Transfere conversa entre agents baseado em contexto',
    icon: 'ArrowRightLeft',
    category: 'ai',
    color: 'hsl(var(--node-ai))',
    defaultConfig: {
      type: 'ai_agent_handoff',
      handoff_strategy: 'intent', // 'intent' | 'manual' | 'auto'

      // Intent-based routing (VAZIO - usuário configura)
      intent_routes: [],

      // Manual routing (baseado em variável do contexto)
      routing_variable: 'detected_intent', // Variável de contexto a usar

      // Default agent se nenhuma rota combinar (VAZIO - usuário configura)
      default_agent: '',

      // Context passthrough
      pass_conversation_history: true,
      max_history_messages: 10,

      // Metadata
      save_handoff_to: 'handoff_info',
    },
  },
];

// =================================================
// CATÁLOGO ORGANIZADO POR CATEGORIA
// =================================================

export const NODE_CATEGORIES: NodeCategory[] = [
  {
    id: 'triggers',
    label: 'Gatilhos',
    icon: 'Zap',
    items: TRIGGER_NODES,
  },
  {
    id: 'ai',
    label: 'Inteligência Artificial',
    icon: 'Bot',
    items: AI_NODES,
  },
  {
    id: 'conditions',
    label: 'Condições',
    icon: 'HelpCircle',
    items: CONDITION_NODES,
  },
  {
    id: 'actions',
    label: 'Ações',
    icon: 'CheckCircle2',
    items: ACTION_NODES,
  },
  {
    id: 'delays',
    label: 'Atrasos',
    icon: 'Timer',
    items: DELAY_NODES,
  },
  {
    id: 'advanced',
    label: 'Avançado',
    icon: 'Code',
    items: ADVANCED_NODES,
  },
  {
    id: 'utilities',
    label: 'Utilitários',
    icon: 'Settings',
    items: UTILITY_NODES,
  },
];

// =================================================
// HELPER FUNCTIONS
// =================================================

// Buscar nó por ID
export function getNodeCatalogItem(id: string): NodeCatalogItem | undefined {
  const allNodes = [
    ...TRIGGER_NODES,
    ...AI_NODES,
    ...ADVANCED_NODES,
    ...CONDITION_NODES,
    ...ACTION_NODES,
    ...DELAY_NODES,
    ...UTILITY_NODES,
  ];
  return allNodes.find((node) => node.id === id);
}

// Buscar nó por type + subtype
export function getNodeByType(type: string, subtype: string): NodeCatalogItem | undefined {
  const allNodes = [
    ...TRIGGER_NODES,
    ...AI_NODES,
    ...ADVANCED_NODES,
    ...CONDITION_NODES,
    ...ACTION_NODES,
    ...DELAY_NODES,
    ...UTILITY_NODES,
  ];
  return allNodes.find((node) => node.type === type && node.subtype === subtype);
}

// Mapa de ícones (para uso nos componentes)
export const ICON_MAP: Record<string, LucideIcon> = {
  MessageSquare,
  GitBranch,
  UserPlus,
  Tag,
  Clock,
  Webhook,
  Zap,
  HelpCircle,
  Binary,
  Filter,
  Timer,
  CheckCircle2,
  Send,
  Image,
  Briefcase,
  ArrowRight,
  UserCog,
  Plus,
  Minus,
  Play,
  Globe,
  FileText,
  Settings,
  StickyNote,
  GitMerge,
  GitCommit,
  StopCircle,
  Target,
  Bot,
  BrainCircuit,
  Search,
  MessageCircle,
  Shuffle,
  Code,
  Database,
  Columns,
  DollarSign,
  CalendarClock,
  Hash,
  CalendarX2,
  UserCheck,
  Scale,
  MessagesSquare,
  ArrowRightLeft,
  Trophy,
  PackagePlus,
  PackageMinus,
  Percent,
  Repeat,
};

// Obter ícone por nome
export function getIcon(iconName: string): LucideIcon {
  return ICON_MAP[iconName] || HelpCircle;
}

// Fase 104: filtra itens de catalogo gated por feature flag (paleta + dialog de adicionar).
export function filterCatalogItemsByFlags<T extends { featureFlag?: string }>(items: T[], isOn: (key: string) => boolean): T[] {
  return items.filter((i) => !i.featureFlag || isOn(i.featureFlag));
}

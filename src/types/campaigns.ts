// Tipos para o sistema de campanhas de marketing

import type { TemplateMapping } from '@/lib/wacl-template-send';

// Fase 99: config de template para campanha em canal oficial (whatsapp_cloud).
// null/undefined = campanha de texto livre (UazAPI, comportamento legado).
export interface CampaignTemplateConfig {
  template: {
    id: string; // id da linha whatsapp_cloud_templates_crmecoup (re-validado no Iniciar)
    name: string;
    language: string;
    category: 'MARKETING' | 'UTILITY' | 'AUTHENTICATION';
    components: Array<Record<string, unknown>>; // snapshot no momento da configuração
  };
  mapping: TemplateMapping;
}

export interface Campaign {
  id: string;
  org_id: string;
  name: string;
  description?: string;
  status: CampaignStatus;
  
  // Configuração de canal
  channel_id: string;
  channels_crmecoup?: {
    id: string;
    type: string;
    provider: string;
  };
  
  // Template da mensagem
  message_template: string;
  media_url?: string;
  media_type?: MediaType;
  template_config?: CampaignTemplateConfig | null;

  // Configuração de delay
  delay_min_seconds: number;
  delay_max_seconds: number;
  
  // Agendamento
  scheduled_at?: string;
  started_at?: string;
  completed_at?: string;
  
  // Estatísticas
  total_contacts: number;
  sent_count: number;
  failed_count: number;
  delivered_count: number;
  read_count: number;
  replied_count: number;
  
  // Fase 27-07: Templates pra automation `start_campaign`
  // Quando true, a campanha vira template reutilizável (não dispara automaticamente)
  is_template?: boolean;

  // Metadados
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface CampaignMessage {
  id: string;
  campaign_id: string;
  contact_id: string;
  
  // Conteúdo da mensagem (processado com placeholders)
  message_body: string;
  media_url?: string;
  media_type?: MediaType;
  
  // Status do envio
  status: MessageStatus;
  
  // Agendamento individual
  scheduled_at: string;
  sent_at?: string;
  
  // Resultado do envio
  provider_message_id?: string;
  error_message?: string;
  
  // Integração com conversas
  conversation_id?: string;
  
  created_at: string;
  
  // Dados relacionados
  contacts_crmecoup?: {
    id: string;
    name: string;
    phone: string;
    email?: string;
  };
}

export interface CampaignFilter {
  id: string;
  campaign_id: string;
  filter_type: FilterType;
  filter_config: FilterConfig;
  created_at: string;
}

export interface CampaignStats {
  id: string;
  campaign_id: string;
  date: string;
  hour?: number;
  sent_count: number;
  delivered_count: number;
  read_count: number;
  replied_count: number;
  failed_count: number;
  created_at: string;
}

// Enums e tipos auxiliares
export type CampaignStatus =
  | 'draft'
  | 'scheduled'
  | 'starting'
  | 'running'
  | 'paused'
  | 'completed'
  | 'cancelled';

export type MessageStatus = 
  | 'pending' 
  | 'sending' 
  | 'sent' 
  | 'delivered' 
  | 'read' 
  | 'failed' 
  | 'cancelled';

export type MediaType = 
  | 'image' 
  | 'video' 
  | 'document' 
  | 'audio';

export type FilterType = 
  | 'deals' 
  | 'contacts' 
  | 'tags' 
  | 'custom';

// Configurações de filtro
export interface FilterConfig {
  // Para filtro por estágios (PRIORIDADE)
  pipeline_id?: string; // Pipeline selecionado (obrigatório para filtro por estágios)
  stage_ids?: string[]; // Array de IDs de estágios selecionados

  // Para compatibilidade com campanhas antigas
  deal_ids?: string[]; // IDs específicos de deals (DEPRECATED - apenas para compatibilidade)
  date_range?: {
    start: string;
    end: string;
  };

  // Para filtro por contatos específicos
  contact_ids?: string[];

  // Para filtro customizado (números de telefone)
  custom_phones?: string[]; // Array de números no formato 55519999999999

  // Para filtro por tags (Fase 73-005)
  tag_ids?: string[]; // IDs de tags selecionadas
  match?: 'any' | 'all'; // Modo de match: qualquer tag (any) ou todas (all)

  // Para filtro por campo customizado (Fase 73-005)
  field?: string; // Nome do atributo em attributes_json
  op?: 'eq' | 'contains'; // Operador: igual ou contém
  value?: string; // Valor para comparar

  // Para filtro SQL customizado
  sql_condition?: string;
}

// Configuracao de janela de envio (quiet hours)
export interface SendWindowConfig {
  hour_start?: string;
  hour_end?: string;
  days_of_week?: number[];
  timezone?: string;
}

// Interfaces para formulários
export interface CreateCampaignData {
  name: string;
  description?: string;
  channel_id: string;
  message_template: string;
  media_url?: string;
  media_type?: MediaType;
  template_config?: CampaignTemplateConfig | null;
  delay_min_seconds: number;
  delay_max_seconds: number;
  scheduled_at?: string;
  is_template?: boolean;
  send_window_json?: SendWindowConfig | null;
  filters: Omit<CampaignFilter, 'id' | 'campaign_id' | 'created_at'>[];
}

export interface UpdateCampaignData extends Partial<CreateCampaignData> {
  status?: CampaignStatus;
}

export interface CampaignFormData {
  name: string;
  description: string;
  channel_id: string;
  message_template: string;
  media_file?: File;
  media_type?: MediaType;
  template_config?: CampaignTemplateConfig | null;
  delay_min_seconds: number;
  delay_max_seconds: number;
  scheduled_at?: string;
  is_template?: boolean;
  send_window_json?: SendWindowConfig | null;
  send_window_enabled?: boolean;
  send_window_hour_start?: string;
  send_window_hour_end?: string;
  send_window_days?: number[];
  media_url?: string;
  filter_type: FilterType;
  filter_config: FilterConfig;
}

// Interfaces para estatísticas e relatórios
export interface CampaignMetrics {
  total_contacts: number;
  sent_count: number;
  failed_count: number;
  delivered_count: number;
  read_count: number;
  replied_count: number;
  delivery_rate: number;
  read_rate: number;
  reply_rate: number;
  error_rate: number;
}

export interface CampaignTimeline {
  date: string;
  sent: number;
  delivered: number;
  read: number;
  replied: number;
  failed: number;
}

// Interfaces para seleção de contatos
export interface ContactSelection {
  contact_id: string;
  name: string;
  phone: string;
  email?: string;
  selected: boolean;
  contact_data: Record<string, unknown>;
}

// Interface para seleção de estágios (NOVO)
export interface StageSelection {
  stage_id: string;
  stage_name: string;
  stage_position: number;
  contact_count: number; // Quantidade de contatos neste estágio
  selected: boolean;
}

// Interface para informações do pipeline selecionado
export interface PipelineWithStages {
  pipeline_id: string;
  pipeline_name: string;
  stages: StageSelection[];
  total_contacts: number; // Total de contatos em todos os estágios
}

// DEPRECATED: Manter apenas para compatibilidade com código antigo
export interface DealSelection {
  deal_id: string;
  title: string;
  contact_name: string;
  contact_phone: string;
  pipeline_name: string;
  pipeline_id: string;
  stage_name: string;
  stage_id: string;
  value: number;
  created_at: string;
  selected: boolean;
}

// Interfaces para templates
export interface MessageTemplate {
  id: string;
  name: string;
  content: string;
  placeholders: string[];
  created_at: string;
}

export interface TemplatePlaceholder {
  key: string;
  label: string;
  description: string;
  example: string;
}

// Constantes para placeholders disponíveis
export const AVAILABLE_PLACEHOLDERS: TemplatePlaceholder[] = [
  {
    key: 'name',
    label: 'Nome',
    description: 'Nome do contato',
    example: 'João Silva'
  },
  {
    key: 'phone',
    label: 'Telefone',
    description: 'Número do telefone',
    example: '(11) 99999-9999'
  },
  {
    key: 'email',
    label: 'Email',
    description: 'Endereço de email',
    example: 'joao@exemplo.com'
  },
  {
    key: 'company',
    label: 'Empresa',
    description: 'Nome da empresa (do atributo attributes_json)',
    example: 'Tech Corp'
  },
  {
    key: 'position',
    label: 'Cargo',
    description: 'Cargo do contato (do atributo attributes_json)',
    example: 'CTO'
  }
];

// Status de campanha com cores e ícones
export const CAMPAIGN_STATUS_CONFIG = {
  draft: {
    label: 'Rascunho',
    color: 'bg-gray-100 text-gray-800',
    icon: '📝'
  },
  scheduled: {
    label: 'Agendada',
    color: 'bg-blue-100 text-blue-800',
    icon: '⏰'
  },
  starting: {
    label: 'Iniciando',
    color: 'bg-yellow-100 text-yellow-800',
    icon: '⏳'
  },
  running: {
    label: 'Em Execução',
    color: 'bg-green-100 text-green-800',
    icon: '🚀'
  },
  paused: {
    label: 'Pausada',
    color: 'bg-yellow-100 text-yellow-800',
    icon: '⏸️'
  },
  completed: {
    label: 'Concluída',
    color: 'bg-purple-100 text-purple-800',
    icon: '✅'
  },
  cancelled: {
    label: 'Cancelada',
    color: 'bg-red-100 text-red-800',
    icon: '❌'
  }
} as const;

// Status de mensagem com cores
export const MESSAGE_STATUS_CONFIG = {
  pending: {
    label: 'Pendente',
    color: 'bg-gray-100 text-gray-800'
  },
  sending: {
    label: 'Enviando',
    color: 'bg-blue-100 text-blue-800'
  },
  sent: {
    label: 'Enviada',
    color: 'bg-green-100 text-green-800'
  },
  delivered: {
    label: 'Entregue',
    color: 'bg-blue-100 text-blue-800'
  },
  read: {
    label: 'Lida',
    color: 'bg-purple-100 text-purple-800'
  },
  failed: {
    label: 'Falhou',
    color: 'bg-red-100 text-red-800'
  },
  cancelled: {
    label: 'Cancelada',
    color: 'bg-gray-100 text-gray-800'
  }
} as const;

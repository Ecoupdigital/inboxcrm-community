/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import type { NodeType } from '@/types/automation';

export interface NodeTestInputField {
  key: string;
  label: string;
  type: 'text' | 'number' | 'boolean' | 'select' | 'json' | 'textarea';
  required: boolean;
  placeholder?: string;
  options?: Array<{ label: string; value: any }>;
  defaultValue?: any;
  description?: string;
}

/**
 * Retorna os campos de entrada apropriados para testar um node específico
 */
export function getNodeTestInputFields(
  nodeType: NodeType,
  nodeSubtype: string
): NodeTestInputField[] {
  switch (nodeType) {
    case 'trigger':
      return getTriggerInputFields(nodeSubtype);
    case 'condition':
      return getConditionInputFields(nodeSubtype);
    case 'action':
      return getActionInputFields(nodeSubtype);
    case 'delay':
      return getDelayInputFields();
    case 'utility':
      return getUtilityInputFields(nodeSubtype);
    default:
      return [];
  }
}

function getTriggerInputFields(subtype: string): NodeTestInputField[] {
  switch (subtype) {
    case 'new_message':
      return [
        {
          key: 'message.body',
          label: 'Corpo da Mensagem',
          type: 'textarea',
          required: true,
          placeholder: 'Digite a mensagem...',
        },
        {
          key: 'message.direction',
          label: 'Direção',
          type: 'select',
          required: true,
          defaultValue: 'in',
          options: [
            { label: 'Entrada', value: 'in' },
            { label: 'Saída', value: 'out' },
          ],
        },
        {
          key: 'contact.phone',
          label: 'Telefone do Contato',
          type: 'text',
          required: true,
          placeholder: '+5511999999999',
        },
        {
          key: 'contact.name',
          label: 'Nome do Contato',
          type: 'text',
          required: false,
          placeholder: 'Nome do contato',
        },
        {
          key: 'channel.type',
          label: 'Tipo de Canal',
          type: 'select',
          required: false,
          defaultValue: 'whatsapp',
          options: [
            { label: 'WhatsApp', value: 'whatsapp' },
            { label: 'Instagram', value: 'instagram' },
            { label: 'Email', value: 'email' },
            { label: 'Webchat', value: 'webchat' },
          ],
        },
      ];

    case 'new_contact':
      return [
        {
          key: 'contact.name',
          label: 'Nome',
          type: 'text',
          required: true,
          placeholder: 'Nome do contato',
        },
        {
          key: 'contact.phone',
          label: 'Telefone',
          type: 'text',
          required: false,
          placeholder: '+5511999999999',
        },
        {
          key: 'contact.email',
          label: 'Email',
          type: 'text',
          required: false,
          placeholder: 'email@exemplo.com',
        },
        {
          key: 'channel.type',
          label: 'Tipo de Canal',
          type: 'select',
          required: false,
          defaultValue: 'whatsapp',
          options: [
            { label: 'WhatsApp', value: 'whatsapp' },
            { label: 'Instagram', value: 'instagram' },
            { label: 'Email', value: 'email' },
            { label: 'Webchat', value: 'webchat' },
          ],
        },
      ];

    case 'deal_stage_change':
      return [
        {
          key: 'deal.id',
          label: 'ID do Negócio',
          type: 'text',
          required: true,
          placeholder: 'deal-id',
        },
        {
          key: 'deal.title',
          label: 'Título',
          type: 'text',
          required: true,
          placeholder: 'Título do negócio',
        },
        {
          key: 'deal.value',
          label: 'Valor',
          type: 'number',
          required: false,
          placeholder: '1000',
        },
        {
          key: 'deal.stage_id',
          label: 'ID do Estágio',
          type: 'text',
          required: true,
          placeholder: 'stage-id',
        },
        {
          key: 'deal.pipeline_id',
          label: 'ID do Pipeline',
          type: 'text',
          required: false,
          placeholder: 'pipeline-id',
        },
      ];

    case 'webhook':
      return [
        {
          key: 'trigger.data',
          label: 'Dados do Webhook',
          type: 'json',
          required: true,
          placeholder: '{"key": "value"}',
        },
      ];

    default:
      return [
        {
          key: 'trigger.data',
          label: 'Dados do Trigger',
          type: 'json',
          required: false,
          placeholder: '{}',
        },
      ];
  }
}

function getConditionInputFields(subtype: string): NodeTestInputField[] {
  const baseFields: NodeTestInputField[] = [
    {
      key: 'contact.id',
      label: 'ID do Contato',
      type: 'text',
      required: false,
      placeholder: 'contact-id',
    },
    {
      key: 'contact.name',
      label: 'Nome do Contato',
      type: 'text',
      required: false,
      placeholder: 'Nome',
    },
    {
      key: 'contact.email',
      label: 'Email do Contato',
      type: 'text',
      required: false,
      placeholder: 'email@exemplo.com',
    },
    {
      key: 'contact.phone',
      label: 'Telefone do Contato',
      type: 'text',
      required: false,
      placeholder: '+5511999999999',
    },
    {
      key: 'message.body',
      label: 'Corpo da Mensagem',
      type: 'textarea',
      required: false,
      placeholder: 'Texto da mensagem',
    },
    {
      key: 'deal.value',
      label: 'Valor do Negócio',
      type: 'number',
      required: false,
      placeholder: '1000',
    },
    {
      key: 'deal.stage_id',
      label: 'ID do Estágio',
      type: 'text',
      required: false,
      placeholder: 'stage-id',
    },
  ];

  switch (subtype) {
    case 'if_else':
    case 'compare_value':
      return [
        ...baseFields,
        {
          key: 'variables.custom',
          label: 'Variáveis Customizadas',
          type: 'json',
          required: false,
          placeholder: '{"variavel": "valor"}',
          description: 'Variáveis adicionais para usar nas condições',
        },
      ];

    case 'text_contains':
    case 'text_regex':
      return [
        {
          key: 'message.body',
          label: 'Texto para Verificar',
          type: 'textarea',
          required: true,
          placeholder: 'Texto completo...',
        },
        {
          key: 'contact.name',
          label: 'Nome do Contato',
          type: 'text',
          required: false,
          placeholder: 'Nome',
        },
      ];

    case 'business_hours':
      return [
        {
          key: 'variables.current_time',
          label: 'Hora Atual (simulação)',
          type: 'text',
          required: false,
          placeholder: '14:30',
          description: 'Hora para simular (formato HH:mm)',
        },
        {
          key: 'variables.current_day',
          label: 'Dia da Semana (simulação)',
          type: 'select',
          required: false,
          options: [
            { label: 'Domingo', value: 0 },
            { label: 'Segunda', value: 1 },
            { label: 'Terça', value: 2 },
            { label: 'Quarta', value: 3 },
            { label: 'Quinta', value: 4 },
            { label: 'Sexta', value: 5 },
            { label: 'Sábado', value: 6 },
          ],
        },
      ];

    case 'contact_attribute':
      return [
        {
          key: 'contact.id',
          label: 'ID do Contato',
          type: 'text',
          required: true,
          placeholder: 'contact-id',
        },
        {
          key: 'contact.attributes_json',
          label: 'Atributos do Contato',
          type: 'json',
          required: false,
          placeholder: '{"atributo": "valor"}',
        },
      ];

    case 'deal_value':
      return [
        {
          key: 'deal.id',
          label: 'ID do Negócio',
          type: 'text',
          required: true,
          placeholder: 'deal-id',
        },
        {
          key: 'deal.value',
          label: 'Valor do Negócio',
          type: 'number',
          required: true,
          placeholder: '1000',
        },
      ];

    default:
      return baseFields;
  }
}

function getActionInputFields(subtype: string): NodeTestInputField[] {
  const baseFields: NodeTestInputField[] = [
    {
      key: 'contact.id',
      label: 'ID do Contato',
      type: 'text',
      required: false,
      placeholder: 'contact-id',
    },
    {
      key: 'contact.phone',
      label: 'Telefone',
      type: 'text',
      required: false,
      placeholder: '+5511999999999',
    },
    {
      key: 'contact.name',
      label: 'Nome',
      type: 'text',
      required: false,
      placeholder: 'Nome do contato',
    },
    {
      key: 'channel.id',
      label: 'ID do Canal',
      type: 'text',
      required: false,
      placeholder: 'channel-id',
    },
  ];

  switch (subtype) {
    case 'send_message':
    case 'send_message_media':
      return [
        ...baseFields,
        {
          key: 'channel.type',
          label: 'Tipo de Canal',
          type: 'select',
          required: false,
          defaultValue: 'whatsapp',
          options: [
            { label: 'WhatsApp', value: 'whatsapp' },
            { label: 'Instagram', value: 'instagram' },
            { label: 'Email', value: 'email' },
            { label: 'Webchat', value: 'webchat' },
          ],
        },
        {
          key: 'variables.message_template',
          label: 'Template da Mensagem',
          type: 'textarea',
          required: false,
          placeholder: 'Olá {{contact.name}}!',
          description: 'Use {{variavel}} para interpolação',
        },
      ];

    case 'create_deal':
      return [
        {
          key: 'contact.id',
          label: 'ID do Contato',
          type: 'text',
          required: true,
          placeholder: 'contact-id',
        },
        {
          key: 'deal.pipeline_id',
          label: 'ID do Pipeline',
          type: 'text',
          required: false,
          placeholder: 'pipeline-id',
        },
        {
          key: 'deal.stage_id',
          label: 'ID do Estágio',
          type: 'text',
          required: false,
          placeholder: 'stage-id',
        },
        {
          key: 'variables.deal_title',
          label: 'Título do Negócio',
          type: 'text',
          required: false,
          placeholder: 'Título',
        },
        {
          key: 'variables.deal_value',
          label: 'Valor',
          type: 'number',
          required: false,
          placeholder: '1000',
        },
      ];

    case 'update_contact':
      return [
        {
          key: 'contact.id',
          label: 'ID do Contato',
          type: 'text',
          required: true,
          placeholder: 'contact-id',
        },
        {
          key: 'contact.attributes_json',
          label: 'Atributos para Atualizar',
          type: 'json',
          required: false,
          placeholder: '{"campo": "valor"}',
        },
      ];

    case 'add_tag':
    case 'remove_tag':
      return [
        {
          key: 'contact.id',
          label: 'ID do Contato',
          type: 'text',
          required: false,
          placeholder: 'contact-id',
        },
        {
          key: 'deal.id',
          label: 'ID do Negócio',
          type: 'text',
          required: false,
          placeholder: 'deal-id',
        },
        {
          key: 'variables.tag_name',
          label: 'Nome da Tag',
          type: 'text',
          required: true,
          placeholder: 'tag-name',
        },
      ];

    case 'webhook_http':
      return [
        {
          key: 'variables.webhook_url',
          label: 'URL do Webhook',
          type: 'text',
          required: false,
          placeholder: 'https://exemplo.com/webhook',
        },
        {
          key: 'variables.webhook_body',
          label: 'Corpo da Requisição',
          type: 'json',
          required: false,
          placeholder: '{"key": "value"}',
        },
      ];

    default:
      return baseFields;
  }
}

function getDelayInputFields(): NodeTestInputField[] {
  return [
    {
      key: 'variables.current_time',
      label: 'Hora Atual (simulação)',
      type: 'text',
      required: false,
      placeholder: '14:30',
      description: 'Hora para simular (formato HH:mm)',
    },
  ];
}

function getUtilityInputFields(_subtype: string): NodeTestInputField[] {
  return [
    {
      key: 'variables.note',
      label: 'Nota',
      type: 'textarea',
      required: false,
      placeholder: 'Texto da nota...',
    },
  ];
}


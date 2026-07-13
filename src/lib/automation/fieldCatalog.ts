import type { CustomField } from '@/hooks/useCustomFields';
import type { UpstreamOutput } from '@/lib/automation/nodeOutputs';

// Catálogo de campos do CRM disponíveis no contexto de execução das automações.
// IMPORTANTE: os caminhos aqui precisam casar com o que o automation-executor monta
// em ExecutionContext (contact/deal/message/conversation são row_to_json da linha real;
// channel_type fica na raiz do contexto). Oferecer um campo que não existe no contexto
// recria justamente o bug que esta lista resolve: condição que nunca casa, silenciosa.

export interface FieldOption {
  label: string;
  value: string;
  description?: string;
}

export interface FieldGroup {
  category: string;
  options: FieldOption[];
  /** Raiz do contexto que este grupo lê (contact/deal/message/...). Usado para filtrar por gatilho. */
  root?: string;
}

// Campos padrão legíveis em condições (if_else, switch). Caminho com notação de ponto
// a partir da raiz do contexto. Subconjunto curado das colunas reais; o restante e os
// caminhos aninhados continuam acessíveis pela digitação manual do picker.
export const CONDITION_FIELD_GROUPS: FieldGroup[] = [
  {
    category: 'Contato',
    root: 'contact',
    options: [
      { label: 'Nome', value: 'contact.name', description: 'Nome do contato' },
      { label: 'Email', value: 'contact.email', description: 'Email do contato' },
      { label: 'Telefone', value: 'contact.phone', description: 'Telefone do contato' },
      { label: 'ID do contato', value: 'contact.id', description: 'Identificador único' },
    ],
  },
  {
    category: 'Negócio',
    root: 'deal',
    options: [
      { label: 'Título', value: 'deal.title', description: 'Título do negócio' },
      { label: 'Valor', value: 'deal.value', description: 'Valor monetário do negócio' },
      { label: 'Estágio (ID)', value: 'deal.stage_id', description: 'Estágio atual no pipeline' },
      { label: 'Pipeline (ID)', value: 'deal.pipeline_id', description: 'Pipeline do negócio' },
      { label: 'Intenção', value: 'deal.intent', description: 'Intenção registrada' },
      { label: 'Desfecho', value: 'deal.outcome', description: 'Resultado do negócio' },
    ],
  },
  {
    category: 'Mensagem',
    root: 'message',
    options: [
      { label: 'Corpo da mensagem', value: 'message.body', description: 'Texto da mensagem' },
      { label: 'Direção', value: 'message.direction', description: 'in (recebida) ou out (enviada)' },
      { label: 'Tipo de mídia', value: 'message.media_type', description: 'image, audio, video, etc' },
    ],
  },
  {
    category: 'Conversa',
    root: 'conversation',
    options: [
      { label: 'Status', value: 'conversation.status', description: 'open, closed, etc' },
      { label: 'Prioridade', value: 'conversation.priority', description: 'Prioridade da conversa' },
      { label: 'Plataforma', value: 'conversation.platform', description: 'whatsapp, instagram, etc' },
    ],
  },
  {
    category: 'Canal',
    root: 'channel_type',
    options: [
      { label: 'Tipo do canal', value: 'channel_type', description: 'whatsapp, whatsapp_cloud, ig' },
    ],
  },
];

// Raízes de contexto que cada gatilho injeta de fato (verificado nas migrations dos
// triggers e em ExecutionContext do automation-executor). Gatilhos não mapeados
// (scheduled/webhook/manual) têm contexto variável → não filtramos (mostra tudo).
const TRIGGER_CONTEXT_ROOTS: Record<string, string[]> = {
  new_message: ['contact', 'message', 'conversation', 'channel_type'],
  new_contact: ['contact'],
  // Fase 85 Onda 7: deal_created removido (gatilho fantasma).
  deal_stage_change: ['contact', 'deal'],
  tag_added: ['contact'],
};

// Resolve as raízes disponíveis para o conjunto de gatilhos da automação.
// Retorna null quando não dá para restringir com segurança (sem gatilho conhecido,
// ou algum gatilho de contexto variável) — nesse caso o picker mostra todos os grupos.
function resolveTriggerRoots(triggerSubtypes?: string[]): Set<string> | null {
  if (!triggerSubtypes || triggerSubtypes.length === 0) return null;
  const roots = new Set<string>();
  for (const subtype of triggerSubtypes) {
    const mapped = TRIGGER_CONTEXT_ROOTS[subtype];
    if (!mapped) return null; // gatilho de contexto variável → não restringe
    mapped.forEach((r) => roots.add(r));
  }
  return roots;
}

const contactCustomFields = (customFields: CustomField[]) =>
  customFields.filter((f) => f.entity_type === 'lead');

const dealCustomFields = (customFields: CustomField[]) =>
  customFields.filter((f) => f.entity_type === 'deal');

const customFieldOption = (f: CustomField, valuePrefix = ''): FieldOption => ({
  label: f.name,
  value: `${valuePrefix}${f.name}`,
  description: f.description || 'Campo personalizado',
});

// Grupos para condições: campos padrão + campos personalizados da org.
// Custom fields ficam em attributes_json, então o caminho de leitura é
// contact.attributes_json.<nome> / deal.attributes_json.<nome>.
// Quando triggerSubtypes é informado, filtra os grupos para as raízes que o gatilho
// realmente injeta — campos vindos de nós anteriores continuam acessíveis via manual.
// COND-05 (100-02): upstreamOutputs (BFS reverso sobre os nós anteriores no canvas)
// vira um grupo "Saídas de nós anteriores" com o caminho real variables.<nome> —
// resolve em getValueFromContext/evaluateCondition igual a qualquer outra variável.
export function buildConditionFieldGroups(
  customFields: CustomField[],
  triggerSubtypes?: string[],
  upstreamOutputs?: UpstreamOutput[]
): FieldGroup[] {
  const roots = resolveTriggerRoots(triggerSubtypes);
  const include = (root?: string) => roots === null || (root != null && roots.has(root));

  const groups = CONDITION_FIELD_GROUPS.filter((g) => include(g.root)).map((g) => ({
    ...g,
    options: [...g.options],
  }));

  const contactCustom = contactCustomFields(customFields);
  if (contactCustom.length > 0 && include('contact')) {
    groups.push({
      category: 'Contato · personalizados',
      root: 'contact',
      options: contactCustom.map((f) => customFieldOption(f, 'contact.attributes_json.')),
    });
  }

  const dealCustom = dealCustomFields(customFields);
  if (dealCustom.length > 0 && include('deal')) {
    groups.push({
      category: 'Negócio · personalizados',
      root: 'deal',
      options: dealCustom.map((f) => customFieldOption(f, 'deal.attributes_json.')),
    });
  }

  if (upstreamOutputs?.length) {
    groups.push({
      category: 'Saídas de nós anteriores',
      root: 'variables',
      options: upstreamOutputs.map((o) => ({
        label: `${o.nodeLabel} · ${o.name}`,
        value: `variables.${o.name}`,
        description: o.note ? `${o.note} (tipo: ${o.sampleType})` : `tipo: ${o.sampleType}`,
      })),
    });
  }

  return groups;
}

// Colunas do contato que o executor grava direto (whitelist em update_contact).
// Mantém paridade com ALLOWED no automation-executor (name/email/phone/avatar_url).
const CONTACT_WRITABLE_COLUMNS: FieldOption[] = [
  { label: 'Nome', value: 'name', description: 'Nome do contato' },
  { label: 'Email', value: 'email', description: 'Email do contato' },
  { label: 'Telefone', value: 'phone', description: 'Telefone do contato' },
];

// Grupos para "Atualizar Contato": colunas graváveis + campos personalizados do contato.
// O executor grava colunas da whitelist direto e qualquer outra chave em attributes_json,
// então o valor do campo personalizado é o nome puro (sem prefixo).
export function buildContactWriteGroups(customFields: CustomField[]): FieldGroup[] {
  const groups: FieldGroup[] = [{ category: 'Contato', options: [...CONTACT_WRITABLE_COLUMNS] }];

  const contactCustom = contactCustomFields(customFields);
  if (contactCustom.length > 0) {
    groups.push({
      category: 'Personalizados',
      options: contactCustom.map((f) => customFieldOption(f)),
    });
  }

  return groups;
}

// Opções de nome de campo personalizado para update_custom_field, por entidade alvo.
// O executor usa field_name como chave dentro de attributes_json, logo o valor é o nome puro.
export function buildCustomFieldGroups(
  customFields: CustomField[],
  target: 'contact' | 'deal'
): FieldGroup[] {
  const source = target === 'deal' ? dealCustomFields(customFields) : contactCustomFields(customFields);
  if (source.length === 0) return [];
  return [
    {
      category: target === 'deal' ? 'Campos do negócio' : 'Campos do contato',
      options: source.map((f) => customFieldOption(f)),
    },
  ];
}

// Catálogo central de feature flags por organização.
// Toda flag nasce default OFF. Settings > Recursos lista estas chaves.
// As ondas seguintes do loop de melhorias consomem estas constantes.

export interface FeatureFlagDef {
  key: string;
  label: string;
  description: string;
  wave: number; // onda do loop de melhorias que consome a flag
}

export const FEATURE_FLAGS = {
  campaigns_unified_engine: {
    key: 'campaigns_unified_engine',
    label: 'Motor unificado de campanhas',
    description: 'Unifica Campanhas e Impulsos num motor único de envio (fila persistente, rate limit, pause/resume). Onda 4.',
    wave: 4,
  },
  inapp_notifications: {
    key: 'inapp_notifications',
    label: 'Notificações in-app',
    description: 'Sino de notificações, contador no título da aba e som. Onda 7.',
    wave: 7,
  },
  interactive_messages: {
    key: 'interactive_messages',
    label: 'Mensagens interativas',
    description: 'Botões de resposta no envio de WhatsApp: nós Enviar Mensagem (Fase 104) e Enviar Template (Fase 107) das automações. Consumida pelo automation-executor (server-side) e pelo editor dos dois nós (ActionConfigForm).',
    wave: 7,
  },
  // Fase 70-06 (INBOX-MEL-09): fan-out de instancia compartilhada entre orgs
  // Default OFF: com flag OFF o comportamento e identico ao atual (primeira org casada recebe).
  // Ativar por org secundaria para que ela tambem receba mensagens da instancia compartilhada.
  inbox_fanout_shared_instance: {
    key: 'inbox_fanout_shared_instance',
    label: 'Fan-out de instância WhatsApp compartilhada',
    description: 'Quando uma instância UazAPI é usada por 2+ organizações, entrega (clona) cada mensagem recebida para todas as orgs com esta flag ligada. Default OFF: só a primeira org recebe. Onda 1 (Inbox).',
    wave: 1,
  },
  contacts_unified_tags: {
    key: 'contacts_unified_tags',
    label: 'Tags unificadas em Contatos',
    description: 'Faz Contatos (form, filtro, tabela, detalhe, export) ler/gravar tags pelo sistema relacional (contact_tags) em vez de attributes_json. Onda 3.',
    wave: 3,
  },
  // RV-001 (perf): desliga o full-load de TODAS as conversas no inbox. A lista, counts e
  // nav já rodam 100% server-side (list_conversations_page + get_conversation_counts). Default
  // OFF = idêntico ao atual. Ligar reduz tráfego/tempo em orgs com muitas conversas.
  inbox_paged_only: {
    key: 'inbox_paged_only',
    label: 'Inbox 100% paginado (sem full-load)',
    description: 'Remove o carregamento de todas as conversas de uma vez. Lista, contadores e navegação passam a vir só do servidor (paginação por cursor). Default OFF. Recomendado para organizações com milhares de conversas. Onda 1 (perf).',
    wave: 1,
  },
  // Fase 104 (Onda 1): nó composto conversation no editor de automações.
  conversation_node: {
    key: 'conversation_node',
    label: 'Bloco de conversa (automações)',
    description: 'Nó composto de conversa no editor de automações: sequência de mensagens, botões de resposta, entrada do usuário com timeout, áudio e arquivo num único bloco. Fase 104.',
    wave: 104,
  },
} satisfies Record<string, FeatureFlagDef>;

// `satisfies` (em vez de anotação `: Record<...>`) preserva as chaves literais,
// então FeatureFlagKey é a união real ('campaigns_unified_engine' | ...), dando
// autocomplete e erro de compilação em typo nas ondas que consomem as flags (RV-001).
export type FeatureFlagKey = keyof typeof FEATURE_FLAGS;

export const FEATURE_FLAG_KEYS = Object.keys(FEATURE_FLAGS) as FeatureFlagKey[];

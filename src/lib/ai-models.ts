// =====================================================
// AI MODELS CONFIGURATION
// Lista de modelos disponíveis por provider
// =====================================================

export interface AIModel {
  id: string;
  name: string;
  description: string;
  contextWindow: number;
  costPer1kInput: number;
  costPer1kOutput: number;
}

export const AI_MODELS = {
  openai: [
    {
      id: 'gpt-4.1',
      name: 'GPT-4.1',
      description: 'Modelo mais capaz, multimodal (recomendado)',
      contextWindow: 1047576,
      costPer1kInput: 0.002,
      costPer1kOutput: 0.008,
    },
    {
      id: 'gpt-4.1-mini',
      name: 'GPT-4.1 Mini',
      description: 'Rapido e economico',
      contextWindow: 1047576,
      costPer1kInput: 0.0004,
      costPer1kOutput: 0.0016,
    },
    {
      id: 'gpt-4.1-nano',
      name: 'GPT-4.1 Nano',
      description: 'Ultra economico para tarefas simples',
      contextWindow: 1047576,
      costPer1kInput: 0.0001,
      costPer1kOutput: 0.0004,
    },
    {
      id: 'o4-mini',
      name: 'o4-mini',
      description: 'Raciocinio avancado, economico',
      contextWindow: 200000,
      costPer1kInput: 0.0011,
      costPer1kOutput: 0.0044,
    },
    {
      id: 'gpt-4o',
      name: 'GPT-4o',
      description: 'Multimodal rapido (anterior)',
      contextWindow: 128000,
      costPer1kInput: 0.005,
      costPer1kOutput: 0.015,
    },
    {
      id: 'gpt-4o-mini',
      name: 'GPT-4o Mini',
      description: 'Economico (anterior)',
      contextWindow: 128000,
      costPer1kInput: 0.00015,
      costPer1kOutput: 0.0006,
    },
  ],
  claude: [
    {
      id: 'claude-sonnet-4-6',
      name: 'Claude Sonnet 4.6',
      description: 'Melhor equilibrio velocidade/inteligencia (recomendado)',
      contextWindow: 1000000,
      costPer1kInput: 0.003,
      costPer1kOutput: 0.015,
    },
    {
      id: 'claude-opus-4-7',
      name: 'Claude Opus 4.7',
      description: 'Maximo: raciocinio complexo e coding agentico',
      contextWindow: 1000000,
      costPer1kInput: 0.005,
      costPer1kOutput: 0.025,
    },
    {
      id: 'claude-haiku-4-5',
      name: 'Claude Haiku 4.5',
      description: 'Mais rapido e economico',
      contextWindow: 200000,
      costPer1kInput: 0.001,
      costPer1kOutput: 0.005,
    },
    {
      id: 'claude-3-5-sonnet-20241022',
      name: 'Claude 3.5 Sonnet (legacy)',
      description: 'Migrar para Sonnet 4.6',
      contextWindow: 200000,
      costPer1kInput: 0.003,
      costPer1kOutput: 0.015,
    },
  ],
  gemini: [
    {
      id: 'gemini-2.5-flash',
      name: 'Gemini 2.5 Flash',
      description: 'Rapido e economico com function calling (recomendado)',
      contextWindow: 1000000,
      costPer1kInput: 0.00015,
      costPer1kOutput: 0.0006,
    },
    {
      id: 'gemini-2.5-pro',
      name: 'Gemini 2.5 Pro',
      description: 'Maxima capacidade',
      contextWindow: 1000000,
      costPer1kInput: 0.00125,
      costPer1kOutput: 0.01,
    },
    {
      id: 'gemini-2.0-flash',
      name: 'Gemini 2.0 Flash',
      description: 'Rapido com function calling',
      contextWindow: 1000000,
      costPer1kInput: 0.0001,
      costPer1kOutput: 0.0004,
    },
    {
      id: 'gemini-1.5-flash',
      name: 'Gemini 1.5 Flash (legacy)',
      description: 'Versao anterior',
      contextWindow: 1000000,
      costPer1kInput: 0.000075,
      costPer1kOutput: 0.0003,
    },
    {
      id: 'gemini-1.5-pro',
      name: 'Gemini 1.5 Pro (legacy)',
      description: 'Versao anterior',
      contextWindow: 2000000,
      costPer1kInput: 0.00125,
      costPer1kOutput: 0.005,
    },
  ],
} as const;

export type AIProvider = keyof typeof AI_MODELS;

export function getModelsByProvider(provider: AIProvider): AIModel[] {
  return [...(AI_MODELS[provider] || [])] as unknown as AIModel[];
}

export function getDefaultModel(provider: AIProvider): string {
  const models = getModelsByProvider(provider);
  // Retorna o modelo recomendado (primeiro da lista)
  return models[0]?.id || '';
}

export function getModelInfo(provider: AIProvider, modelId: string): AIModel | undefined {
  const models = getModelsByProvider(provider);
  return models.find((m) => m.id === modelId);
}

export function formatCost(cost: number): string {
  if (cost === 0) return 'Grátis';
  if (cost < 0.001) return `$${(cost * 1000).toFixed(4)}/M`;
  return `$${cost.toFixed(3)}/1K`;
}

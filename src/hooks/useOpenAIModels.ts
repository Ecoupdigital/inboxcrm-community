import { useAIModels } from './useAIModels';

export interface OpenAIModel {
  id: string;
  object: string;
  created: number;
  owned_by: string;
}

/**
 * Fase 75-01: wrapper fino sobre useAIModels('openai') — backward-compat para
 * CreateAgentDialog e demais consumidores que esperam o shape OpenAIModel.
 */
export function useOpenAIModels() {
  const { models, loading, error, getModelLabel } = useAIModels('openai');
  const mapped: OpenAIModel[] = models.map((m) => ({
    id: m.id,
    object: 'model',
    created: 0,
    owned_by: 'openai',
  }));
  return { models: mapped, loading, error, getModelLabel, refetch: () => {} };
}

import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

export type AIProviderName = 'openai' | 'claude' | 'gemini';
export interface AIModelOption {
  id: string;
  provider: AIProviderName;
}

// Fallback determinístico (só nomes de modelo — nenhuma key exposta).
const FALLBACK_MODELS: Record<AIProviderName, string[]> = {
  openai: ['gpt-4.1', 'gpt-4.1-mini', 'gpt-4.1-nano', 'o4-mini', 'gpt-4o', 'gpt-4o-mini'],
  claude: ['claude-3-5-sonnet-latest', 'claude-3-5-haiku-latest', 'claude-3-opus-latest'],
  gemini: ['gemini-1.5-pro', 'gemini-1.5-flash', 'gemini-2.0-flash'],
};

const OPENAI_LABELS: Record<string, string> = {
  'gpt-4.1': 'GPT-4.1 (recomendado)',
  'gpt-4.1-mini': 'GPT-4.1 Mini (rapido)',
  'gpt-4.1-nano': 'GPT-4.1 Nano (ultra economico)',
  'o4-mini': 'o4-mini (raciocinio)',
  'gpt-4o': 'GPT-4o',
  'gpt-4o-mini': 'GPT-4o Mini',
};

export function getModelLabel(modelId: string): string {
  return OPENAI_LABELS[modelId] || modelId;
}

/**
 * Fase 75-01: hook React Query de modelos por provider (substitui useOpenAIModels,
 * que era hardcoded 'openai'). Base do seletor multi-provider (75-03). Nunca expõe
 * keys — busca via edge function list-ai-models; fallback determinístico se falhar.
 */
export function useAIModels(provider: AIProviderName) {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;

  const { data: models = [], isLoading: loading, error } = useQuery({
    queryKey: ['ai-models', orgId, provider],
    enabled: !!orgId,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<AIModelOption[]> => {
      const { data, error: fnError } = await supabase.functions.invoke('list-ai-models', {
        body: { org_id: orgId, provider },
      });
      if (fnError) throw fnError;
      if (!data?.success || !Array.isArray(data.models) || data.models.length === 0) {
        throw new Error(data?.error || 'Erro ao buscar modelos');
      }
      return data.models.map((m: { id: string }) => ({ id: m.id, provider }));
    },
  });

  const effectiveModels: AIModelOption[] =
    error && models.length === 0
      ? FALLBACK_MODELS[provider].map((id) => ({ id, provider }))
      : models;

  return {
    models: effectiveModels,
    loading,
    error: error ? (error as Error).message : null,
    getModelLabel,
  };
}

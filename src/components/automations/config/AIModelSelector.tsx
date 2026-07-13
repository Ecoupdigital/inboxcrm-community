import { useEffect, useState } from 'react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { FormControl, FormDescription, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { getModelsByProvider, formatCost, type AIProvider } from '@/lib/ai-models';
import { Badge } from '@/components/ui/badge';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { supabase } from '@/integrations/supabase/client';
import { Loader2 } from 'lucide-react';

interface AIModelSelectorProps {
  provider: AIProvider;
  value?: string;
  onChange: (value: string) => void;
  label?: string;
  description?: string;
}

export function AIModelSelector({
  provider,
  value,
  onChange,
  label = 'Modelo',
  description,
}: AIModelSelectorProps) {
  const { currentOrganization } = useOrganizationContext();
  const [configuredModel, setConfiguredModel] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Buscar configuração do provider da organização
  useEffect(() => {
    const fetchConfiguredModel = async () => {
      if (!currentOrganization?.id) {
        setIsLoading(false);
        return;
      }

      try {
        const { data, error } = await supabase
          .from('ai_configurations_crmecoup')
          .select('model_name')
          .eq('org_id', currentOrganization.id)
          .eq('provider', provider)
          .eq('is_active', true)
          .single();

        if (error) {
          setConfiguredModel(null);
        } else if (data) {
          setConfiguredModel(data.model_name);
        }
      } catch (error) {
        console.error('Error fetching configured model:', error);
        setConfiguredModel(null);
      } finally {
        setIsLoading(false);
      }
    };

    fetchConfiguredModel();
  }, [currentOrganization?.id, provider]);

  const models = getModelsByProvider(provider);

  if (!models || models.length === 0) {
    return null;
  }

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 p-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Carregando modelos configurados...
      </div>
    );
  }

  // Se não há configuração para este provider, mostrar aviso
  if (!configuredModel) {
    return (
      <div className="rounded-lg border border-yellow-200 bg-yellow-50 p-3">
        <p className="text-sm text-yellow-800">
          ⚠️ Provider <strong>{provider}</strong> não configurado.
        </p>
        <p className="text-xs text-yellow-700 mt-1">
          Configure o provider em <strong>Configurações de IA</strong> para usar modelos específicos.
        </p>
      </div>
    );
  }

  // Usar o modelo configurado como padrão
  const defaultValue = value || configuredModel;

  return (
    <FormItem>
      <FormLabel>{label}</FormLabel>
      <Select onValueChange={onChange} value={defaultValue}>
        <FormControl>
          <SelectTrigger>
            <SelectValue placeholder="Usando modelo configurado" />
          </SelectTrigger>
        </FormControl>
        <SelectContent>
          {/* Sempre mostrar o modelo configurado primeiro */}
          <SelectItem key={configuredModel} value={configuredModel}>
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200">
                Configurado
              </Badge>
              <span className="font-medium">{configuredModel}</span>
            </div>
          </SelectItem>

          {/* Mostrar outros modelos disponíveis */}
          {models
            .filter((model) => model.id !== configuredModel)
            .map((model) => (
              <SelectItem key={model.id} value={model.id}>
                <div className="flex items-center justify-between w-full gap-4">
                  <div className="flex flex-col items-start">
                    <span className="font-medium">{model.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {model.description}
                    </span>
                  </div>
                  <div className="flex gap-1">
                    {model.costPer1kInput === 0 ? (
                      <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200">
                        Grátis
                      </Badge>
                    ) : (
                      <>
                        <Badge variant="outline" className="text-xs">
                          In: {formatCost(model.costPer1kInput)}
                        </Badge>
                        <Badge variant="outline" className="text-xs">
                          Out: {formatCost(model.costPer1kOutput)}
                        </Badge>
                      </>
                    )}
                  </div>
                </div>
              </SelectItem>
            ))}
        </SelectContent>
      </Select>
      {description && <FormDescription>{description}</FormDescription>}
      {configuredModel && (
        <FormDescription>
          Modelo padrão configurado: <strong>{configuredModel}</strong>
        </FormDescription>
      )}
      <FormMessage />
    </FormItem>
  );
}

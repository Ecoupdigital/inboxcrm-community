/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import React, { useState } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Separator } from '@/components/ui/separator';
import { toast } from 'sonner';
import { Brain, Key, DollarSign, Activity, Plus, Trash2, Check, RefreshCw } from 'lucide-react';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { supabase } from '@/integrations/supabase/client';
import { getModelsByProvider, getDefaultModel, type AIProvider } from '@/lib/ai-models';
import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { useConfirm } from '@/hooks/useConfirm';
import { AIUsageDashboard } from '@/components/ai-hub/AIUsageDashboard';

export default function AISettings() {
  const { currentOrganization } = useOrganizationContext();
  const usageDashboardEnabled = useFeatureFlag('ai_usage_dashboard');
  const [isLoading, setIsLoading] = useState(false);
  const [configs, setConfigs] = useState<any[]>([]);
  const [newProvider, setNewProvider] = useState('openai');
  const [newApiKey, setNewApiKey] = useState('');
  const [newModel, setNewModel] = useState('');
  const [availableModels, setAvailableModels] = useState<any[]>([]);
  const [isFetchingModels, setIsFetchingModels] = useState(false);
  const [newEmbeddingModel, setNewEmbeddingModel] = useState('text-embedding-3-small');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ model_name: '', default_temperature: 0.7, default_max_tokens: 1000, embedding_model: '' });

  // Buscar modelos disponiveis via Edge Function (server-side, sem expor keys)
  const fetchAvailableModels = async () => {
    if (!currentOrganization?.id) {
      toast.error('Nenhuma organização selecionada');
      return;
    }

    setIsFetchingModels(true);
    try {
      const { data, error } = await supabase.functions.invoke('list-ai-models', {
        body: { org_id: currentOrganization.id, provider: newProvider },
      });

      if (error) throw error;
      if (!data?.success) throw new Error(data?.error || 'Erro ao buscar modelos');

      const models = data.models.map((m: any) => ({ id: m.id, name: m.name }));
      setAvailableModels(models);
      toast.success(`${models.length} modelo(s) encontrado(s)${data.source === 'static' ? ' (lista estatica)' : ''}`);

      if (models.length > 0 && !newModel) {
        setNewModel(models[0].id);
      }
    } catch (error: any) {
      console.error('Error fetching models:', error);
      toast.error(error.message || 'Erro ao buscar modelos');
      // Fallback para lista estatica local
      const fallbackModels = getModelsByProvider(newProvider as AIProvider);
      setAvailableModels(fallbackModels.map(m => ({ id: m.id, name: m.name })));
    } finally {
      setIsFetchingModels(false);
    }
  };

  // Carregar configurações existentes
  const loadConfigs = async () => {
    if (!currentOrganization?.id) return;

    const { data, error } = await supabase
      .from('ai_configurations_crmecoup')
      .select('*')
      .eq('org_id', currentOrganization.id)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Error loading AI configs:', error);
      toast.error('Erro ao carregar configurações');
      return;
    }

    setConfigs(data || []);
  };

  // Adicionar nova configuracao via Edge Function (encripta key server-side)
  const handleAddConfig = async () => {
    if (!currentOrganization?.id) {
      toast.error('Nenhuma organização selecionada. Selecione uma organização primeiro.');
      return;
    }

    if (!newApiKey || newApiKey.trim() === '') {
      toast.error('Insira a API Key');
      return;
    }

    // Fase 68-05 IA-19: impedir salvar com model vazio (evita provider claude + model gpt)
    if (!newModel || newModel.trim() === '') {
      toast.error('Busque e selecione um modelo do provider antes de salvar');
      return;
    }

    setIsLoading(true);
    try {
      const modelToUse = newModel;

      const { data, error } = await supabase.functions.invoke('save-ai-config', {
        body: {
          org_id: currentOrganization.id,
          provider: newProvider,
          api_key: newApiKey,
          model_name: modelToUse,
          embedding_model: newProvider === 'openai' ? newEmbeddingModel : undefined,
          default_temperature: 0.7,
          default_max_tokens: 1000,
        },
      });

      // Erro real (validação 400, RLS 403, etc) vem no body como { error }.
      // SDK seta `error` com mensagem genérica "non-2xx status code" — preferir body.
      const realError = (data && typeof data === 'object' && 'error' in data) ? (data as { error?: string }).error : null;
      if (realError) throw new Error(realError);
      if (error) throw new Error((error as Error).message || 'Erro ao salvar configuracao');
      if (!data?.success) throw new Error('Erro ao salvar configuracao');

      toast.success('Configuracao adicionada com sucesso!');
      setNewApiKey('');
      setNewModel('');
      setNewEmbeddingModel('text-embedding-3-small');
      setAvailableModels([]);
      loadConfigs();
    } catch (error: any) {
      console.error('Error adding config:', error);
      toast.error(error.message || 'Erro ao adicionar configuracao');
    } finally {
      setIsLoading(false);
    }
  };

  const { confirm, ConfirmDialog } = useConfirm();

  // Remover configuração
  const handleDeleteConfig = async (id: string) => {
    if (
      !(await confirm({
        title: "Remover configuração de IA",
        description: "Tem certeza que deseja remover esta configuração?",
        confirmText: "Remover",
        destructive: true,
      }))
    )
      return;

    const { error } = await supabase
      .from('ai_configurations_crmecoup')
      .delete()
      .eq('id', id);

    if (error) {
      toast.error('Erro ao remover configuração');
      return;
    }

    toast.success('Configuração removida');
    loadConfigs();
  };

  // Toggle ativo/inativo
  const handleToggleActive = async (id: string, currentState: boolean) => {
    const { error } = await supabase
      .from('ai_configurations_crmecoup')
      .update({ is_active: !currentState })
      .eq('id', id);

    if (error) {
      toast.error('Erro ao atualizar configuração');
      return;
    }

    toast.success(!currentState ? 'Configuração ativada' : 'Configuração desativada');
    loadConfigs();
  };

  // Função getDefaultModel removida - agora vem de @/lib/ai-models

  // Editar configuração existente
  const handleStartEdit = (config: any) => {
    setEditingId(config.id);
    setEditForm({
      model_name: config.model_name,
      default_temperature: config.default_temperature,
      default_max_tokens: config.default_max_tokens,
      embedding_model: config.embedding_model || '',
    });
  };

  const handleSaveEdit = async (id: string) => {
    const { error } = await supabase
      .from('ai_configurations_crmecoup')
      .update({
        model_name: editForm.model_name,
        default_temperature: editForm.default_temperature,
        default_max_tokens: editForm.default_max_tokens,
        embedding_model: editForm.embedding_model || null,
      })
      .eq('id', id);

    if (error) {
      toast.error('Erro ao atualizar configuracao');
      return;
    }

    toast.success('Configuracao atualizada');
    setEditingId(null);
    loadConfigs();
  };

  const getProviderTokenClasses = (provider: string) => {
    switch (provider) {
      case 'openai':
        return 'bg-success/15 text-success border border-success/30';
      case 'claude':
        return 'bg-primary/15 text-primary-accessible border border-primary/30';
      case 'gemini':
        return 'bg-info/15 text-info border border-info/30';
      default:
        return 'bg-muted text-muted-foreground border border-border/40';
    }
  };

  // Carregar configs na montagem
  React.useEffect(() => {
    loadConfigs();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentOrganization?.id]);

  return (
    <AppLayout title="Configurações de IA">
      <div className="flex-1 space-y-6 p-8">
        <div>
          <div className="flex items-center gap-3 mb-2">
            <Brain className="h-6 w-6 text-primary" />
            <h1 className="text-[28px] leading-tight tracking-tight text-foreground">Configurações de IA</h1>
          </div>
          <p className="text-sm text-muted-foreground tracking-tight">
            Gerencie as integrações com provedores de inteligência artificial
          </p>
          {!currentOrganization && (
            <div className="mt-4 p-4 bg-warning/10 border border-warning/30 rounded-md">
              <p className="text-warning text-sm font-mono">
                // Nenhuma organização selecionada. Selecione uma organização para continuar.
              </p>
            </div>
          )}
        </div>

        <Tabs defaultValue="providers" className="space-y-6">
          <TabsList>
            <TabsTrigger value="providers">
              <Key className="h-4 w-4 mr-2" />
              Provedores
            </TabsTrigger>
            <TabsTrigger value="usage">
              <Activity className="h-4 w-4 mr-2" />
              Uso e custos
            </TabsTrigger>
          </TabsList>

          {/* Tab: Provedores */}
          <TabsContent value="providers" className="space-y-6">
            {/* Adicionar Nova Configuração */}
            <Card variant="hud">
              <CardHeader>
                <div className="flex items-center gap-2 text-base tracking-tight">
                  <Plus className="h-5 w-5 text-primary" />
                  Adicionar provider
                </div>
                <p className="text-xs text-muted-foreground font-mono">
                  // Configure uma nova integração com provedor de IA
                </p>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  <div className="space-y-2">
                    <Label className="text-[11px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Provider *</Label>
                    <Select value={newProvider} onValueChange={(v) => { setNewProvider(v); setNewModel(''); setAvailableModels([]); }}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="openai">openai (gpt-4, gpt-3.5)</SelectItem>
                        <SelectItem value="claude">claude (anthropic)</SelectItem>
                        <SelectItem value="gemini">gemini (google)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-[11px] uppercase tracking-[0.12em] font-mono text-muted-foreground">API Key *</Label>
                    <div className="flex gap-2 min-w-0">
                      <Input
                        type="password"
                        autoComplete="off"
                        placeholder={`> sk-...`}
                        value={newApiKey}
                        onChange={(e) => setNewApiKey(e.target.value)}
                        className="font-mono min-w-0 flex-1"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={fetchAvailableModels}
                        disabled={!currentOrganization?.id || isFetchingModels}
                        className="shrink-0"
                        aria-label="Buscar modelos disponíveis"
                        title="Buscar modelos"
                      >
                        {isFetchingModels ? (
                          <>
                            <RefreshCw className="h-4 w-4 xl:mr-2 animate-spin" />
                            <span className="hidden xl:inline">Buscando...</span>
                          </>
                        ) : (
                          <>
                            <RefreshCw className="h-4 w-4 xl:mr-2" />
                            <span className="hidden xl:inline">Buscar modelos</span>
                          </>
                        )}
                      </Button>
                    </div>
                    <p className="text-[11px] text-muted-foreground font-mono">
                      // Clique em "Buscar modelos" para listar os modelos disponíveis
                    </p>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-[11px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Model</Label>
                    <Select
                      value={newModel || getDefaultModel(newProvider as AIProvider)}
                      onValueChange={setNewModel}
                      disabled={availableModels.length === 0}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={
                          availableModels.length === 0
                            ? 'Busque os modelos primeiro'
                            : 'Selecione o modelo'
                        } />
                      </SelectTrigger>
                      <SelectContent>
                        {(availableModels.length > 0
                          ? availableModels
                          : getModelsByProvider(newProvider as AIProvider).map(m => ({
                              id: m.id,
                              name: m.name,
                            }))
                        ).map((model) => (
                          <SelectItem key={model.id} value={model.id}>
                            {model.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-[11px] text-muted-foreground font-mono">
                      {availableModels.length > 0
                        ? `// ${availableModels.length} modelo(s) disponível(eis)`
                        : `// Modelo padrão: ${getDefaultModel(newProvider as AIProvider)}`}
                    </p>
                  </div>
                </div>

                {newProvider === 'openai' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    <div className="space-y-2">
                      <Label className="text-[11px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Modelo de embedding</Label>
                      <Select value={newEmbeddingModel} onValueChange={setNewEmbeddingModel}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="text-embedding-3-small">text-embedding-3-small (recomendado)</SelectItem>
                          <SelectItem value="text-embedding-3-large">text-embedding-3-large (mais preciso)</SelectItem>
                          <SelectItem value="text-embedding-ada-002">text-embedding-ada-002 (legacy)</SelectItem>
                        </SelectContent>
                      </Select>
                      <p className="text-[11px] text-muted-foreground font-mono">
                        // Usado para busca semântica na base de conhecimento
                      </p>
                    </div>
                  </div>
                )}

                <Button onClick={handleAddConfig} disabled={isLoading || !newApiKey}>
                  {isLoading ? 'Adicionando...' : 'Adicionar configuração'}
                </Button>
              </CardContent>
            </Card>

            {/* Lista de Configurações */}
            <Card variant="hud">
              <CardHeader>
                <div className="text-base tracking-tight">Configurações ativas</div>
                <p className="text-xs text-muted-foreground font-mono tabular-nums">
                  // {configs.length} provider(s) configurado(s)
                </p>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {configs.length === 0 ? (
                    <div className="text-center py-8 text-muted-foreground font-mono text-sm">
                      // Nenhuma configuração encontrada. Adicione um provider acima.
                    </div>
                  ) : (
                    configs.map((config) => (
                      <div
                        key={config.id}
                        className="p-4 border border-border/50 rounded-md bg-card/40 hover:bg-accent/40 transition-colors space-y-3"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-4 flex-1 min-w-0">
                            <span className={`badge-uppercase ${getProviderTokenClasses(config.provider)} font-mono`}>
                              {config.provider}
                            </span>
                            <div className="min-w-0">
                              <p className="text-foreground tracking-tight truncate font-mono">{config.model_name}</p>
                              <p className="text-[11px] text-muted-foreground font-mono tabular-nums">
                                temp: {config.default_temperature} • max tokens: {config.default_max_tokens}
                                {config.embedding_model && (
                                  <span> • emb: {config.embedding_model.replace('text-embedding-', '')}</span>
                                )}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {config.is_active ? (
                              <span className="badge-uppercase bg-success/15 text-success border border-success/30 inline-flex items-center gap-1">
                                <Check className="h-3 w-3" />
                                Ativo
                              </span>
                            ) : (
                              <span className="badge-uppercase bg-muted text-muted-foreground border border-border/40">Inativo</span>
                            )}

                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => editingId === config.id ? setEditingId(null) : handleStartEdit(config)}
                             
                            >
                              {editingId === config.id ? 'Cancelar' : 'Editar'}
                            </Button>

                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleToggleActive(config.id, config.is_active)}
                             
                            >
                              {config.is_active ? 'Desativar' : 'Ativar'}
                            </Button>

                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleDeleteConfig(config.id)}
                              aria-label="Remover configuração"
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </div>
                        </div>

                        {editingId === config.id && (
                          <div className="pt-3 border-t border-border/30 space-y-3">
                            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                              <div className="space-y-1">
                                <Label className="text-[11px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Modelo</Label>
                                <Select value={editForm.model_name} onValueChange={(v) => setEditForm(prev => ({ ...prev, model_name: v }))}>
                                  <SelectTrigger>
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {getModelsByProvider(config.provider as AIProvider).map((m) => (
                                      <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>
                              <div className="space-y-1">
                                <Label className="text-[11px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Temperatura</Label>
                                <Input
                                  type="number"
                                  min={0}
                                  max={2}
                                  step={0.1}
                                  value={editForm.default_temperature}
                                  onChange={(e) => setEditForm(prev => ({ ...prev, default_temperature: parseFloat(e.target.value) || 0 }))}
                                  className="font-mono"
                                />
                              </div>
                              <div className="space-y-1">
                                <Label className="text-[11px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Max tokens</Label>
                                <Input
                                  type="number"
                                  min={1}
                                  max={200000}
                                  value={editForm.default_max_tokens}
                                  onChange={(e) => setEditForm(prev => ({ ...prev, default_max_tokens: parseInt(e.target.value) || 1000 }))}
                                  className="font-mono"
                                />
                              </div>
                            </div>
                            {config.provider === 'openai' && (
                              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                                <div className="space-y-1">
                                  <Label className="text-[11px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Modelo de embedding</Label>
                                  <Select value={editForm.embedding_model} onValueChange={(v) => setEditForm(prev => ({ ...prev, embedding_model: v }))}>
                                    <SelectTrigger>
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="text-embedding-3-small">text-embedding-3-small</SelectItem>
                                      <SelectItem value="text-embedding-3-large">text-embedding-3-large</SelectItem>
                                      <SelectItem value="text-embedding-ada-002">text-embedding-ada-002 (legacy)</SelectItem>
                                    </SelectContent>
                                  </Select>
                                </div>
                              </div>
                            )}
                            <Button onClick={() => handleSaveEdit(config.id)}>
                              Salvar alterações
                            </Button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Documentação */}
            <Card variant="hud">
              <CardHeader>
                <div className="text-base tracking-tight">Como obter API keys</div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div>
                  <p className="text-foreground font-mono text-sm">openai</p>
                  <p className="text-[11px] text-muted-foreground font-mono">
                    // Acesse{' '}
                    <a
                      href="https://platform.openai.com/api-keys"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary-accessible underline"
                    >
                      platform.openai.com/api-keys
                    </a>{' '}
                    e crie uma nova chave
                  </p>
                </div>
                <Separator />
                <div>
                  <p className="text-foreground font-mono text-sm">claude (anthropic)</p>
                  <p className="text-[11px] text-muted-foreground font-mono">
                    // Acesse{' '}
                    <a
                      href="https://console.anthropic.com/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary-accessible underline"
                    >
                      console.anthropic.com
                    </a>{' '}
                    e crie uma API key
                  </p>
                </div>
                <Separator />
                <div>
                  <p className="text-foreground font-mono text-sm">gemini (google)</p>
                  <p className="text-[11px] text-muted-foreground font-mono">
                    // Acesse{' '}
                    <a
                      href="https://ai.google.dev/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary-accessible underline"
                    >
                      ai.google.dev
                    </a>{' '}
                    e gere uma API key
                  </p>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Tab: Uso e Custos */}
          <TabsContent value="usage" className="space-y-6">
            <Card variant="hud">
              <CardHeader>
                <div className="text-base tracking-tight flex items-center gap-2">
                  <DollarSign className="h-5 w-5 text-success" />
                  Dashboard de custos
                </div>
                <p className="text-xs text-muted-foreground font-mono">
                  // Acompanhe o uso e os custos das APIs de IA
                </p>
              </CardHeader>
              <CardContent>
                {usageDashboardEnabled ? (
                  <AIUsageDashboard />
                ) : (
                  <div className="text-center py-8 text-muted-foreground font-mono text-sm">
                    Dashboard de custos em desenvolvimento. Em breve você verá o consumo de tokens por agente aqui.
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
      {ConfirmDialog}
    </AppLayout>
  );
}

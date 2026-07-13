/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import React, { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Switch } from '@/components/ui/switch';
import { Separator } from '@/components/ui/separator';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Checkbox } from '@/components/ui/checkbox';
import { Bot, Zap, Wrench, Sparkles, Plus, CheckCircle2 } from 'lucide-react';
import { useAIAgents, AGENT_TEMPLATES, type CreateAIAgentInput, type AIAgent } from '@/hooks/useAIAgents';
import { useAIModels, type AIProviderName } from '@/hooks/useAIModels';
import { useAITools } from '@/hooks/useAITools';
import { toast } from 'sonner';
import { AITestPanel } from '@/components/automations/config/AITestPanel';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

interface CreateAgentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agentToEdit?: AIAgent | null;
}

// Fase 68-05 IA-20: helper para montar prompt estruturado no mesmo formato da função SQL
// (resolve_agent_config_structured_prompt, fase 65 migration 20260612300002)
function buildStructuredPrompt(formData: CreateAIAgentInput): string {
  const parts: string[] = [];
  if (formData.agent_role) {
    parts.push(`**Seu papel:**\n${formData.agent_role}`);
  }
  if (formData.agent_persona) {
    parts.push(`**Sua persona:**\n${formData.agent_persona}`);
  }
  if (formData.agent_skills && formData.agent_skills.length > 0) {
    parts.push(`**Suas habilidades:**\n${formData.agent_skills.map((s: string) => `- ${s}`).join('\n')}`);
  }
  if (formData.agent_constraints && formData.agent_constraints.length > 0) {
    parts.push(`**Restrições:**\n${formData.agent_constraints.map((c: string) => `- ${c}`).join('\n')}`);
  }
  const displayName = formData.display_name || formData.agent_name || 'Agente';
  const header = `Você é ${displayName}.`;
  return parts.length > 0 ? `${header}\n\n${parts.join('\n\n')}` : header;
}

export function CreateAgentDialog({ open, onOpenChange, agentToEdit }: CreateAgentDialogProps) {
  const { createAgent, createFromTemplate, updateAgent, agents } = useAIAgents();
  const { toolsByCategory, loading: toolsLoading } = useAITools();
  const { currentOrganization } = useOrganizationContext();
  const [activeTab, setActiveTab] = useState<'scratch' | 'template'>('template');
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Fase 68-05 IA-20 / 75-03: providers reais com config ativa + provider selecionado
  const [activeProvider, setActiveProvider] = useState<string | null>(null);
  const [availableProviders, setAvailableProviders] = useState<string[]>([]);
  const [selectedProvider, setSelectedProvider] = useState<AIProviderName>('openai');
  // Fase 75-03: modelos do provider escolhido (substitui useOpenAIModels hardcoded)
  const { models, loading: modelsLoading, getModelLabel } = useAIModels(selectedProvider);

  useEffect(() => {
    if (!currentOrganization?.id) return;
    supabase
      .from('ai_configurations_crmecoup')
      .select('provider, updated_at')
      .eq('org_id', currentOrganization.id)
      .eq('is_active', true)
      .order('updated_at', { ascending: false })
      .then(({ data }) => {
        const provs = Array.from(new Set((data ?? []).map((d: { provider: string }) => d.provider)));
        setAvailableProviders(provs);
        const first = (data?.[0]?.provider ?? null) as string | null;
        setActiveProvider(first);
        if (first === 'openai' || first === 'claude' || first === 'gemini') {
          setSelectedProvider(first);
        }
      });
  }, [currentOrganization?.id]);

  // Form state
  const [formData, setFormData] = useState<CreateAIAgentInput>({
    agent_name: '',
    display_name: '',
    description: '',
    agent_type: 'primary',

    // Structured prompt
    agent_role: '',
    agent_persona: '',
    agent_skills: [],
    agent_constraints: [],

    // Fallback
    system_prompt: '',

    model: 'gpt-4o-mini',
    temperature: 0.7,
    max_tokens: 1000,
    enabled_tools: [],
    inherits_from: [],
    advanced_mode: false,
  });

  const [promptMode, setPromptMode] = useState<'structured' | 'freetext'>('structured');
  const [newSkill, setNewSkill] = useState('');
  const [newConstraint, setNewConstraint] = useState('');

  const isEditMode = Boolean(agentToEdit);

  // Pre-fill form when editing an existing agent
  React.useEffect(() => {
    if (agentToEdit) {
      setFormData({
        agent_name: agentToEdit.agent_name,
        display_name: agentToEdit.display_name,
        description: agentToEdit.description || '',
        agent_type: agentToEdit.agent_type,
        agent_role: agentToEdit.agent_role || '',
        agent_persona: agentToEdit.agent_persona || '',
        agent_skills: agentToEdit.agent_skills || [],
        agent_constraints: agentToEdit.agent_constraints || [],
        system_prompt: agentToEdit.system_prompt || '',
        model: agentToEdit.model,
        temperature: agentToEdit.temperature,
        max_tokens: agentToEdit.max_tokens,
        enabled_tools: agentToEdit.enabled_tools || [],
        inherits_from: agentToEdit.inherits_from || [],
        advanced_mode: agentToEdit.advanced_mode,
      });
      // Determine prompt mode based on existing data
      if (agentToEdit.system_prompt && !agentToEdit.agent_role) {
        setPromptMode('freetext');
      } else {
        setPromptMode('structured');
      }
      setActiveTab('scratch');
    }
  }, [agentToEdit]);

  const handleCreateFromScratch = async () => {
    if (!formData.agent_name || !formData.display_name) {
      toast.error('Preencha nome interno e nome de exibição');
      return;
    }

    setIsSubmitting(true);
    try {
      if (isEditMode && agentToEdit) {
        // Edit mode: update existing agent
        const { agent_name, ...updateData } = formData;
        await updateAgent(agentToEdit.id, updateData);
        onOpenChange(false);
        resetForm();
        return;
      }

      // Create mode
      const agent = await createAgent(formData);
      if (agent) {
        onOpenChange(false);
        resetForm();
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateFromTemplate = async (template: typeof AGENT_TEMPLATES[0]) => {
    setIsSubmitting(true);
    try {
      const agent = await createFromTemplate(template);
      if (agent) {
        onOpenChange(false);
        toast.success(`Agent "${template.display_name}" criado com sucesso!`);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const resetForm = () => {
    setFormData({
      agent_name: '',
      display_name: '',
      description: '',
      agent_type: 'primary',
      agent_role: '',
      agent_persona: '',
      agent_skills: [],
      agent_constraints: [],
      system_prompt: '',
      model: 'gpt-4o-mini',
      temperature: 0.7,
      max_tokens: 1000,
      enabled_tools: [],
      inherits_from: [],
      advanced_mode: false,
    });
    setPromptMode('structured');
    setNewSkill('');
    setNewConstraint('');
  };

  const handleAddSkill = () => {
    if (newSkill.trim()) {
      setFormData({
        ...formData,
        agent_skills: [...(formData.agent_skills || []), newSkill.trim()],
      });
      setNewSkill('');
    }
  };

  const handleRemoveSkill = (index: number) => {
    setFormData({
      ...formData,
      agent_skills: formData.agent_skills?.filter((_, i) => i !== index) || [],
    });
  };

  const handleAddConstraint = () => {
    if (newConstraint.trim()) {
      setFormData({
        ...formData,
        agent_constraints: [...(formData.agent_constraints || []), newConstraint.trim()],
      });
      setNewConstraint('');
    }
  };

  const handleRemoveConstraint = (index: number) => {
    setFormData({
      ...formData,
      agent_constraints: formData.agent_constraints?.filter((_, i) => i !== index) || [],
    });
  };

  // Handlers para Tools
  const handleToggleTool = (toolName: string) => {
    const currentTools = formData.enabled_tools || [];
    const isSelected = currentTools.includes(toolName);

    if (isSelected) {
      // Remover tool
      setFormData({
        ...formData,
        enabled_tools: currentTools.filter(t => t !== toolName),
      });
    } else {
      // Adicionar tool
      setFormData({
        ...formData,
        enabled_tools: [...currentTools, toolName],
      });
    }
  };

  const getCategoryLabel = (category: string): string => {
    const labels: Record<string, string> = {
      crm: 'CRM',
      communication: 'Comunicação',
      task: 'Tarefas',
      automation: 'Automação',
      custom: 'Custom',
      integration: 'Integrações',
      data: 'Dados',
      utility: 'Utilitários',
    };
    return labels[category] || category;
  };

  const getCategoryBadgeColor = (category: string): string => {
    const colors: Record<string, string> = {
      crm: 'bg-blue-500',
      communication: 'bg-green-500',
      task: 'bg-purple-500',
      automation: 'bg-orange-500',
      custom: 'bg-pink-500',
      integration: 'bg-cyan-500',
      data: 'bg-emerald-500',
      utility: 'bg-amber-500',
    };
    return colors[category] || 'bg-gray-500';
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 tracking-tight">
            <Bot className="h-5 w-5" />
            {isEditMode ? 'editar agent' : 'criar novo agent'}
          </DialogTitle>
          <DialogDescription>
            {isEditMode ? 'Altere as configurações do agent' : 'Escolha um template pré-configurado ou crie do zero'}
          </DialogDescription>
        </DialogHeader>

        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as any)}>
          {!isEditMode && (
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="template">
                <Sparkles className="h-4 w-4 mr-2" />
                Templates
              </TabsTrigger>
              <TabsTrigger value="scratch">
                <Wrench className="h-4 w-4 mr-2" />
                Do Zero
              </TabsTrigger>
            </TabsList>
          )}

          {/* Tab: Templates */}
          <TabsContent value="template" className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              {AGENT_TEMPLATES.map((template) => (
                <div
                  key={template.agent_name}
                  className="border rounded-lg p-4 hover:border-primary transition-colors cursor-pointer group"
                  onClick={() => handleCreateFromTemplate(template)}
                >
                  <div className="flex items-start justify-between mb-2">
                    <div>
                      <h4 className="font-semibold group-hover:text-primary transition-colors">
                        {template.display_name}
                      </h4>
                      <p className="text-xs text-muted-foreground mt-1">
                        {template.description}
                      </p>
                    </div>
                    <Badge variant={template.agent_type === 'primary' ? 'default' : 'secondary'}>
                      {template.agent_type}
                    </Badge>
                  </div>

                  <Separator className="my-2" />

                  <div className="space-y-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground">Model:</span>
                      <Badge variant="outline">{template.model}</Badge>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground">Tools:</span>
                      <span className="font-medium">{template.enabled_tools.length}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground">Temp:</span>
                      <span className="font-medium">{template.temperature}</span>
                    </div>
                  </div>

                  <Button
                    className="w-full mt-3"
                    size="sm"
                    disabled={isSubmitting}
                  >
                    <Zap className="h-3 w-3 mr-1" />
                    Usar Template
                  </Button>
                </div>
              ))}
            </div>
          </TabsContent>

          {/* Tab: Do Zero */}
          <TabsContent value="scratch" className="space-y-4">
            <div className="space-y-4">
              {/* Nome Interno */}
              <div className="space-y-2">
                <Label>
                  Nome Interno *
                  <span className="text-xs text-muted-foreground ml-2">(snake_case, ex: sales_agent)</span>
                </Label>
                <Input
                  placeholder="sales_agent"
                  value={formData.agent_name}
                  onChange={(e) =>
                    setFormData({ ...formData, agent_name: e.target.value.toLowerCase().replace(/\s+/g, '_') })
                  }
                  disabled={isEditMode}
                />
              </div>

              {/* Nome de Exibição */}
              <div className="space-y-2">
                <Label>Nome de Exibição *</Label>
                <Input
                  placeholder="Agente de Vendas"
                  value={formData.display_name}
                  onChange={(e) => setFormData({ ...formData, display_name: e.target.value })}
                />
              </div>

              {/* Descrição */}
              <div className="space-y-2">
                <Label>Descrição</Label>
                <Input
                  placeholder="Especialista em vendas e prospecção"
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                />
              </div>

              {/* Tipo */}
              <div className="space-y-2">
                <Label>Tipo de Agent</Label>
                <Select
                  value={formData.agent_type}
                  onValueChange={(value: 'primary' | 'secondary') =>
                    setFormData({ ...formData, agent_type: value })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="primary">Primary (pode herdar de outros)</SelectItem>
                    <SelectItem value="secondary">Secondary (pode ser herdado)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <Separator />

              {/* Prompt Configuration - Uchat-style */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <Label className="text-base">Configuração do Prompt</Label>
                    <p className="text-xs text-muted-foreground">
                      Defina o comportamento do agent de forma estruturada (recomendado) ou texto livre
                    </p>
                  </div>
                  <Select value={promptMode} onValueChange={(v: 'structured' | 'freetext') => setPromptMode(v)}>
                    <SelectTrigger className="w-[180px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="structured">✨ Estruturado</SelectItem>
                      <SelectItem value="freetext">📝 Texto Livre</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {promptMode === 'structured' ? (
                  <div className="space-y-4 rounded-lg border p-4 bg-muted/30">
                    {/* Role */}
                    <div className="space-y-2">
                      <Label>Role (Papel) *</Label>
                      <Textarea
                        placeholder='Ex: "You are a professional sales agent for a technology company"'
                        value={formData.agent_role}
                        onChange={(e) => setFormData({ ...formData, agent_role: e.target.value })}
                        rows={2}
                      />
                      <p className="text-xs text-muted-foreground">
                        Define a função específica que o agent deve assumir
                      </p>
                    </div>

                    {/* Persona */}
                    <div className="space-y-2">
                      <Label>Persona (Personalidade)</Label>
                      <Textarea
                        placeholder='Ex: "You are friendly, professional, persuasive, and empathetic. You use clear language."'
                        value={formData.agent_persona}
                        onChange={(e) => setFormData({ ...formData, agent_persona: e.target.value })}
                        rows={2}
                      />
                      <p className="text-xs text-muted-foreground">
                        Define o estilo de comunicação e comportamento
                      </p>
                    </div>

                    {/* Skills */}
                    <div className="space-y-2">
                      <Label>Skills (Habilidades)</Label>
                      <div className="flex gap-2">
                        <Input
                          placeholder="Ex: Identificar necessidades do cliente"
                          value={newSkill}
                          onChange={(e) => setNewSkill(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddSkill())}
                        />
                        <Button type="button" size="sm" onClick={handleAddSkill}>
                          <Plus className="h-4 w-4" />
                        </Button>
                      </div>
                      {formData.agent_skills && formData.agent_skills.length > 0 && (
                        <div className="flex flex-wrap gap-2 mt-2">
                          {formData.agent_skills.map((skill, index) => (
                            <Badge key={index} variant="secondary" className="gap-1">
                              {skill}
                              <button
                                type="button"
                                onClick={() => handleRemoveSkill(index)}
                                className="ml-1 hover:text-destructive"
                              >
                                ×
                              </button>
                            </Badge>
                          ))}
                        </div>
                      )}
                      <p className="text-xs text-muted-foreground">
                        Lista de capacidades que o agent pode realizar
                      </p>
                    </div>

                    {/* Constraints */}
                    <div className="space-y-2">
                      <Label>Constraints (Restrições)</Label>
                      <div className="flex gap-2">
                        <Input
                          placeholder="Ex: Nunca seja agressivo ou insistente"
                          value={newConstraint}
                          onChange={(e) => setNewConstraint(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddConstraint())}
                        />
                        <Button type="button" size="sm" onClick={handleAddConstraint}>
                          <Plus className="h-4 w-4" />
                        </Button>
                      </div>
                      {formData.agent_constraints && formData.agent_constraints.length > 0 && (
                        <div className="flex flex-wrap gap-2 mt-2">
                          {formData.agent_constraints.map((constraint, index) => (
                            <Badge key={index} variant="outline" className="gap-1">
                              {constraint}
                              <button
                                type="button"
                                onClick={() => handleRemoveConstraint(index)}
                                className="ml-1 hover:text-destructive"
                              >
                                ×
                              </button>
                            </Badge>
                          ))}
                        </div>
                      )}
                      <p className="text-xs text-muted-foreground">
                        Limitações e comportamentos que o agent NÃO deve ter
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <Label>System Prompt</Label>
                    <Textarea
                      placeholder="Digite o prompt completo do sistema..."
                      value={formData.system_prompt}
                      onChange={(e) => setFormData({ ...formData, system_prompt: e.target.value })}
                      rows={10}
                    />
                    <p className="text-xs text-muted-foreground">
                      Prompt tradicional em texto livre
                    </p>
                  </div>
                )}
              </div>

              <Separator />

              {/* Fase 75-03: seletor de provider (só quando a org tem >1 provider ativo) */}
              {availableProviders.filter((p) => ['openai', 'claude', 'gemini'].includes(p)).length > 1 && (
                <div className="space-y-2">
                  <Label>Provider</Label>
                  <Select
                    value={selectedProvider}
                    onValueChange={(value) => {
                      setSelectedProvider(value as AIProviderName);
                      setFormData({ ...formData, model: '' }); // reseta modelo ao trocar provider
                    }}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {availableProviders
                        .filter((p) => ['openai', 'claude', 'gemini'].includes(p))
                        .map((p) => (
                          <SelectItem key={p} value={p} className="capitalize">{p}</SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    O provider efetivo em runtime é derivado do modelo salvo.
                  </p>
                </div>
              )}

              {/* Configurações AI */}
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Model</Label>
                  <Select
                    value={formData.model}
                    onValueChange={(value) => setFormData({ ...formData, model: value })}
                    disabled={modelsLoading}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={modelsLoading ? "Carregando modelos..." : "Selecione um modelo"} />
                    </SelectTrigger>
                    <SelectContent>
                      {models.length === 0 && !modelsLoading ? (
                        <div className="p-2 text-sm text-muted-foreground">
                          Nenhum modelo disponível
                        </div>
                      ) : (
                        models.map((model) => (
                          <SelectItem key={model.id} value={model.id}>
                            {getModelLabel(model.id)}
                          </SelectItem>
                        ))
                      )}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    Modelos do provider selecionado
                  </p>
                </div>

                <div className="space-y-2">
                  <Label>Temperature ({formData.temperature})</Label>
                  <input
                    type="range"
                    min="0"
                    max="2"
                    step="0.1"
                    value={formData.temperature}
                    onChange={(e) =>
                      setFormData({ ...formData, temperature: parseFloat(e.target.value) })
                    }
                    className="w-full"
                  />
                  <p className="text-xs text-muted-foreground">
                    0 = determinístico, 2 = criativo
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <Label>Max Tokens</Label>
                <Input
                  type="number"
                  min="100"
                  max="4000"
                  value={formData.max_tokens}
                  onChange={(e) =>
                    setFormData({ ...formData, max_tokens: parseInt(e.target.value) })
                  }
                />
              </div>

              {/* Advanced Mode */}
              <div className="flex items-center justify-between rounded-lg border p-3">
                <div>
                  <Label>Advanced Mode</Label>
                  <p className="text-xs text-muted-foreground">
                    Resposta vai para variável em vez de enviar automaticamente
                  </p>
                </div>
                <Switch
                  checked={formData.advanced_mode}
                  onCheckedChange={(checked) => setFormData({ ...formData, advanced_mode: checked })}
                />
              </div>

              <Separator />

              {/* Fase 75-03: Herança de agents (inherits_from) */}
              {(() => {
                const secondaryAgents = (agents || []).filter(
                  (a) => a.agent_type === 'secondary' && a.id !== agentToEdit?.id,
                );
                if (secondaryAgents.length === 0) return null;
                const inherited: string[] = formData.inherits_from || [];
                const inheritedTools = Array.from(new Set(
                  secondaryAgents
                    .filter((a) => inherited.includes(a.agent_name))
                    .flatMap((a) => a.enabled_tools || []),
                ));
                return (
                  <>
                    <div className="space-y-3">
                      <div>
                        <Label className="text-base">Herança de Agents</Label>
                        <p className="text-xs text-muted-foreground">
                          Agents primary herdam as tools dos secondary selecionados (resolvido em runtime por resolve_agent_tools).
                        </p>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {secondaryAgents.map((a) => {
                          const checked = inherited.includes(a.agent_name);
                          return (
                            <label key={a.id} className="flex items-center gap-2 rounded-md border p-2 cursor-pointer hover:bg-muted/40">
                              <Checkbox
                                checked={checked}
                                onCheckedChange={() => {
                                  const next = checked
                                    ? inherited.filter((n) => n !== a.agent_name)
                                    : [...inherited, a.agent_name];
                                  setFormData({ ...formData, inherits_from: next });
                                }}
                              />
                              <span className="text-sm truncate">{a.display_name || a.agent_name}</span>
                            </label>
                          );
                        })}
                      </div>
                      {inheritedTools.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          <span className="text-xs text-muted-foreground mr-1">Tools herdadas:</span>
                          {inheritedTools.map((t) => (
                            <Badge key={t} variant="secondary" className="text-xs">{t}</Badge>
                          ))}
                        </div>
                      )}
                    </div>
                    <Separator />
                  </>
                );
              })()}

              {/* Tools Disponíveis */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <Label className="text-base">Tools Disponíveis</Label>
                    <p className="text-xs text-muted-foreground">
                      Selecione as ferramentas que o agent poderá usar
                    </p>
                  </div>
                  {formData.enabled_tools && formData.enabled_tools.length > 0 && (
                    <Badge variant="secondary">
                      {formData.enabled_tools.length} selecionada{formData.enabled_tools.length !== 1 ? 's' : ''}
                    </Badge>
                  )}
                </div>

                {toolsLoading ? (
                  <div className="text-sm text-muted-foreground">Carregando tools...</div>
                ) : (
                  <Accordion type="multiple" className="w-full">
                    {Object.entries(toolsByCategory).map(([category, tools]) => {
                      const categoryTools = tools || [];
                      const selectedCount = categoryTools.filter((t: { name: string }) =>
                        formData.enabled_tools?.includes(t.name)
                      ).length;

                      if (categoryTools.length === 0) return null;

                      return (
                        <AccordionItem key={category} value={category}>
                          <AccordionTrigger className="hover:no-underline">
                            <div className="flex items-center gap-2 w-full">
                              <Badge className={`${getCategoryBadgeColor(category)} text-white`}>
                                {getCategoryLabel(category)}
                              </Badge>
                              <span className="text-sm text-muted-foreground">
                                {categoryTools.length} tool{categoryTools.length !== 1 ? 's' : ''}
                              </span>
                              {selectedCount > 0 && (
                                <Badge variant="outline" className="ml-auto mr-2">
                                  {selectedCount} selecionada{selectedCount !== 1 ? 's' : ''}
                                </Badge>
                              )}
                            </div>
                          </AccordionTrigger>
                          <AccordionContent>
                            <div className="space-y-3 pt-2">
                              {categoryTools.map((tool: { name: string; id?: string; description?: string; is_system_tool?: boolean; [k: string]: unknown }) => {
                                const isSelected = formData.enabled_tools?.includes(tool.name) || false;

                                return (
                                  <div
                                    key={tool.id}
                                    className="flex items-start space-x-3 rounded-lg border p-3 hover:bg-muted/50 transition-colors"
                                  >
                                    <Checkbox
                                      id={`tool-${tool.id}`}
                                      checked={isSelected}
                                      onCheckedChange={() => handleToggleTool(tool.name)}
                                    />
                                    <div className="flex-1 space-y-1">
                                      <label
                                        htmlFor={`tool-${tool.id}`}
                                        className="text-sm font-medium leading-none cursor-pointer flex items-center gap-2"
                                      >
                                        {tool.name}
                                        {isSelected && (
                                          <CheckCircle2 className="h-3 w-3 text-green-500" />
                                        )}
                                      </label>
                                      <p className="text-xs text-muted-foreground">
                                        {tool.description}
                                      </p>
                                      {tool.is_system_tool && (
                                        <Badge variant="outline" className="text-xs">
                                          Sistema
                                        </Badge>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </AccordionContent>
                        </AccordionItem>
                      );
                    })}
                  </Accordion>
                )}

                {/* Preview de Tools Selecionadas */}
                {formData.enabled_tools && formData.enabled_tools.length > 0 && (
                  <div className="rounded-lg border p-3 bg-muted/30">
                    <Label className="text-sm mb-2 block">Tools Selecionadas:</Label>
                    <div className="flex flex-wrap gap-2">
                      {formData.enabled_tools.map((toolName) => (
                        <Badge key={toolName} variant="secondary" className="gap-1">
                          {toolName}
                          <button
                            type="button"
                            onClick={() => handleToggleTool(toolName)}
                            className="ml-1 hover:text-destructive"
                          >
                            ×
                          </button>
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <Separator />

              {/* Painel de Teste - Mostra apenas se tiver pelo menos o nome de exibição */}
              {formData.display_name && (
                <>
                  <Separator />
                  <div className="rounded-lg border bg-muted/50 p-4">
                    <h3 className="text-sm font-medium mb-3">Testar Configuração do Agent</h3>
                    {!activeProvider ? (
                      <p className="text-xs text-muted-foreground">
                        Configure um provider de IA primeiro para habilitar o painel de teste.
                      </p>
                    ) : (
                      <>
                        <p className="text-xs text-muted-foreground mb-3">
                          Teste o agent antes de criar para validar o comportamento
                        </p>
                        {/* Fase 68-05 IA-20: provider real + prompt estruturado real */}
                        <AITestPanel
                          provider={selectedProvider}
                          model={formData.model}
                          systemMessage={
                            formData.system_prompt && promptMode === 'freetext'
                              ? formData.system_prompt
                              : buildStructuredPrompt(formData)
                          }
                          temperature={formData.temperature}
                          maxTokens={formData.max_tokens}
                          enabledTools={formData.enabled_tools}
                          maxToolIterations={5}
                          // Fase 75-03: em edit, backend resolve config/prompt reais (nó ai_chat fiel)
                          agentName={agentToEdit?.agent_name}
                        />
                      </>
                    )}
                  </div>
                </>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-4">
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              <Button onClick={handleCreateFromScratch} disabled={isSubmitting}>
                {isSubmitting
                  ? (isEditMode ? 'Salvando...' : 'Criando...')
                  : (isEditMode ? 'Salvar Alterações' : 'Criar Agent')}
              </Button>
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

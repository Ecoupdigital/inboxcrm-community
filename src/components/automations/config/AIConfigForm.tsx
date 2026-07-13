/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Separator } from '@/components/ui/separator';
import { Badge } from '@/components/ui/badge';
import { Plus, Trash2, ExternalLink, ChevronRight, HelpCircle } from 'lucide-react';
import { Slider } from '@/components/ui/slider';
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from '@/components/ui/collapsible';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import type { AutomationNode } from '@/types/automation';
import { AIModelSelector } from './AIModelSelector';
import { AITestPanel } from './AITestPanel';
import { useAIAgents } from '@/hooks/useAIAgents';
import { Link } from 'react-router-dom';
import type { AIProvider } from '@/lib/ai-models';

interface AIConfigFormProps {
  node: AutomationNode;
  onSave: (config: any) => Promise<void>;
  onClose: () => void;
}

// ==============================================
// SCHEMAS DE VALIDAÇÃO
// ==============================================

// Schema para AI Chat Response (Uchat-style: apenas seleção de agent)
const aiChatSchema = z.object({
  // OBRIGATÓRIO: Agent criado no AI Hub
  agent_name: z.string().min(1, 'Selecione um agent criado no AI Hub'),

  // Configurações contextuais do nó (não do agent)
  // Fase 85 Onda 2: user_message_variable e maintain_context foram removidos — o executor nunca
  // os lia (user prompt vem de config.user_message||prompt||{{message.body}}; histórico é
  // controlado por history_messages). Ficavam salvos sem efeito, enganando o usuário.
  save_response_to: z.string().default('ai_response'), // Onde salvar resposta

  // Configurações de envio de mensagem (preservar mesmo que venham do agent)
  advanced_mode: z.boolean().optional().default(false), // Se true, não envia mensagem automaticamente
  auto_send_message: z.boolean().optional().default(true), // Se false, não envia mesmo com advanced_mode=false

  // Configurações de quebra de mensagem
  split_messages: z.boolean().optional().default(true), // Quebrar mensagens longas
  max_chars_per_message: z.number().min(50).max(4096).optional().default(200), // Máximo de caracteres por mensagem

  // REMOVIDOS como obrigatórios: provider, model, system_message, send_to_same_channel, inherits_functions_from
  // → Essas configurações vêm do agent selecionado no AI Hub.
  // ADICIONADOS como overrides opcionais (Fase 44):
  max_tool_iterations: z.number().min(1).max(15).optional().default(5),
  history_messages: z.number().min(0).max(30).optional().default(6),
  temperature: z.number().min(0).max(2).optional().default(0.7),
  max_tokens: z.number().min(50).max(4000).optional().default(1000),
  enable_function_calling: z.boolean().optional().default(true),
});

// Schema para AI Intent Detection
const aiIntentSchema = z.object({
  provider: z.enum(['openai', 'claude', 'gemini']),
  model: z.string().optional(),
  intents: z.array(z.object({
    name: z.string(),
    description: z.string(),
  })).min(1, 'Adicione pelo menos uma intenção'),
  confidence_threshold: z.number().min(0).max(1).default(0.7),
  save_intent_to: z.string().default('detected_intent'),
  save_confidence_to: z.string().default('intent_confidence'),
});

// Schema para Knowledge Base Search
const aiKnowledgeSearchSchema = z.object({
  query_field: z.string().default('message.body'),
  match_threshold: z.number().min(0).max(1).default(0.7),
  top_k: z.number().min(1).max(10).default(3),
  save_results_to: z.string().default('knowledge_results'),
  save_best_match_to: z.string().default('best_match_content'),
});

// Schema para AI Question — alinhado ao executor:
//   { question_text (template), timeout_hours (1-168), extract_fields: string[] }
const aiQuestionSchema = z.object({
  question_text: z.string().min(1, 'Texto da pergunta é obrigatório'),
  extract_fields: z.array(z.string()).default([]),
  timeout_hours: z.coerce
    .number()
    .min(1, 'Timeout mínimo: 1 hora')
    .max(168, 'Timeout máximo: 168 horas (7 dias)')
    .default(24),
  // Campos legados — preservados pra compat:
  save_to_custom_fields: z.boolean().default(true).optional(),
  field_mapping: z.record(z.string()).optional(),
  wait_for_response: z.boolean().default(true).optional(),
});

// Schema para AI Agent Handoff
const aiAgentHandoffSchema = z.object({
  handoff_strategy: z.enum(['intent', 'manual', 'auto']).default('intent'),
  intent_routes: z.array(z.object({
    intent: z.string(),
    target_agent: z.string(),
    description: z.string().optional(),
  })).default([]),
  routing_variable: z.string().default('detected_intent'),
  default_agent: z.string().default('general_agent'),
  pass_conversation_history: z.boolean().default(true),
  max_history_messages: z.number().min(1).max(100).default(10),
  save_handoff_to: z.string().default('handoff_info'),
});

// Fase 100-05 AI-05: mesma heurística de detecção de provider por prefixo de model
// usada no executor (automation-executor/index.ts ~3000-3005) — o AITestPanel não
// pode hardcodar 'openai' pra agente Claude/Gemini.
function providerFromModel(model?: string): string {
  const m = (model || '').toLowerCase();
  if (m.startsWith('claude')) return 'claude';
  if (m.startsWith('gemini')) return 'gemini';
  if (m.startsWith('gpt') || m.startsWith('o1') || m.startsWith('o3') || m.startsWith('o4')) return 'openai';
  return 'openai';
}

// ==============================================
// COMPONENTE PRINCIPAL
// ==============================================

export function AIConfigForm({ node, onSave, onClose }: AIConfigFormProps) {
  const [isSaving, setIsSaving] = useState(false);

  const getSchema = () => {
    switch (node.node_subtype) {
      case 'ai_chat':
        return aiChatSchema;
      case 'ai_intent':
        return aiIntentSchema;
      case 'ai_knowledge_search':
        return aiKnowledgeSearchSchema;
      case 'ai_question':
        return aiQuestionSchema;
      case 'ai_agent_handoff':
        return aiAgentHandoffSchema;
      default:
        return z.object({});
    }
  };

  const buildConfigValues = (cfg: any) => ({
    ...cfg,
    advanced_mode: cfg?.advanced_mode ?? false,
    auto_send_message: cfg?.auto_send_message ?? true,
    // Fase 44: campos avançados com defaults sensatos
    max_tool_iterations: cfg?.max_tool_iterations ?? 5,
    history_messages: cfg?.history_messages ?? 6,
    temperature: cfg?.temperature ?? 0.7,
    max_tokens: cfg?.max_tokens ?? 1000,
    enable_function_calling: cfg?.enable_function_calling ?? true,
  });

  const form = useForm<any>({
    resolver: zodResolver(getSchema()),
    defaultValues: buildConfigValues(node.config),
  });

  // IMPORTANTE: Resetar formulário quando o node mudar
  useEffect(() => {
    form.reset(buildConfigValues(node.config));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node.id, JSON.stringify(node.config)]);

  const handleSubmit = async (data: any) => {
    setIsSaving(true);
    try {
      // Preservar todos os campos do config original que não estão no schema
      const fullConfig = {
        ...node.config, // Preservar config existente
        ...data, // Sobrescrever com dados validados do formulário
      };
      
      await onSave(fullConfig);
      onClose();
    } catch (error) {
      console.error('Error saving AI node config:', error);
    } finally {
      setIsSaving(false);
    }
  };

  // Renderizar formulário específico por tipo
  const renderForm = () => {
    switch (node.node_subtype) {
      case 'ai_chat':
        return <AIChatForm form={form} />;
      case 'ai_intent':
        return <AIIntentForm form={form} />;
      case 'ai_knowledge_search':
        return <AIKnowledgeSearchForm form={form} />;
      case 'ai_question':
        return <AIQuestionForm form={form} />;
      case 'ai_agent_handoff':
        return <AIAgentHandoffForm form={form} />;
      default:
        return <div className="text-sm text-muted-foreground">Tipo de nó AI não suportado</div>;
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-6">
        {renderForm()}

        <Separator />

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={isSaving}>
            {isSaving ? 'Salvando...' : 'Salvar'}
          </Button>
        </div>
      </form>
    </Form>
  );
}

// ==============================================
// FORMULÁRIOS ESPECÍFICOS POR TIPO
// ==============================================

function AIChatForm({ form }: { form: any }) {
  const { agents } = useAIAgents();
  const selectedAgentName = form.watch('agent_name');

  return (
    <div className="space-y-4">
      {/* Info Header */}
      <div className="rounded-lg bg-blue-50 dark:bg-blue-950 border-blue-200 dark:border-blue-800 p-3">
        <p className="text-sm text-blue-900 dark:text-blue-100">
          <strong>Uchat-style Agent System:</strong> Selecione um agent criado no AI Hub.
          Todas as configurações (model, prompt, tools, temperature) vêm do agent selecionado.
        </p>
      </div>

      <Separator />

      {/* Agent Selection */}
      <FormField
        control={form.control}
        name="agent_name"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Selecionar Agent *</FormLabel>
            <div className="flex gap-2">
              <Select onValueChange={field.onChange} value={field.value}>
                <FormControl>
                  <SelectTrigger className="flex-1">
                    <SelectValue placeholder="Selecione um agent criado no AI Hub" />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {agents.length === 0 ? (
                    <div className="p-2 text-sm text-muted-foreground">
                      Nenhum agent encontrado. Crie um no AI Hub.
                    </div>
                  ) : (
                    agents.map((agent) => (
                      <SelectItem key={agent.id} value={agent.agent_name}>
                        <div className="flex items-center gap-2">
                          <span>{agent.display_name}</span>
                          <Badge variant={agent.agent_type === 'primary' ? 'default' : 'secondary'} className="text-xs">
                            {agent.agent_type}
                          </Badge>
                        </div>
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
              <Button
                type="button"
                variant="outline"
                size="icon"
                asChild
              >
                <Link to="/app/ai-hub" target="_blank">
                  <ExternalLink className="h-4 w-4" />
                </Link>
              </Button>
            </div>
            <FormDescription>
              Agent configurado no AI Hub com todas as configurações.
            </FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />

      {/* Preview do Agent */}
      {selectedAgentName && agents.find(a => a.agent_name === selectedAgentName) && (() => {
        const agent = agents.find(a => a.agent_name === selectedAgentName)!;
        return (
          <div className="rounded-lg border p-4 bg-muted/30 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold">{agent.display_name}</h4>
              <Badge variant={agent.agent_type === 'primary' ? 'default' : 'secondary'}>
                {agent.agent_type}
              </Badge>
            </div>
            {agent.description && (
              <p className="text-xs text-muted-foreground">{agent.description}</p>
            )}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div><span className="text-muted-foreground">Model:</span> <span className="font-medium">{agent.model}</span></div>
              <div><span className="text-muted-foreground">Temp:</span> <span className="font-medium">{agent.temperature}</span></div>
              <div><span className="text-muted-foreground">Max Tokens:</span> <span className="font-medium">{agent.max_tokens}</span></div>
              <div><span className="text-muted-foreground">Tools:</span> <span className="font-medium">{agent.enabled_tools.length}</span></div>
            </div>
            {agent.agent_type === 'primary' && agent.inherits_from.length > 0 && (
              <div className="text-xs">
                <span className="text-muted-foreground">Herda de:</span>{' '}
                <span className="font-medium">{agent.inherits_from.join(', ')}</span>
              </div>
            )}
            {agent.advanced_mode && (
              <Badge variant="outline" className="text-xs">
                Advanced Mode Ativo
              </Badge>
            )}
          </div>
        );
      })()}

      <Separator />

      {/* Configurações Contextuais do Nó */}
      <div className="space-y-4">
        <h3 className="text-sm font-semibold">Configurações do Nó</h3>

        <FormField
          control={form.control}
          name="save_response_to"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Salvar Resposta Em</FormLabel>
              <FormControl>
                <Input placeholder="ai_response" {...field} />
              </FormControl>
              <FormDescription>
                Nome da variável onde a resposta da IA será salva
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="advanced_mode"
          render={({ field }) => (
            <FormItem className="flex items-center justify-between rounded-lg border p-3">
              <div>
                <FormLabel>Modo Avançado</FormLabel>
                <FormDescription>
                  Se ativado, não envia mensagem automaticamente. Use um nó "Enviar Mensagem" separado para enviar a resposta.
                </FormDescription>
              </div>
              <FormControl>
                <Switch
                  checked={field.value ?? false}
                  onCheckedChange={field.onChange}
                />
              </FormControl>
            </FormItem>
          )}
        />

        {!form.watch('advanced_mode') && (
          <FormField
            control={form.control}
            name="auto_send_message"
            render={({ field }) => (
              <FormItem className="flex items-center justify-between rounded-lg border p-3">
                <div>
                  <FormLabel>Enviar Mensagem Automaticamente</FormLabel>
                  <FormDescription>
                    Se desativado, a resposta será salva apenas na variável sem enviar mensagem.
                  </FormDescription>
                </div>
                <FormControl>
                  <Switch
                    checked={field.value ?? true}
                    onCheckedChange={field.onChange}
                  />
                </FormControl>
              </FormItem>
            )}
          />
        )}

        <FormField
          control={form.control}
          name="split_messages"
          render={({ field }) => (
            <FormItem className="flex items-center justify-between rounded-lg border p-3">
              <div>
                <FormLabel>Quebrar Mensagens Longas</FormLabel>
                <FormDescription>
                  Dividir mensagens longas em múltiplas mensagens menores, respeitando quebras de linha e palavras completas
                </FormDescription>
              </div>
              <FormControl>
                <Switch
                  checked={field.value ?? true}
                  onCheckedChange={field.onChange}
                />
              </FormControl>
            </FormItem>
          )}
        />

        {form.watch('split_messages') && (
          <FormField
            control={form.control}
            name="max_chars_per_message"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Máximo de Caracteres por Mensagem</FormLabel>
                <FormControl>
                  <Input
                    type="number"
                    min={50}
                    max={4096}
                    {...field}
                    onChange={(e) => field.onChange(parseInt(e.target.value) || 200)}
                  />
                </FormControl>
                <FormDescription>
                  Mensagens serão quebradas quando excederem este limite. Prioriza quebras de linha, depois quebra respeitando palavras completas. Delay de 1 segundo entre cada mensagem.
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        )}
      </div>

      {/* Configurações Avançadas (Fase 44) */}
      <AdvancedAIChatSettings form={form} />

      {/* Painel de Teste do Agent */}
      {selectedAgentName && agents.find(a => a.agent_name === selectedAgentName) && (() => {
        const agent = agents.find(a => a.agent_name === selectedAgentName)!;
        return (
          <>
            <Separator />
            <div className="rounded-lg border bg-muted/50 p-4">
              <h3 className="text-sm font-medium mb-3">Testar Agent</h3>
              <AITestPanel
                provider={providerFromModel(agent.model)}
                model={agent.model}
                systemMessage={agent.system_prompt}
                temperature={agent.temperature}
                maxTokens={agent.max_tokens}
                enableFunctionCalling={agent.enabled_tools.length > 0}
                enabledTools={agent.enabled_tools}
                maxToolIterations={5}
              />
            </div>
          </>
        );
      })()}
    </div>
  );
}

// ==============================================
// ADVANCED AI CHAT SETTINGS (Fase 44)
// ==============================================

function HintTooltip({ text }: { text: string }) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <HelpCircle className="h-3.5 w-3.5 text-muted-foreground cursor-help inline-block ml-1" />
        </TooltipTrigger>
        <TooltipContent side="right" className="max-w-xs text-xs leading-relaxed">
          {text}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function AdvancedAIChatSettings({ form }: { form: any }) {
  const [open, setOpen] = useState(false);

  const maxToolIterations = form.watch('max_tool_iterations') ?? 5;
  const historyMessages = form.watch('history_messages') ?? 6;
  const temperature = form.watch('temperature') ?? 0.7;

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="border rounded-lg">
      <CollapsibleTrigger className="flex w-full items-center justify-between px-4 py-3 text-sm font-medium hover:bg-accent/50 transition-colors rounded-lg">
        <span>Configuracoes avancadas do node</span>
        <ChevronRight
          className={`h-4 w-4 text-muted-foreground transition-transform duration-200 ${open ? 'rotate-90' : ''}`}
        />
      </CollapsibleTrigger>

      <CollapsibleContent className="px-4 pb-4 space-y-5">
        <div className="pt-1 text-xs text-muted-foreground">
          Estes campos sobrescrevem os valores do agent selecionado apenas para este node.
        </div>

        {/* max_tool_iterations */}
        <FormField
          control={form.control}
          name="max_tool_iterations"
          render={({ field }) => (
            <FormItem>
              <div className="flex items-center justify-between mb-2">
                <FormLabel className="text-sm">
                  Iteracoes maximas de tools
                  <HintTooltip text="Quantas tools a AI pode chamar em sequencia por turno. Valores baixos (1-3) economizam tokens mas podem cortar respostas complexas. Default: 5." />
                </FormLabel>
                <Badge variant="secondary" className="tabular-nums">
                  {maxToolIterations}
                </Badge>
              </div>
              <FormControl>
                <Slider
                  min={1}
                  max={15}
                  step={1}
                  value={[maxToolIterations]}
                  onValueChange={(v) => field.onChange(v[0])}
                  aria-label="Iteracoes maximas de tools"
                />
              </FormControl>
              <div className="flex justify-between text-xs text-muted-foreground mt-1">
                <span>1 (minimo)</span>
                <span>15 (maximo)</span>
              </div>
              <FormMessage />
            </FormItem>
          )}
        />

        {/* history_messages */}
        <FormField
          control={form.control}
          name="history_messages"
          render={({ field }) => (
            <FormItem>
              <div className="flex items-center justify-between mb-2">
                <FormLabel className="text-sm">
                  Historico de mensagens
                  <HintTooltip text="Quantas mensagens anteriores da conversa a AI recebe como contexto. 0 desabilita o historico. Default: 6." />
                </FormLabel>
                <Badge variant="secondary" className="tabular-nums">
                  {historyMessages === 0 ? 'desabilitado' : historyMessages}
                </Badge>
              </div>
              <FormControl>
                <Slider
                  min={0}
                  max={30}
                  step={1}
                  value={[historyMessages]}
                  onValueChange={(v) => field.onChange(v[0])}
                  aria-label="Historico de mensagens"
                />
              </FormControl>
              <div className="flex justify-between text-xs text-muted-foreground mt-1">
                <span>0 (sem historico)</span>
                <span>30 msgs</span>
              </div>
              <FormMessage />
            </FormItem>
          )}
        />

        {/* temperature */}
        <FormField
          control={form.control}
          name="temperature"
          render={({ field }) => (
            <FormItem>
              <div className="flex items-center justify-between mb-2">
                <FormLabel className="text-sm">
                  Temperatura
                  <HintTooltip text="Controla a criatividade da AI. 0 = determinístico e consistente, 2 = criativo e imprevisível. Para suporte ao cliente use 0.3-0.7. Default: 0.7." />
                </FormLabel>
                <Badge variant="secondary" className="tabular-nums">
                  {Number(temperature).toFixed(1)}
                </Badge>
              </div>
              <FormControl>
                <Slider
                  min={0}
                  max={2}
                  step={0.1}
                  value={[temperature]}
                  onValueChange={(v) => field.onChange(Math.round(v[0] * 10) / 10)}
                  aria-label="Temperatura da AI"
                />
              </FormControl>
              <div className="flex justify-between text-xs text-muted-foreground mt-1">
                <span>0 (deterministico)</span>
                <span>2 (caotico)</span>
              </div>
              <FormMessage />
            </FormItem>
          )}
        />

        {/* max_tokens */}
        <FormField
          control={form.control}
          name="max_tokens"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-sm">
                Max tokens por resposta
                <HintTooltip text="Limite de tokens gerados por resposta. 1 token ~ 4 caracteres. Respostas longas precisam de mais tokens. Faixa: 50-4000. Default: 1000." />
              </FormLabel>
              <FormControl>
                <Input
                  type="number"
                  min={50}
                  max={4000}
                  {...field}
                  onChange={(e) => {
                    const val = parseInt(e.target.value) || 1000;
                    field.onChange(Math.min(4000, Math.max(50, val)));
                  }}
                />
              </FormControl>
              <FormDescription>Entre 50 e 4000 tokens</FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />

        {/* enable_function_calling */}
        <FormField
          control={form.control}
          name="enable_function_calling"
          render={({ field }) => (
            <FormItem className="flex items-center justify-between rounded-lg border p-3">
              <div>
                <FormLabel className="text-sm">
                  Habilitar function calling
                  <HintTooltip text="Permite que a AI chame tools (funcoes) configuradas no agent. Desligar impede o uso de qualquer tool neste node." />
                </FormLabel>
              </div>
              <FormControl>
                <Switch
                  checked={field.value ?? true}
                  onCheckedChange={field.onChange}
                />
              </FormControl>
            </FormItem>
          )}
        />
      </CollapsibleContent>
    </Collapsible>
  );
}

function AIIntentForm({ form }: { form: any }) {
  const [intents, setIntents] = useState<Array<{ name: string; description: string }>>(
    form.getValues('intents') || []
  );

  const provider = form.watch('provider') || 'openai';

  const addIntent = () => {
    const newIntents = [...intents, { name: '', description: '' }];
    setIntents(newIntents);
    form.setValue('intents', newIntents);
  };

  const removeIntent = (index: number) => {
    const newIntents = intents.filter((_, i) => i !== index);
    setIntents(newIntents);
    form.setValue('intents', newIntents);
  };

  const updateIntent = (index: number, field: 'name' | 'description', value: string) => {
    const newIntents = [...intents];
    newIntents[index][field] = value;
    setIntents(newIntents);
    form.setValue('intents', newIntents);
  };

  return (
    <div className="space-y-4">
      <FormField
        control={form.control}
        name="provider"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Provider *</FormLabel>
            <Select onValueChange={field.onChange} defaultValue={field.value}>
              <FormControl>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione o provider" />
                </SelectTrigger>
              </FormControl>
              <SelectContent>
                <SelectItem value="openai">OpenAI</SelectItem>
                <SelectItem value="claude">Claude</SelectItem>
                <SelectItem value="gemini">Gemini</SelectItem>
              </SelectContent>
            </Select>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={form.control}
        name="model"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Model</FormLabel>
            <FormControl>
              <AIModelSelector
                provider={provider as AIProvider}
                value={field.value}
                onChange={field.onChange}
              />
            </FormControl>
            <FormDescription>
              Modelo específico (opcional)
            </FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <FormLabel>Intenções *</FormLabel>
          <Button type="button" variant="outline" size="sm" onClick={addIntent}>
            <Plus className="h-4 w-4 mr-1" />
            Adicionar
          </Button>
        </div>

        {intents.map((intent, index) => (
          <div key={index} className="border rounded-lg p-3 space-y-2">
            <div className="flex items-center justify-between">
              <Badge variant="outline">Intent {index + 1}</Badge>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => removeIntent(index)}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
            <Input
              placeholder="Nome (ex: agendar)"
              value={intent.name}
              onChange={(e) => updateIntent(index, 'name', e.target.value)}
            />
            <Input
              placeholder="Descrição (ex: Usuário quer agendar algo)"
              value={intent.description}
              onChange={(e) => updateIntent(index, 'description', e.target.value)}
            />
          </div>
        ))}

        <FormDescription>
          Defina as intenções que a IA deve detectar
        </FormDescription>
      </div>

      <FormField
        control={form.control}
        name="confidence_threshold"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Confidence Threshold</FormLabel>
            <FormControl>
              <Input
                type="number"
                step="0.1"
                min="0"
                max="1"
                {...field}
                onChange={(e) => field.onChange(parseFloat(e.target.value))}
              />
            </FormControl>
            <FormDescription>
              Confiança mínima (0-1) para aceitar a intenção
            </FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={form.control}
        name="save_intent_to"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Salvar Intenção Em</FormLabel>
            <FormControl>
              <Input placeholder="detected_intent" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
    </div>
  );
}

function AIKnowledgeSearchForm({ form }: { form: any }) {
  return (
    <div className="space-y-4">
      <FormField
        control={form.control}
        name="query_field"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Campo de Query</FormLabel>
            <FormControl>
              <Input placeholder="message.body" {...field} />
            </FormControl>
            <FormDescription>
              Campo do contexto a usar como busca
            </FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={form.control}
        name="match_threshold"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Match Threshold</FormLabel>
            <FormControl>
              <Input
                type="number"
                step="0.1"
                min="0"
                max="1"
                {...field}
                onChange={(e) => field.onChange(parseFloat(e.target.value))}
              />
            </FormControl>
            <FormDescription>
              Similaridade mínima (0-1) para retornar resultado
            </FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={form.control}
        name="top_k"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Top K Results</FormLabel>
            <FormControl>
              <Input
                type="number"
                min="1"
                max="10"
                {...field}
                onChange={(e) => field.onChange(parseInt(e.target.value))}
              />
            </FormControl>
            <FormDescription>
              Quantidade máxima de resultados
            </FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={form.control}
        name="save_results_to"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Salvar Resultados Em</FormLabel>
            <FormControl>
              <Input placeholder="knowledge_results" {...field} />
            </FormControl>
            <FormDescription>
              Nome da variável (array de resultados)
            </FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={form.control}
        name="save_best_match_to"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Salvar Melhor Match Em</FormLabel>
            <FormControl>
              <Input placeholder="best_match_content" {...field} />
            </FormControl>
            <FormDescription>
              Nome da variável (conteúdo do melhor resultado)
            </FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />
    </div>
  );
}

function AIQuestionForm({ form }: { form: any }) {
  const extractFields: string[] = form.watch('extract_fields') || [];
  const updateField = (idx: number, val: string) => {
    const next = extractFields.map((f, i) => (i === idx ? val : f));
    form.setValue('extract_fields', next, { shouldValidate: true });
  };
  const addField = () => {
    form.setValue('extract_fields', [...extractFields, ''], { shouldValidate: true });
  };
  const removeField = (idx: number) => {
    form.setValue('extract_fields', extractFields.filter((_, i) => i !== idx), {
      shouldValidate: true,
    });
  };

  return (
    <div className="space-y-4">
      <FormField
        control={form.control}
        name="question_text"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Texto da Pergunta *</FormLabel>
            <FormControl>
              <Textarea
                placeholder="Qual é o seu nome completo, {{contact.name}}?"
                rows={3}
                {...field}
              />
            </FormControl>
            <FormDescription>
              Pergunta a ser feita ao usuário (aceita templates)
            </FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={form.control}
        name="extract_fields"
        render={() => (
          <FormItem>
            <FormLabel>Campos a Extrair</FormLabel>
            <div className="space-y-2">
              {extractFields.map((field, idx) => (
                <div key={idx} className="flex gap-2 items-center">
                  <Input
                    placeholder={`ex: nome_completo, email, cidade`}
                    value={field}
                    onChange={(e) => updateField(idx, e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => removeField(idx)}
                    aria-label="remover campo"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" onClick={addField}>
                <Plus className="h-4 w-4 mr-1" />
                adicionar campo
              </Button>
            </div>
            <FormDescription>
              Lista de campos que a IA deve extrair da resposta do usuário e salvar em
              attributes_json/variables.
            </FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={form.control}
        name="timeout_hours"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Timeout (horas)</FormLabel>
            <FormControl>
              <Input
                type="number"
                min={1}
                max={168}
                {...field}
                onChange={(e) => field.onChange(parseInt(e.target.value) || 24)}
              />
            </FormControl>
            <FormDescription>
              Tempo máximo de espera (1-168h = até 7 dias). A execução pausa até o
              usuário responder ou o timeout estourar.
            </FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />
    </div>
  );
}

// ==============================================
// AI TOOLS SELECTOR
// ==============================================


// ==============================================
// AI AGENT HANDOFF FORM
// ==============================================

function AIAgentHandoffForm({ form }: { form: any }) {
  const [routes, setRoutes] = useState<Array<{ intent: string; target_agent: string; description: string }>>(
    form.getValues('intent_routes') || []
  );

  const strategy = form.watch('handoff_strategy') || 'intent';
  // Fase 85 Onda 6: dropdown de agentes reais do AI Hub (antes texto livre → typo virava agente fantasma).
  const { agents } = useAIAgents();

  const addRoute = () => {
    const newRoutes = [...routes, { intent: '', target_agent: '', description: '' }];
    setRoutes(newRoutes);
    form.setValue('intent_routes', newRoutes);
  };

  const removeRoute = (index: number) => {
    const newRoutes = routes.filter((_, i) => i !== index);
    setRoutes(newRoutes);
    form.setValue('intent_routes', newRoutes);
  };

  const updateRoute = (index: number, field: 'intent' | 'target_agent' | 'description', value: string) => {
    const newRoutes = [...routes];
    newRoutes[index][field] = value;
    setRoutes(newRoutes);
    form.setValue('intent_routes', newRoutes);
  };

  return (
    <div className="space-y-4">
      <FormField
        control={form.control}
        name="handoff_strategy"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Estratégia de Handoff *</FormLabel>
            <Select onValueChange={field.onChange} defaultValue={field.value}>
              <FormControl>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione a estratégia" />
                </SelectTrigger>
              </FormControl>
              <SelectContent>
                <SelectItem value="intent">Intent-Based (Baseado em Intenção)</SelectItem>
                <SelectItem value="manual">Manual (Baseado em Variável)</SelectItem>
                <SelectItem value="auto">Auto (IA Decide) - Em Breve</SelectItem>
              </SelectContent>
            </Select>
            <FormDescription>
              Como determinar qual agent receberá a conversa
            </FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />

      {strategy === 'intent' && (
        <>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <FormLabel>Rotas de Intent</FormLabel>
              <Button type="button" variant="outline" size="sm" onClick={addRoute}>
                + Adicionar Rota
              </Button>
            </div>

            {routes.map((route, index) => (
              <div key={index} className="rounded-lg border p-3 space-y-2 bg-muted/50">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 space-y-2">
                    <Input
                      placeholder="Nome da intenção (ex: vendas, suporte)"
                      value={route.intent}
                      onChange={(e) => updateRoute(index, 'intent', e.target.value)}
                    />
                    <Select
                      value={route.target_agent || ''}
                      onValueChange={(v) => updateRoute(index, 'target_agent', v)}
                    >
                      <SelectTrigger><SelectValue placeholder="Agent de destino" /></SelectTrigger>
                      <SelectContent>
                        {(agents || []).map((agent) => (
                          <SelectItem key={agent.id} value={agent.agent_name}>{agent.agent_name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input
                      placeholder="Descrição (opcional)"
                      value={route.description}
                      onChange={(e) => updateRoute(index, 'description', e.target.value)}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => removeRoute(index)}
                  >
                    ✕
                  </Button>
                </div>
              </div>
            ))}

            {routes.length === 0 && (
              <div className="text-center py-6 text-sm text-muted-foreground border border-dashed rounded-lg">
                Nenhuma rota configurada. Clique em &quot;Adicionar Rota&quot; para começar.
              </div>
            )}
          </div>

          <FormField
            control={form.control}
            name="routing_variable"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Variável de Routing</FormLabel>
                <FormControl>
                  <Input placeholder="detected_intent" {...field} />
                </FormControl>
                <FormDescription>
                  Variável do contexto que contém a intenção (geralmente vem de AI Intent Detection)
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        </>
      )}

      {strategy === 'manual' && (
        <FormField
          control={form.control}
          name="routing_variable"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Variável com Nome do Agent</FormLabel>
              <FormControl>
                <Input placeholder="target_agent_name" {...field} />
              </FormControl>
              <FormDescription>
                Variável do contexto que contém o nome do agent de destino
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
      )}

      <FormField
        control={form.control}
        name="default_agent"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Agent Padrão (opcional)</FormLabel>
            <Select value={field.value || ''} onValueChange={field.onChange}>
              <FormControl>
                <SelectTrigger><SelectValue placeholder="Nenhum (usa a saída 'Padrão')" /></SelectTrigger>
              </FormControl>
              <SelectContent>
                {(agents || []).map((agent) => (
                  <SelectItem key={agent.id} value={agent.agent_name}>{agent.agent_name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FormDescription>
              Agent para onde transferir se nenhuma rota combinar. Vazio = usa a saída "Padrão" do bloco.
            </FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />

      <Separator />

      <div className="space-y-4">
        <h3 className="text-sm font-semibold">Contexto da Conversa</h3>

        <FormField
          control={form.control}
          name="pass_conversation_history"
          render={({ field }) => (
            <FormItem className="flex items-center justify-between rounded-lg border p-3 bg-muted/30">
              <div className="space-y-0.5">
                <FormLabel className="font-semibold">Passar Histórico</FormLabel>
                <FormDescription>
                  Carregar últimas mensagens no contexto para o próximo agent
                </FormDescription>
              </div>
              <FormControl>
                <Switch
                  checked={field.value ?? true}
                  onCheckedChange={field.onChange}
                />
              </FormControl>
            </FormItem>
          )}
        />

        {form.watch('pass_conversation_history') && (
          <FormField
            control={form.control}
            name="max_history_messages"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Máximo de Mensagens</FormLabel>
                <FormControl>
                  <Input
                    type="number"
                    min="1"
                    max="100"
                    {...field}
                    onChange={(e) => field.onChange(parseInt(e.target.value))}
                  />
                </FormControl>
                <FormDescription>
                  Quantidade de mensagens recentes para passar no contexto
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        )}

        <FormField
          control={form.control}
          name="save_handoff_to"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Salvar Info em</FormLabel>
              <FormControl>
                <Input placeholder="handoff_info" {...field} />
              </FormControl>
              <FormDescription>
                Nome da variável para salvar informações do handoff
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
      </div>

      <div className="rounded-lg bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 p-3">
        <h4 className="text-sm font-medium text-blue-900 dark:text-blue-100 mb-1">
          💡 Como funciona
        </h4>
        <ul className="text-xs text-blue-700 dark:text-blue-300 space-y-1 list-disc list-inside">
          <li>
            Este nó funciona como um <strong>router</strong> - cria branches dinâmicas baseadas nas rotas configuradas
          </li>
          <li>
            Cada rota de intent cria uma branch com o nome do <code>target_agent</code>
          </li>
          <li>
            Conecte um nó <strong>AI Chat</strong> em cada branch com o agent_name correspondente
          </li>
          <li>
            Exemplo: intent &quot;vendas&quot; → branch &quot;sales_agent&quot; → AI Chat com agent_name=&quot;sales_agent&quot;
          </li>
        </ul>
      </div>
    </div>
  );
}

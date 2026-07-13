/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { triggerSchemas } from '@/lib/automation/schemas';
import {
  flattenPayloadPaths,
  parseExamplePayload,
  type PayloadVariable,
} from '@/lib/automation/flattenPayload';
import { Copy, Check, Plus, Trash2, Wand2, Radio, Loader2 } from 'lucide-react';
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
import { TagNameSelect } from './TagNameSelect';
import type { AutomationNode } from '@/types/automation';
import { supabase, SUPABASE_URL } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

interface TriggerConfigFormProps {
  node: AutomationNode;
  onSave: (config: any) => Promise<void>;
  onClose: () => void;
}

// Sem schemas locais — todos vêm de triggerSchemas (fonte única)

export function TriggerConfigForm({ node, onSave, onClose }: TriggerConfigFormProps) {
  const [isSaving, setIsSaving] = useState(false);
  const [pipelines, setPipelines] = useState<any[]>([]);
  const [stages, setStages] = useState<any[]>([]);
  const [loadingPipelines, setLoadingPipelines] = useState(false);
  // TRG-01 (Fase 100-03): canais reais da org p/ o Select do filtro de new_message.
  const [channels, setChannels] = useState<any[]>([]);
  // BUG-04 (multi-tenant): RLS de pipelines/stages é permissiva (user_has_org_access);
  // sem .eq('org_id') os Selects de pipeline/estágio vazam nomes de outras orgs.
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;

  // Selecionar schema baseado no subtype
  const getSchema = () => {
    const key = node.node_subtype as keyof typeof triggerSchemas;
    return triggerSchemas[key] ?? triggerSchemas['manual'];
  };

  // Para webhook, garante que o node já tem um UUID antes do form montar.
  // node.config normalmente vem com webhook_id preenchido (Automations.tsx gera na criação),
  // mas nodes antigos ou duplicados podem estar sem — gera aqui como fallback defensivo.
  const initialDefaults = (() => {
    const cfg: Record<string, any> = { ...(node.config || {}) };
    if (node.node_subtype === 'webhook' && !cfg.webhook_id) {
      cfg.webhook_id = crypto.randomUUID();
    }
    return cfg;
  })();

  const form = useForm<Record<string, any>>({
    resolver: zodResolver(getSchema()) as never,
    defaultValues: initialDefaults as never,
  });

  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  // Fase 84-01: captura de variáveis do payload do webhook via JSON de exemplo
  const [exampleJson, setExampleJson] = useState('');
  const [manualPath, setManualPath] = useState('');
  // Fase 84-05: modo "escutar webhook" — espera uma chamada REAL chegar e registra
  // as variáveis do payload recebido (estilo teste de webhook do Make/Zapier).
  const [isListening, setIsListening] = useState(false);
  const listenStartRef = useRef<string>('');

  const LISTEN_TIMEOUT_MS = 120_000;
  const LISTEN_POLL_MS = 3_000;

  useEffect(() => {
    if (!isListening) return;
    const startedAt = listenStartRef.current;
    const deadline = Date.now() + LISTEN_TIMEOUT_MS;

    const interval = setInterval(async () => {
      if (Date.now() > deadline) {
        setIsListening(false);
        toast({
          title: 'Nenhuma chamada recebida',
          description:
            'Escuta encerrada após 2 minutos. Dispare o webhook do sistema externo e clique em "Escutar" de novo.',
          variant: 'destructive',
        });
        return;
      }
      try {
        // Automação inativa: o edge grava captura de teste (is_simulation=true).
        // Automação ativa: a execução real já carrega trigger_data.payload.
        const { data } = await supabase
          .from('automation_executions_crmecoup')
          .select('trigger_data, started_at')
          .eq('automation_id', node.automation_id)
          .gte('started_at', startedAt)
          .order('started_at', { ascending: false })
          .limit(5);

        const webhookId = form.getValues('webhook_id');
        const hit = (data || []).find(
          (r: any) =>
            r.trigger_data?.webhook_id === webhookId &&
            r.trigger_data?.payload &&
            typeof r.trigger_data.payload === 'object'
        );
        if (!hit) return;

        // O find acima já garante trigger_data não-nulo com payload objeto; o tipo
        // gerado (Json | null) não carrega essa prova — cast estreito só pra leitura.
        const payload = (hit.trigger_data as Record<string, any>).payload;
        const extracted = flattenPayloadPaths(payload);
        setIsListening(false);

        if (extracted.length === 0) {
          setExampleJson(JSON.stringify(payload, null, 2));
          toast({
            title: 'Chamada recebida, mas payload vazio',
            description: 'O webhook chegou sem campos utilizáveis no corpo/query.',
            variant: 'destructive',
          });
          return;
        }

        // Merge: preserva rótulos já editados de paths que continuam existindo
        const existing =
          (form.getValues('payload_variables') as
            | { path: string; label?: string; sample?: string }[]
            | undefined) || [];
        const byPath = new Map(existing.map((v) => [v.path, v.label] as const));
        form.setValue(
          'payload_variables',
          extracted.map((v) => ({ ...v, label: byPath.get(v.path) })),
          { shouldDirty: true }
        );
        setExampleJson(JSON.stringify(payload, null, 2));
        toast({
          title: `Payload recebido: ${extracted.length} variáveis registradas`,
          description: 'Confira a lista abaixo e clique em Salvar para gravar.',
        });
      } catch (err) {
        console.error('escutar webhook: poll falhou', err);
      }
    }, LISTEN_POLL_MS);

    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isListening]);

  const startListening = () => {
    listenStartRef.current = new Date().toISOString();
    setIsListening(true);
  };

  // URL do projeto Supabase (usada para montar o endpoint público do webhook)
  const supabaseUrl: string = SUPABASE_URL;

  // Carregar pipelines e estágios se for trigger de mudança de stage
  useEffect(() => {
    if (node.node_subtype === 'deal_stage_change' || node.node_subtype === 'deal_outcome') {
      loadPipelines();
    }
    if (node.node_subtype === 'new_message') {
      loadChannels();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node.node_subtype, orgId]);

  // TRG-01 (Fase 100-03): espelho de loadPipelines — canais reais da org, pro Select
  // do filtro de new_message (matcher compara config.channel contra o `type` do canal).
  const loadChannels = async () => {
    if (!orgId) { setChannels([]); return; }
    try {
      const { data, error } = await supabase
        .from('channels_crmecoup').select('id, name, type').eq('org_id', orgId).order('name');
      if (error) throw error;
      setChannels(data || []);
    } catch (e) { console.error('Error loading channels:', e); }
  };

  const loadPipelines = async () => {
    if (!orgId) {
      setPipelines([]);
      setStages([]);
      return;
    }
    setLoadingPipelines(true);
    try {
      const { data, error } = await supabase
        .from('pipelines_crmecoup')
        .select('id, name')
        .eq('org_id', orgId)
        .order('name');

      if (error) throw error;
      setPipelines(data || []);

      // Carregar todos os estágios de todos os pipelines da org
      const { data: stagesData, error: stagesError } = await supabase
        .from('stages_crmecoup')
        .select('id, name, pipeline_id')
        .eq('org_id', orgId)
        .order('position');

      if (stagesError) throw stagesError;
      setStages(stagesData || []);
    } catch (error) {
      console.error('Error loading pipelines:', error);
    } finally {
      setLoadingPipelines(false);
    }
  };

  const handleSubmit = async (data: any) => {
    setIsSaving(true);
    try {
      await onSave(data);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  // Renderizar campos específicos baseado no tipo
  const renderFields = () => {
    switch (node.node_subtype) {
      case 'new_message':
        return (
          <>
            <FormField
              control={form.control}
              name="direction"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Direção da Mensagem</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione a direção" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="in">Entrada (Recebida)</SelectItem>
                      <SelectItem value="out">Saída (Enviada)</SelectItem>
                      <SelectItem value="both">Ambas</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormDescription>
                    Disparar quando receber ou enviar mensagens
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="channel"
              render={({ field }) => {
                const LABELS: Record<string, string> = {
                  whatsapp: 'WhatsApp (UazAPI)', whatsapp_cloud: 'WhatsApp (Oficial / Meta)',
                  whatsapp_gupshup: 'WhatsApp (Gupshup)', ig: 'Instagram',
                };
                const types = Array.from(new Set((channels || []).map((c: any) => c.type).filter(Boolean)));
                const options = types.length > 0 ? types : Object.keys(LABELS);
                return (
                  <FormItem>
                    <FormLabel>Canal (Opcional)</FormLabel>
                    <Select onValueChange={(v) => field.onChange(v === '__all__' ? '' : v)} value={field.value || '__all__'}>
                      <FormControl><SelectTrigger><SelectValue placeholder="Qualquer canal" /></SelectTrigger></FormControl>
                      <SelectContent>
                        <SelectItem value="__all__">Qualquer canal</SelectItem>
                        {options.map((t) => (<SelectItem key={t} value={t}>{LABELS[t] || t}</SelectItem>))}
                      </SelectContent>
                    </Select>
                    <FormDescription>Deixe em "Qualquer canal" para não filtrar.</FormDescription>
                    <FormMessage />
                  </FormItem>
                );
              }}
            />
          </>
        );

      case 'deal_stage_change': {
        const selectedPipelineId = form.watch('pipeline_id');
        const filteredStages = selectedPipelineId
          ? stages.filter(s => s.pipeline_id === selectedPipelineId)
          : stages;

        return (
          <>
            <FormField
              control={form.control}
              name="pipeline_id"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Pipeline (Opcional)</FormLabel>
                  {/* Fase 85 Onda 3: sentinela __all__ NUNCA é persistida (vira '' = sem filtro).
                      Salvar '__all__' fazia o matcher comparar contra UUID e a automação nunca disparava. */}
                  <Select
                    onValueChange={(v) => field.onChange(v === '__all__' ? '' : v)}
                    value={field.value || '__all__'}
                    disabled={loadingPipelines}
                  >
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder={loadingPipelines ? "Carregando..." : "Todos os pipelines"} />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="__all__">Todos os pipelines</SelectItem>
                      {pipelines.map((pipeline) => (
                        <SelectItem key={pipeline.id} value={pipeline.id}>
                          {pipeline.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormDescription>
                    Deixe vazio para qualquer pipeline
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="from_stage"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Estágio Anterior (Opcional)</FormLabel>
                  <Select
                    onValueChange={(v) => field.onChange(v === '__all__' ? '' : v)}
                    value={field.value || '__all__'}
                    disabled={loadingPipelines}
                  >
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Qualquer estágio anterior" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="__all__">Qualquer estágio anterior</SelectItem>
                      {filteredStages.map((stage) => (
                        <SelectItem key={stage.id} value={stage.id}>
                          {stage.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormDescription>
                    Disparar apenas quando sair deste estágio
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="to_stage"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Novo Estágio (Opcional)</FormLabel>
                  <Select
                    onValueChange={(v) => field.onChange(v === '__all__' ? '' : v)}
                    value={field.value || '__all__'}
                    disabled={loadingPipelines}
                  >
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Qualquer novo estágio" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="__all__">Qualquer novo estágio</SelectItem>
                      {filteredStages.map((stage) => (
                        <SelectItem key={stage.id} value={stage.id}>
                          {stage.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormDescription>
                    Disparar apenas quando entrar neste estágio
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );
      }

      case 'deal_outcome':
        return (
          <>
            <FormField
              control={form.control}
              name="outcome"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Desfecho</FormLabel>
                  {/* Fase 85 Onda 3: sentinela __all__ NUNCA é persistida (vira '' = sem filtro). */}
                  <Select
                    onValueChange={(v) => field.onChange(v === '__all__' ? '' : v)}
                    value={field.value || '__all__'}
                  >
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Qualquer desfecho" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="__all__">Qualquer desfecho (ganho ou perdido)</SelectItem>
                      <SelectItem value="won">Ganho</SelectItem>
                      <SelectItem value="lost">Perdido</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormDescription>
                    Reabertura de negócio (voltar para aberto) não dispara este gatilho.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="pipeline_id"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Pipeline (Opcional)</FormLabel>
                  {/* Fase 85 Onda 3: sentinela __all__ NUNCA é persistida (vira '' = sem filtro).
                      Salvar '__all__' fazia o matcher comparar contra UUID e a automação nunca disparava. */}
                  <Select
                    onValueChange={(v) => field.onChange(v === '__all__' ? '' : v)}
                    value={field.value || '__all__'}
                    disabled={loadingPipelines}
                  >
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder={loadingPipelines ? "Carregando..." : "Todos os pipelines"} />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="__all__">Todos os pipelines</SelectItem>
                      {pipelines.map((pipeline) => (
                        <SelectItem key={pipeline.id} value={pipeline.id}>
                          {pipeline.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormDescription>
                    Deixe vazio para qualquer pipeline
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );

      case 'new_contact':
        // Fase 85 Onda 2: os campos "Origem" e "Com Tag" eram config morta — o dispatcher não
        // filtrava por eles, então a automação disparava pra TODO contato novo (inclusive importação
        // em massa) mesmo com o filtro preenchido. Removidos até existir suporte real no disparo.
        return (
          <FormItem>
            <FormLabel>Novo Contato</FormLabel>
            <FormDescription>
              Dispara sempre que um contato novo é criado na organização. Sem filtros
              (dispara inclusive para importações em massa).
            </FormDescription>
          </FormItem>
        );

      // Fase 107-01: schema tag_name é optional (triggers.ts:31) e o dispatcher SQL
      // trata vazio como "qualquer tag" (20260702010000:58-62); sem allowVariables
      // porque o matcher SQL não interpola (lição da 104-03b: picker de variável
      // aqui venderia uma variável que nunca resolve).
      case 'tag_added':
        return (
          <FormField
            control={form.control}
            name="tag_name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Nome da Tag</FormLabel>
                <FormControl>
                  <TagNameSelect
                    placeholder="vazio = qualquer tag"
                    value={field.value || ''}
                    onChange={field.onChange}
                    name={field.name}
                  />
                </FormControl>
                <FormDescription>
                  Dispara quando a tag for adicionada a um contato. Vazio = dispara para qualquer tag.
                  O filtro roda no banco (sem diferenciar maiúsculas) e NÃO aceita variáveis {'{{...}}'}.
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        );

      case 'scheduled':
        return (
          <>
            <FormField
              control={form.control}
              name="schedule_type"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Tipo de Agendamento</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione o tipo" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="interval">Intervalo (minutos)</SelectItem>
                      <SelectItem value="cron">Expressão Cron</SelectItem>
                      <SelectItem value="specific_time">Horário Específico</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            {form.watch('schedule_type') === 'interval' && (
              <FormField
                control={form.control}
                name="interval_minutes"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Intervalo</FormLabel>
                    {/* Fase 85 Onda 3: só valores válidos (o cron aceita 1-59 ou múltiplo de 60
                        até 1380). Antes era campo numérico livre: 90 min desagendava em silêncio. */}
                    <Select
                      onValueChange={(v) => field.onChange(Number(v))}
                      value={field.value ? String(field.value) : ''}
                    >
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Selecione o intervalo" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="5">A cada 5 minutos</SelectItem>
                        <SelectItem value="10">A cada 10 minutos</SelectItem>
                        <SelectItem value="15">A cada 15 minutos</SelectItem>
                        <SelectItem value="30">A cada 30 minutos</SelectItem>
                        <SelectItem value="60">A cada 1 hora</SelectItem>
                        <SelectItem value="120">A cada 2 horas</SelectItem>
                        <SelectItem value="180">A cada 3 horas</SelectItem>
                        <SelectItem value="360">A cada 6 horas</SelectItem>
                        <SelectItem value="720">A cada 12 horas</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormDescription>
                      Para horário fixo (ex: todo dia às 9h), use "Horário Específico".
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
            {form.watch('schedule_type') === 'cron' && (
              <FormField
                control={form.control}
                name="cron_expression"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Expressão Cron (UTC)</FormLabel>
                    <FormControl>
                      <Input placeholder="0 12 * * *" {...field} />
                    </FormControl>
                    <FormDescription>
                      {/* Fase 85 Onda 2: cron roda em UTC (pg_cron), não no fuso local. */}
                      Roda em UTC. Ex: <code>0 12 * * *</code> = todo dia às 9h de Brasília
                      (BRT = UTC-3). Para hora local, use "Horário Específico".
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
            {form.watch('schedule_type') === 'specific_time' && (
              <FormField
                control={form.control}
                name="specific_time"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Horário</FormLabel>
                    <FormControl>
                      <Input type="time" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
          </>
        );

      case 'webhook': {
        const webhookId = form.watch('webhook_id') as string | undefined;
        const endpoint = webhookId
          ? `${supabaseUrl}/functions/v1/automation-webhook/${webhookId}`
          : '';
        const payloadVariables: PayloadVariable[] =
          (form.watch('payload_variables') as PayloadVariable[] | undefined) || [];

        const setPayloadVariables = (vars: PayloadVariable[]) => {
          form.setValue('payload_variables', vars, { shouldDirty: true });
        };

        const handleExtractVariables = () => {
          const parsed = parseExamplePayload(exampleJson);
          if (parsed === null) {
            toast({
              title: 'JSON inválido',
              description: 'Cole um objeto JSON válido (ex: {"nome": "Maria", "email": "m@x.com"}).',
              variant: 'destructive',
            });
            return;
          }
          const extracted = flattenPayloadPaths(parsed);
          if (extracted.length === 0) {
            toast({
              title: 'Nenhuma variável encontrada',
              description: 'O JSON colado não tem campos utilizáveis.',
              variant: 'destructive',
            });
            return;
          }
          // Merge: mantém labels já editados de paths que continuam existindo
          const byPath = new Map(payloadVariables.map((v) => [v.path, v]));
          const merged = extracted.map((v) => ({
            ...v,
            label: byPath.get(v.path)?.label,
          }));
          setPayloadVariables(merged);
          toast({
            title: `${merged.length} variáveis registradas`,
            description: 'Elas ficam disponíveis no seletor "inserir variável" dos outros nós.',
          });
        };

        const handleAddManualPath = () => {
          const path = manualPath.trim().replace(/^webhook_payload\./, '');
          if (!path) return;
          if (payloadVariables.some((v) => v.path === path)) {
            setManualPath('');
            return;
          }
          setPayloadVariables([...payloadVariables, { path }]);
          setManualPath('');
        };

        const handleRemoveVariable = (path: string) => {
          setPayloadVariables(payloadVariables.filter((v) => v.path !== path));
        };

        const handleLabelChange = (path: string, label: string) => {
          setPayloadVariables(
            payloadVariables.map((v) =>
              v.path === path ? { ...v, label: label || undefined } : v
            )
          );
        };

        const handleCopy = async () => {
          if (!endpoint) return;
          try {
            await navigator.clipboard.writeText(endpoint);
            setCopied(true);
            toast({
              title: 'Endpoint copiado',
              description: 'URL do webhook copiada para a área de transferência.',
            });
            setTimeout(() => setCopied(false), 2000);
          } catch (err) {
            toast({
              title: 'Erro ao copiar',
              description: 'Não foi possível copiar. Selecione manualmente.',
              variant: 'destructive',
            });
          }
        };

        return (
          <>
            <FormField
              control={form.control}
              name="webhook_id"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>webhook_id (UUID)</FormLabel>
                  <FormControl>
                    <Input
                      readOnly
                      className="font-mono text-xs bg-muted"
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>
                    Identificador único gerado automaticamente. Não edite.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormItem>
              <FormLabel>Endpoint do webhook</FormLabel>
              <div className="flex gap-2">
                <Input
                  value={endpoint}
                  readOnly
                  className="font-mono text-xs"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={handleCopy}
                  disabled={!endpoint}
                  aria-label="Copiar endpoint"
                >
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                </Button>
              </div>
              <FormDescription>
                Faça <code className="text-xs">POST</code> nessa URL com{' '}
                <code className="text-xs">Content-Type: application/json</code>.
                O corpo fica disponível nas variáveis da automação.
                Se você definir um segredo abaixo, envie o header{' '}
                <code className="text-xs">X-Webhook-Secret</code> a cada requisição.
              </FormDescription>
            </FormItem>

            <FormField
              control={form.control}
              name="webhook_secret"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Segredo (opcional)</FormLabel>
                  <FormControl>
                    <Input
                      type="password"
                      placeholder="deixe em branco para endpoint público"
                      {...field}
                      value={field.value ?? ''}
                    />
                  </FormControl>
                  <FormDescription>
                    Se preenchido, requisições sem o header{' '}
                    <code className="text-xs">X-Webhook-Secret</code> correspondente
                    serão rejeitadas com 401/403.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* Fase 84-01/84-05: variáveis do payload */}
            <div className="rounded-lg border p-3 space-y-3">
              <div>
                <FormLabel>Variáveis do payload</FormLabel>
                <p className="text-xs text-muted-foreground mt-1">
                  Clique em <strong>Escutar webhook</strong> e dispare uma chamada real
                  do sistema externo: o payload recebido registra as variáveis
                  automaticamente. Elas ficam disponíveis nos outros nós via{' '}
                  <code className="text-xs">{'{{webhook_payload.campo}}'}</code>.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant={isListening ? 'destructive' : 'default'}
                  size="sm"
                  onClick={() => (isListening ? setIsListening(false) : startListening())}
                  disabled={!webhookId}
                  data-testid="webhook-listen-button"
                >
                  {isListening ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Aguardando chamada... (cancelar)
                    </>
                  ) : (
                    <>
                      <Radio className="h-4 w-4 mr-2" />
                      Escutar webhook
                    </>
                  )}
                </Button>
                {isListening && (
                  <span className="text-xs text-muted-foreground">
                    Dispare o webhook agora (até 2 min). Funciona com a automação
                    desativada.
                  </span>
                )}
              </div>

              <details className="text-xs">
                <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                  Ou cole um JSON de exemplo manualmente
                </summary>
                <div className="space-y-2 mt-2">
                  <Textarea
                    value={exampleJson}
                    onChange={(e) => setExampleJson(e.target.value)}
                    placeholder={'{"nome": "Maria", "telefone": "51999998888", "email": "maria@exemplo.com"}'}
                    className="font-mono text-xs"
                    rows={5}
                    data-testid="webhook-example-json"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={handleExtractVariables}
                    disabled={!exampleJson.trim()}
                    data-testid="webhook-extract-variables"
                  >
                    <Wand2 className="h-4 w-4 mr-2" />
                    Extrair variáveis do JSON
                  </Button>
                </div>
              </details>

              {payloadVariables.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    {payloadVariables.length} variáveis registradas
                  </p>
                  <div className="max-h-56 overflow-y-auto space-y-1.5">
                    {payloadVariables.map((v) => (
                      <div
                        key={v.path}
                        className="flex items-center gap-2 rounded border bg-muted/30 px-2 py-1.5"
                      >
                        <div className="flex-1 min-w-0">
                          <code className="text-[11px] text-primary font-mono block truncate">
                            {`{{webhook_payload.${v.path}}}`}
                          </code>
                          {v.sample !== undefined && (
                            <span className="text-[10px] text-muted-foreground block truncate">
                              ex: {v.sample}
                            </span>
                          )}
                        </div>
                        <Input
                          value={v.label || ''}
                          onChange={(e) => handleLabelChange(v.path, e.target.value)}
                          placeholder="rótulo (opcional)"
                          className="h-7 w-36 text-xs"
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-destructive"
                          onClick={() => handleRemoveVariable(v.path)}
                          aria-label={`Remover variável ${v.path}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex gap-2">
                <Input
                  value={manualPath}
                  onChange={(e) => setManualPath(e.target.value)}
                  placeholder="adicionar path manual (ex: lead.origem)"
                  className="h-8 text-xs font-mono"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddManualPath();
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8"
                  onClick={handleAddManualPath}
                  disabled={!manualPath.trim()}
                >
                  <Plus className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          </>
        );
      }

      default:
        return null;
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
        {renderFields()}

        <FormField
          control={form.control}
          name="description"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Descrição (Opcional)</FormLabel>
              <FormControl>
                <Textarea
                  placeholder="Descreva quando este trigger deve disparar..."
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="flex gap-2 pt-4">
          <Button type="submit" disabled={isSaving} className="flex-1">
            {isSaving ? 'Salvando...' : 'Salvar'}
          </Button>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
        </div>
      </form>
    </Form>
  );
}

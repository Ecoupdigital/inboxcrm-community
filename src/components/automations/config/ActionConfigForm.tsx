/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { ChevronUp, ChevronDown, X, Plus } from 'lucide-react';
import { actionSchemas } from '@/lib/automation/schemas';
import { useCustomFields } from '@/hooks/useCustomFields';
import { useFeatureFlag } from '@/hooks/useFeatureFlag';
// Fase 85 Onda 6: hooks pra trocar UUID cru por dropdowns (org-scoped).
import { usePipelines } from '@/hooks/usePipelines';
import { useStages } from '@/hooks/useStages';
import { useMembers } from '@/hooks/useMembers';
import { useCampaigns } from '@/hooks/useCampaigns';
import { buildContactWriteGroups, buildCustomFieldGroups } from '@/lib/automation/fieldCatalog';
import { computeUpstreamOutputs } from '@/lib/automation/nodeOutputs';
import { FieldPathPicker } from './FieldPathPicker';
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
import { Badge } from '@/components/ui/badge';
import type { AutomationNode, AutomationEdge } from '@/types/automation';
import type { PayloadVariable } from '@/lib/automation/flattenPayload';
import { ContactMultiSelect } from './ContactMultiSelect';
import { TextareaWithVariables } from './TextareaWithVariables';
import { TagNameSelect } from './TagNameSelect';
// Fase 88: nó send_template (template WhatsApp aprovado via Gupshup)
import { useChannels } from '@/hooks/useChannels';
import { useGupshupTemplates } from '@/hooks/useGupshupTemplates';
import { extractParamCount, extractQuickReplyButtons } from '@/lib/gupshup-utils';
// Fase 97: reuso do configurador de template oficial (Meta Cloud) da Fase 99/campanhas
import { CampaignTemplateConfigurator } from '@/components/campaigns/CampaignTemplateConfigurator';
import type { CampaignTemplateConfig } from '@/types/campaigns';
// Fase 107-02d: derivação dos botões QUICK_REPLY do template selecionado (send_template).
import { parseTemplateParams } from '@/lib/wacl-template-send';
import { mergeTemplateButtons, type TemplateButtonConfig } from '@/lib/automation/templateButtons';

interface ActionConfigFormProps {
  node: AutomationNode;
  onSave: (config: any) => Promise<void>;
  onClose: () => void;
  /** Fase 84-02: variáveis do payload do trigger webhook da automação */
  webhookVariables?: PayloadVariable[];
  /** Fase 100-02 (S2): canvas completo — alimenta computeUpstreamOutputs (BFS reverso) */
  nodes?: AutomationNode[];
  edges?: AutomationEdge[];
  currentNodeId?: string;
}

// Schemas locais apenas para casos sem equivalente na fonte única
// (create_task e log_event são nodes legados não presentes em actionSchemas)
const createTaskSchema = z.object({
  title: z.string().min(1, 'Título é obrigatório'),
  due_date: z.string().optional(),
  assigned_to: z.string().optional(),
  priority: z.enum(['low', 'medium', 'high']).default('medium'),
  task_description: z.string().optional(),
  description: z.string().optional(),
});

const logEventSchema = z.object({
  event_name: z.string().min(1, 'Nome do evento é obrigatório'),
  event_data: z.record(z.string()).optional(),
  description: z.string().optional(),
});

const customActionSchema = z.object({
  code: z.string().min(1, 'Código é obrigatório'),
  description: z.string().optional(),
});

export function ActionConfigForm({ node, onSave, onClose, webhookVariables, nodes, edges, currentNodeId }: ActionConfigFormProps) {
  const [isSaving, setIsSaving] = useState(false);
  // Fase 104-02b: editor de botões do send_message atrás da flag (reusada da Onda 1).
  const interactiveOn = useFeatureFlag('interactive_messages');
  const { customFields, loading: fieldsLoading } = useCustomFields();
  const contactWriteGroups = useMemo(() => buildContactWriteGroups(customFields), [customFields]);
  // Fase 85 Onda 6: dados pros dropdowns (substituem UUID/ID cru).
  const { pipelines } = usePipelines();
  const { stages } = useStages();
  const { members } = useMembers();
  const { campaigns } = useCampaigns();
  const templateCampaigns = useMemo(
    () => (campaigns || []).filter((c: any) => c.is_template),
    [campaigns]
  );
  // Fase 85 Onda 6: campos personalizados do CONTATO listados no create_contact (pedido do dono).
  const contactCustomOptions = useMemo(
    () => buildCustomFieldGroups(customFields, 'contact')[0]?.options ?? [],
    [customFields]
  );

  const getSchema = () => {
    switch (node.node_subtype) {
      case 'send_message':
        return actionSchemas['send_message'];
      case 'send_message_media':
        return actionSchemas['send_message_media'];
      case 'send_template':
        return actionSchemas['send_template'];
      case 'update_field':
        return actionSchemas['update_field'];
      case 'update_custom_field':
        return actionSchemas['update_custom_field'];
      case 'add_tag':
        return actionSchemas['add_tag'];
      case 'remove_tag':
        return actionSchemas['remove_tag'];
      case 'create_deal':
        return actionSchemas['create_deal'];
      case 'create_contact':
        return actionSchemas['create_contact'];
      case 'update_deal':
      case 'move_deal':
        return actionSchemas['move_deal'];
      case 'update_contact':
        return actionSchemas['update_contact'];
      case 'create_task':
        return createTaskSchema;
      case 'create_activity':
        return actionSchemas['create_activity'];
      case 'send_webhook':
      case 'webhook_http':
        return actionSchemas['webhook_http'];
      case 'run_campaign':
      case 'start_campaign':
        return actionSchemas['start_campaign'];
      case 'assign_user':
        return actionSchemas['assign_user'];
      case 'log_event':
        return logEventSchema;
      case 'api_request':
        return actionSchemas['api_request'];
      case 'field_operations':
        return actionSchemas['field_operations'];
      case 'set_deal_outcome':
        return actionSchemas['set_deal_outcome'];
      case 'add_deal_product':
        return actionSchemas['add_deal_product'];
      case 'remove_deal_product':
        return actionSchemas['remove_deal_product'];
      case 'set_deal_adjustments':
        return actionSchemas['set_deal_adjustments'];
      case 'for_each':
        return actionSchemas['for_each'];
      case 'custom_action':
        return customActionSchema;
      // 'javascript' é roteado pra AdvancedConfigForm pelo NodeConfigPanel
      default:
        return z.object({ description: z.string().optional() });
    }
  };

  // Pré-processar config pra forms que usam textarea JSON (api_request)
  const initialDefaults = (() => {
    const cfg = (node.config || {}) as Record<string, any>;
    if (node.node_subtype === 'api_request') {
      return {
        ...cfg,
        headers_text: cfg.headers ? JSON.stringify(cfg.headers, null, 2) : '',
        response_mapping_text: cfg.response_mapping ? JSON.stringify(cfg.response_mapping, null, 2) : '',
      };
    }
    if (node.node_subtype === 'send_message_media') {
      // mapear legado config.template -> message_template (espelha alias do executor 64-01)
      return {
        ...cfg,
        message_template: cfg.message_template ?? cfg.template ?? '',
        media_url: cfg.media_url ?? '',
        media_type: cfg.media_type ?? 'image',
      };
    }
    if (node.node_subtype === 'create_deal') {
      // Fase 85 Onda 2: o node nasce com title_template do catálogo, que o executor priorizava
      // sobre o 'title' digitado. Traz o valor pro campo 'title' e some com title_template no submit,
      // pra que o título editado passe a valer (mesmo padrão do send_message_media acima).
      return {
        ...cfg,
        title: cfg.title ?? cfg.title_template ?? '',
      };
    }
    if (node.node_subtype === 'webhook_http' || node.node_subtype === 'send_webhook') {
      return { ...cfg, headers_text: cfg.headers ? JSON.stringify(cfg.headers, null, 2) : '' };
    }
    return cfg;
  })();

  const form = useForm<Record<string, any>>({
    resolver: zodResolver(getSchema()) as never,
    defaultValues: initialDefaults as never,
  });

  // update_custom_field: grupos de campos personalizados conforme o alvo (contato/deal)
  const customFieldTarget: 'contact' | 'deal' =
    form.watch('target_type') === 'deal' ? 'deal' : 'contact';
  const customFieldGroups = useMemo(
    () => buildCustomFieldGroups(customFields, customFieldTarget),
    [customFields, customFieldTarget]
  );

  // Fase 88 send_template — hooks içados ao topo (Rules of Hooks): sempre executam,
  // só são usados no case 'send_template' do renderFields.
  const { channels } = useChannels();
  // Fase 88 (Gupshup) + Fase 97 (Meta Cloud): o seletor lista os dois providers de
  // canal oficial; o TIPO do canal escolhido decide a UI de template.
  const templateChannels = useMemo(
    () => (channels || []).filter(
      (c) => (c.type === 'whatsapp_gupshup' || c.type === 'whatsapp_cloud') && c.is_active
    ),
    [channels]
  );
  const sendTemplateChannelId = form.watch('channel_id');
  const selectedTemplateChannelType = useMemo(
    () => (channels || []).find((c) => c.id === sendTemplateChannelId)?.type,
    [channels, sendTemplateChannelId]
  );
  const { data: gupshupTemplates } = useGupshupTemplates(
    (sendTemplateChannelId as string) ?? null,
    { onlyApproved: true }
  );
  const sendTemplateTemplateId = form.watch('template_id');
  const selectedGupshupTemplate = useMemo(
    () => (gupshupTemplates || []).find((t) => t.id === sendTemplateTemplateId),
    [gupshupTemplates, sendTemplateTemplateId]
  );
  const sendTemplateParamCount = selectedGupshupTemplate
    ? extractParamCount(selectedGupshupTemplate.components_json)
    : 0;

  // Fase 107-02d: botões QUICK_REPLY do template selecionado (send_template). Cloud deriva
  // do SNAPSHOT em template_config.template.components; Gupshup do components_json fresco
  // (forma legada pode não ter buttons estruturado: degrada com aviso honesto no render).
  const sendTemplateConfigValue = form.watch('template_config') as CampaignTemplateConfig | null | undefined;
  const sendTemplateDerivedButtons = useMemo<Array<{ index: number; text: string }>>(() => {
    if (node.node_subtype !== 'send_template') return [];
    if (selectedTemplateChannelType === 'whatsapp_cloud') {
      const tpl = sendTemplateConfigValue?.template;
      if (!tpl?.components) return [];
      const spec = parseTemplateParams(tpl.category, tpl.components as never);
      return spec.buttons.filter((b) => b.subType === 'quick_reply').map((b) => ({ index: b.index, text: b.label }));
    }
    if (selectedTemplateChannelType === 'whatsapp_gupshup' && selectedGupshupTemplate) {
      return extractQuickReplyButtons(selectedGupshupTemplate.components_json as Record<string, unknown>);
    }
    return [];
  }, [node.node_subtype, selectedTemplateChannelType, sendTemplateConfigValue, selectedGupshupTemplate]);

  // Reconcilia config.buttons com o template atual PRESERVANDO ids (edges sobrevivem):
  // id novo só pra botão novo/alterado (mergeTemplateButtons). Flag OFF: config intocado.
  const sendTemplateButtonsValue = form.watch('buttons') as TemplateButtonConfig[] | undefined;
  useEffect(() => {
    if (node.node_subtype !== 'send_template' || !interactiveOn) return;
    const existing = Array.isArray(sendTemplateButtonsValue) ? sendTemplateButtonsValue : [];
    const merged = mergeTemplateButtons(
      sendTemplateDerivedButtons,
      existing,
      () => `btn_${Math.random().toString(36).slice(2, 10)}`
    );
    const next = merged.length > 0 ? merged : undefined;
    if (JSON.stringify(next ?? null) !== JSON.stringify(existing.length > 0 ? existing : null)) {
      form.setValue('buttons', next, { shouldDirty: true });
    }
  }, [node.node_subtype, interactiveOn, sendTemplateDerivedButtons, sendTemplateButtonsValue, form]);

  // Fase 100-02 (S2): saídas dos nós upstream (BFS reverso sobre edges), alimenta o
  // VariablePicker dos textareas com o nome REAL configurado em cada nó anterior.
  const upstreamVariables = useMemo(
    () => computeUpstreamOutputs(nodes || [], edges || [], currentNodeId ?? node.id),
    [nodes, edges, currentNodeId, node.id]
  );

  const handleSubmit = async (data: any) => {
    setIsSaving(true);
    try {
      // Pós-processar pra forms que usam textarea JSON
      let finalData: any = data;
      if (node.node_subtype === 'webhook_http' || node.node_subtype === 'send_webhook') {
        let headers: Record<string, string> = {};
        try {
          headers = data.headers_text ? JSON.parse(data.headers_text) : {};
        } catch {
          form.setError('headers_text' as any, { message: 'JSON inválido' });
          setIsSaving(false);
          return;
        }
        const { headers_text, ...rest } = data;
        finalData = { ...rest, headers };
      }
      if (node.node_subtype === 'api_request') {
        let headers: Record<string, string> = {};
        let response_mapping: Record<string, string> = {};
        try {
          headers = data.headers_text ? JSON.parse(data.headers_text) : {};
        } catch {
          form.setError('headers_text' as any, { message: 'JSON inválido' });
          setIsSaving(false);
          return;
        }
        try {
          response_mapping = data.response_mapping_text
            ? JSON.parse(data.response_mapping_text)
            : {};
        } catch {
          form.setError('response_mapping_text' as any, { message: 'JSON inválido' });
          setIsSaving(false);
          return;
        }
        const { headers_text, response_mapping_text, ...rest } = data;
        finalData = { ...rest, headers, response_mapping };
      }
      // Fase 85 Onda 2: create_deal — remove title_template legado pra que o 'title' editado
      // seja o título de fato (o executor priorizava title_template quando presente).
      if (node.node_subtype === 'create_deal') {
        const { title_template, ...rest } = finalData;
        finalData = rest;
      }
      await onSave(finalData);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const renderFields = () => {
    switch (node.node_subtype) {
      case 'send_message':
        return (
          <>
            <p className="text-xs text-muted-foreground">
              Envia pelo canal da conversa mais recente do contato (WhatsApp ou Instagram). O canal é resolvido automaticamente.
            </p>
            <FormField
              control={form.control}
              name="contact_ids"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Destinatários</FormLabel>
                  <FormControl>
                    <ContactMultiSelect
                      value={field.value || []}
                      onChange={field.onChange}
                      placeholder="Selecione os contatos que receberão a mensagem"
                    />
                  </FormControl>
                  <FormDescription>
                    Selecione um ou mais contatos. Deixe vazio para usar o contato do contexto (trigger).
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="message_template"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Mensagem *</FormLabel>
                  <FormControl>
                    <TextareaWithVariables
                      placeholder="Olá {{contact.name}}, como posso ajudar?"
                      rows={6}
                      webhookVariables={webhookVariables}
                      upstreamVariables={upstreamVariables}
                      customFields={customFields}
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>
                    Clique em "Inserir Variável" para adicionar campos dinâmicos
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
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
                      Mensagens serão quebradas quando excederem este limite. Prioriza quebras de linha, depois quebra respeitando palavras completas.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
            {interactiveOn && (() => {
              const buttons: Array<{ id: string; text: string }> = form.watch('buttons') || [];
              const setButtons = (next: Array<{ id: string; text: string }>) =>
                form.setValue('buttons', next.length > 0 ? next : undefined, { shouldValidate: true, shouldDirty: true });
              // Convenção de handle da Onda 1 (contrato no header do dynamicHandles.ts): ^btn_[a-z0-9]+$.
              // Id gerado UMA vez no add e NUNCA regenerado (é o source_handle das edges no canvas).
              const newId = () => `btn_${Math.random().toString(36).slice(2, 10)}`;
              const move = (i: number, dir: -1 | 1) => {
                const j = i + dir;
                if (j < 0 || j >= buttons.length) return;
                const next = [...buttons];
                [next[i], next[j]] = [next[j], next[i]];
                setButtons(next);
              };
              const waitForReply = form.watch('wait_for_reply') !== false;
              return (
                <div className="space-y-3 rounded-md border border-border/60 p-3">
                  <div>
                    <p className="text-sm font-medium">Botões de resposta</p>
                    <p className="text-xs text-muted-foreground">
                      Até 3 botões. Cada botão vira uma saída própria no fluxo. Instagram e canais sem suporte
                      recebem os botões como lista numerada (1., 2., 3.) e a resposta é casada por número ou texto.
                    </p>
                  </div>
                  {buttons.map((b, i) => (
                    <div key={b.id} className="flex items-center gap-2">
                      <Input
                        value={b.text}
                        maxLength={20}
                        placeholder={`Botão ${i + 1} (máx 20 caracteres)`}
                        onChange={(e) => setButtons(buttons.map((x, idx) => (idx === i ? { ...x, text: e.target.value } : x)))}
                      />
                      <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Mover para cima">
                        <ChevronUp className="h-4 w-4" />
                      </Button>
                      <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0" disabled={i === buttons.length - 1} onClick={() => move(i, 1)} aria-label="Mover para baixo">
                        <ChevronDown className="h-4 w-4" />
                      </Button>
                      <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={() => setButtons(buttons.filter((_, idx) => idx !== i))} aria-label="Remover botão">
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                  {buttons.length < 3 && (
                    <Button type="button" variant="ghost" size="sm" onClick={() => setButtons([...buttons, { id: newId(), text: '' }])}>
                      <Plus className="h-4 w-4 mr-1" /> Adicionar botão
                    </Button>
                  )}
                  {buttons.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {buttons.filter((b) => b.text.trim()).map((b) => (
                        <Badge key={b.id} variant="secondary">{b.text.trim()}</Badge>
                      ))}
                    </div>
                  )}
                  {buttons.length > 0 && (
                    <>
                      <FormField
                        control={form.control}
                        name="wait_for_reply"
                        render={({ field }) => (
                          <FormItem className="flex items-center justify-between rounded-md border border-border/60 p-2">
                            <div>
                              <FormLabel className="text-sm">Aguardar resposta</FormLabel>
                              <FormDescription className="text-xs">
                                Pausa o fluxo até o contato clicar num botão (ou responder). Desligado: os botões são
                                enviados e o fluxo segue direto pela saída padrão.
                              </FormDescription>
                            </div>
                            <FormControl>
                              <Switch checked={field.value !== false} onCheckedChange={field.onChange} />
                            </FormControl>
                          </FormItem>
                        )}
                      />
                      {waitForReply && (
                        <div className="grid grid-cols-2 gap-2">
                          <FormField
                            control={form.control}
                            name="timeout_value"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Tempo limite</FormLabel>
                                <FormControl>
                                  <Input
                                    type="number"
                                    min={1}
                                    placeholder="24"
                                    value={field.value ?? ''}
                                    onChange={(e) => field.onChange(e.target.value === '' ? undefined : Number(e.target.value))}
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                          <FormField
                            control={form.control}
                            name="timeout_unit"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Unidade</FormLabel>
                                <Select value={field.value || 'hours'} onValueChange={field.onChange}>
                                  <FormControl>
                                    <SelectTrigger>
                                      <SelectValue />
                                    </SelectTrigger>
                                  </FormControl>
                                  <SelectContent>
                                    <SelectItem value="minutes">minutos</SelectItem>
                                    <SelectItem value="hours">horas</SelectItem>
                                  </SelectContent>
                                </Select>
                              </FormItem>
                            )}
                          />
                          <FormDescription className="col-span-2 text-xs">
                            Sem resposta nesse prazo, o fluxo segue pela saída "timeout". Vazio = 24 horas (máx 168h).
                          </FormDescription>
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })()}
          </>
        );

      case 'send_template':
        return (
          <>
            <FormField
              control={form.control}
              name="channel_id"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Canal WhatsApp Oficial *</FormLabel>
                  <Select
                    value={(field.value as string) ?? ''}
                    onValueChange={(v) => {
                      field.onChange(v);
                      form.setValue('template_id', '');
                      form.setValue('variables', {});
                      form.setValue('template_config', undefined); // Fase 97: some com config cloud velha
                      form.setValue('template_name', ''); // some com rótulo velho no canvas
                    }}
                  >
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione um canal oficial" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {templateChannels.map((ch) => {
                        const label =
                          (ch.config_json as any)?.channel_name ||
                          (ch.config_json as any)?.name ||
                          (ch.config_json as any)?.app_name ||
                          ch.id;
                        const tag = ch.type === 'whatsapp_cloud' ? 'Meta Cloud' : 'Gupshup';
                        return (
                          <SelectItem key={ch.id} value={ch.id}>
                            {label} · {tag}
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                  {templateChannels.length === 0 && (
                    <FormDescription>
                      Nenhum canal WhatsApp oficial (Meta Cloud ou Gupshup) ativo. Conecte um em Canais primeiro.
                    </FormDescription>
                  )}
                  <FormMessage />
                </FormItem>
              )}
            />

            {selectedTemplateChannelType === 'whatsapp_cloud' ? (
              /* ===== Fase 97: canal Meta Cloud oficial → picker + mapeamento (reuso Fase 99) ===== */
              <FormItem>
                <FormLabel>Template oficial *</FormLabel>
                <CampaignTemplateConfigurator
                  channelId={(sendTemplateChannelId as string) ?? ''}
                  value={(form.watch('template_config') as CampaignTemplateConfig) ?? null}
                  onChange={(v) => {
                    form.setValue('template_config', v ?? undefined);
                    form.setValue('template_id', v?.template?.id ?? '');
                    form.setValue('template_name', v?.template?.name ?? '');
                  }}
                  allowExpression
                />
                <FormDescription>
                  Cada variável pode ser valor fixo, campo do contato, ou expressão do contexto
                  (ex: {'{{contact.name}}'}, {'{{webhook_payload.nome}}'}).
                </FormDescription>
              </FormItem>
            ) : (
              /* ===== Gupshup (Fase 88): picker de template + variáveis posicionais ===== */
              <>
                <FormField
                  control={form.control}
                  name="template_id"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Template aprovado *</FormLabel>
                      <Select
                        value={(field.value as string) ?? ''}
                        onValueChange={(v) => {
                          field.onChange(v);
                          form.setValue('variables', {});
                          // guarda o nome só p/ rótulo bonito no canvas (passthrough no schema)
                          const t = (gupshupTemplates || []).find((x) => x.id === v);
                          form.setValue('template_name', t?.name ?? '');
                        }}
                        disabled={!sendTemplateChannelId}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Selecione um template" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {(gupshupTemplates || []).map((t) => (
                            <SelectItem key={t.id} value={t.id}>
                              {t.name} ({t.language})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormDescription>
                        {sendTemplateChannelId && (gupshupTemplates || []).length === 0
                          ? 'Nenhum template APPROVED sincronizado neste canal. Sincronize os templates do canal (em Canais) e tente de novo.'
                          : 'Só templates com status APPROVED aparecem aqui.'}
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                {sendTemplateParamCount > 0 && (
                  <div className="space-y-2">
                    <FormLabel>Variáveis do template ({sendTemplateParamCount})</FormLabel>
                    {Array.from({ length: sendTemplateParamCount }).map((_, i) => {
                      const varKey = String(i + 1);
                      return (
                        <FormField
                          key={varKey}
                          control={form.control}
                          name={`variables.${varKey}`}
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel className="text-xs font-mono text-muted-foreground">
                                {`{{${varKey}}}`}
                              </FormLabel>
                              <FormControl>
                                <Input
                                  placeholder="valor fixo ou {{contact.name}}"
                                  {...field}
                                  value={(field.value as string) ?? ''}
                                />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      );
                    })}
                    <FormDescription>
                      Texto fixo ou variáveis do contexto, ex: {'{{contact.name}}'}, {'{{webhook_payload.nome_responsavel}}'}.
                    </FormDescription>
                  </div>
                )}
              </>
            )}

            {/* Destinatários — comum aos dois providers */}
            <FormField
              control={form.control}
              name="contact_ids"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Destinatários</FormLabel>
                  <FormControl>
                    <ContactMultiSelect
                      value={field.value || []}
                      onChange={field.onChange}
                      placeholder="Selecione os contatos que receberão o template"
                    />
                  </FormControl>
                  <FormDescription>
                    Deixe vazio para usar o contato do gatilho (ex: lead do webhook).
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />

            {interactiveOn && (sendTemplateDerivedButtons.length > 0 || (selectedTemplateChannelType === 'whatsapp_gupshup' && !!sendTemplateTemplateId)) && (
              <div className="space-y-3 rounded-md border border-border/60 p-3">
                <div>
                  <p className="text-sm font-medium">Botões do template</p>
                  <p className="text-xs text-muted-foreground">
                    Botões de resposta rápida definidos no próprio template aprovado. Cada botão vira
                    uma saída própria no fluxo; o texto vem do template e não é editável aqui.
                  </p>
                </div>
                {sendTemplateDerivedButtons.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Nenhum botão de resposta rápida detectado neste template. Templates Gupshup
                    sincronizados sem estrutura de botões (forma legada) não suportam roteamento
                    por clique; re-sincronize os templates do canal ou use outro template.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1">
                    {(sendTemplateButtonsValue || []).map((b) => (
                      <Badge key={b.id} variant="secondary">{b.text}</Badge>
                    ))}
                  </div>
                )}
                {sendTemplateDerivedButtons.length > 0 && (
                  <>
                    <FormField
                      control={form.control}
                      name="wait_for_reply"
                      render={({ field }) => (
                        <FormItem className="flex items-center justify-between rounded-md border border-border/60 p-2">
                          <div>
                            <FormLabel className="text-sm">Aguardar resposta</FormLabel>
                            <FormDescription className="text-xs">
                              Pausa o fluxo até o contato clicar num botão (ou responder). Desligado: os botões são
                              enviados e o fluxo segue direto pela saída padrão.
                            </FormDescription>
                          </div>
                          <FormControl>
                            <Switch checked={field.value !== false} onCheckedChange={field.onChange} />
                          </FormControl>
                        </FormItem>
                      )}
                    />
                    {form.watch('wait_for_reply') !== false && (
                      <div className="grid grid-cols-2 gap-2">
                        <FormField
                          control={form.control}
                          name="timeout_value"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Tempo limite</FormLabel>
                              <FormControl>
                                <Input
                                  type="number"
                                  min={1}
                                  placeholder="24"
                                  value={field.value ?? ''}
                                  onChange={(e) => field.onChange(e.target.value === '' ? undefined : Number(e.target.value))}
                                />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={form.control}
                          name="timeout_unit"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Unidade</FormLabel>
                              <Select value={field.value || 'hours'} onValueChange={field.onChange}>
                                <FormControl>
                                  <SelectTrigger>
                                    <SelectValue />
                                  </SelectTrigger>
                                </FormControl>
                                <SelectContent>
                                  <SelectItem value="minutes">minutos</SelectItem>
                                  <SelectItem value="hours">horas</SelectItem>
                                </SelectContent>
                              </Select>
                            </FormItem>
                          )}
                        />
                        <FormDescription className="col-span-2 text-xs">
                          Sem resposta nesse prazo, o fluxo segue pela saída "timeout". Vazio = 24 horas (máx 168h).
                        </FormDescription>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </>
        );

      case 'send_message_media':
        return (
          <>
            <p className="text-xs text-muted-foreground">
              Envia pelo canal da conversa mais recente do contato (WhatsApp ou Instagram). O canal é resolvido automaticamente.
            </p>
            <FormField
              control={form.control}
              name="contact_ids"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Destinatários</FormLabel>
                  <FormControl>
                    <ContactMultiSelect
                      value={field.value || []}
                      onChange={field.onChange}
                      placeholder="Selecione os contatos que receberão a mensagem"
                    />
                  </FormControl>
                  <FormDescription>
                    Selecione um ou mais contatos. Deixe vazio para usar o contato do contexto (trigger).
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="media_url"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>URL da Mídia *</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="https://.../imagem.png ou {{message.media_url}}"
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>
                    Aceita variáveis {'{{'+'...'+'}}'}
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="media_type"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Tipo de Mídia *</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value ?? 'image'}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione o tipo" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="image">Imagem</SelectItem>
                      <SelectItem value="video">Vídeo</SelectItem>
                      <SelectItem value="audio">Áudio</SelectItem>
                      <SelectItem value="document">Documento</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="message_template"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Legenda (opcional)</FormLabel>
                  <FormControl>
                    <TextareaWithVariables
                      placeholder="Olá {{contact.name}}, segue o arquivo solicitado."
                      rows={4}
                      webhookVariables={webhookVariables}
                      upstreamVariables={upstreamVariables}
                      customFields={customFields}
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>
                    Clique em "Inserir Variável" para adicionar campos dinâmicos
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="split_messages"
              render={({ field }) => (
                <FormItem className="flex items-center justify-between rounded-lg border p-3">
                  <div>
                    <FormLabel>Quebrar Legenda Longa</FormLabel>
                    <FormDescription>
                      Dividir legenda longa em múltiplas mensagens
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
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
          </>
        );

      case 'update_custom_field':
        return (
          <>
            <FormField
              control={form.control}
              name="target_type"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Alvo *</FormLabel>
                  <Select
                    onValueChange={(v) => {
                      field.onChange(v);
                      // Trocar o alvo invalida o campo escolhido (chaves diferem entre contato e deal)
                      form.setValue('field_name', '');
                    }}
                    defaultValue={field.value || 'contact'}
                  >
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione o alvo" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="contact">Contato</SelectItem>
                      <SelectItem value="deal">Deal</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormDescription>
                    O campo será atualizado em attributes_json do contato ou deal
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="field_name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nome do Campo *</FormLabel>
                  <FormControl>
                    <FieldPathPicker
                      value={field.value || ''}
                      onChange={field.onChange}
                      groups={customFieldGroups}
                      loading={fieldsLoading}
                      placeholder="Selecione o campo personalizado"
                      data-testid="update-custom-field-name-picker"
                    />
                  </FormControl>
                  <FormDescription>
                    Chave dentro de attributes_json. Escolha um campo personalizado ou digite uma chave nova.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="value"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Valor *</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="ex: qualificado ou {{contact.name}}"
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>
                    Aceita templates ({'{{'}variavel{'}}'})
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );

      case 'set_deal_outcome':
        return (
          <>
            <FormField
              control={form.control}
              name="outcome"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Desfecho *</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value || 'won'}>
                    <FormControl>
                      <SelectTrigger><SelectValue placeholder="Selecione o desfecho" /></SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="won">Ganho</SelectItem>
                      <SelectItem value="lost">Perdido</SelectItem>
                      <SelectItem value="open">Reaberto</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            {form.watch('outcome') === 'lost' && (
              <FormField
                control={form.control}
                name="loss_reason"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Motivo de perda</FormLabel>
                    <FormControl>
                      <Input placeholder="nome exato do motivo cadastrado" {...field} />
                    </FormControl>
                    <FormDescription>
                      Busca por nome em Configurações {'>'} Motivos de perda. A ação NÃO cria motivos: se a
                      organização exige motivo e nenhum for encontrado, a execução falha.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
            <FormField
              control={form.control}
              name="deal_id_field"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Campo com ID do Negócio (Opcional)</FormLabel>
                  <FormControl>
                    <Input placeholder="ex: deal.id ou variables.last_deal_id" {...field} />
                  </FormControl>
                  <FormDescription>
                    Caminho do contexto que resolve o deal. Se vazio, usa o deal do contexto ou o último criado (create_deal anterior).
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );

      case 'add_deal_product':
        return (
          <>
            <p className="text-xs text-muted-foreground">
              Recalcula o valor do negócio: subtotal dos produtos - desconto + acréscimo + frete.
            </p>
            <FormField
              control={form.control}
              name="product_name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nome do Produto</FormLabel>
                  <FormControl>
                    <Input placeholder="ex: Plano Anual" {...field} />
                  </FormControl>
                  <FormDescription>Informe nome OU SKU; SKU tem prioridade.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="product_sku"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>SKU do Produto</FormLabel>
                  <FormControl>
                    <Input placeholder="ex: PLN-ANUAL" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="quantity"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Quantidade</FormLabel>
                  <FormControl>
                    <Input placeholder="1 ou {{variables.qtd}}" {...field} value={field.value ?? '1'} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="unit_price"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Preço Unitário (Opcional)</FormLabel>
                  <FormControl>
                    <Input placeholder="vazio usa o preço do catálogo" {...field} />
                  </FormControl>
                  <FormDescription>Vazio usa o preço do catálogo.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="create_if_missing"
              render={({ field }) => (
                <FormItem className="flex items-center justify-between rounded-lg border p-3">
                  <div>
                    <FormLabel>Criar produto no catálogo se não existir</FormLabel>
                  </div>
                  <FormControl>
                    <Switch checked={field.value ?? false} onCheckedChange={field.onChange} />
                  </FormControl>
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="deal_id_field"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Campo com ID do Negócio (Opcional)</FormLabel>
                  <FormControl>
                    <Input placeholder="ex: deal.id ou variables.last_deal_id" {...field} />
                  </FormControl>
                  <FormDescription>
                    Caminho do contexto que resolve o deal. Se vazio, usa o deal do contexto ou o último criado (create_deal anterior).
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );

      case 'remove_deal_product':
        return (
          <>
            <p className="text-xs text-muted-foreground">
              Remove itens do negócio que casem com o produto e recalcula o valor.
            </p>
            <FormField
              control={form.control}
              name="product_name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nome do Produto</FormLabel>
                  <FormControl>
                    <Input placeholder="ex: Plano Anual" {...field} />
                  </FormControl>
                  <FormDescription>Informe nome OU SKU; SKU tem prioridade.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="product_sku"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>SKU do Produto</FormLabel>
                  <FormControl>
                    <Input placeholder="ex: PLN-ANUAL" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="deal_id_field"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Campo com ID do Negócio (Opcional)</FormLabel>
                  <FormControl>
                    <Input placeholder="ex: deal.id ou variables.last_deal_id" {...field} />
                  </FormControl>
                  <FormDescription>
                    Caminho do contexto que resolve o deal. Se vazio, usa o deal do contexto ou o último criado (create_deal anterior).
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );

      case 'set_deal_adjustments':
        return (
          <>
            <p className="text-xs text-muted-foreground">
              Só os campos preenchidos são alterados. O valor do negócio é recalculado a partir dos produtos + ajustes (sobrescreve valor manual).
            </p>
            <FormField
              control={form.control}
              name="discount"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Desconto</FormLabel>
                  <FormControl>
                    <Input placeholder="ex: 10 ou {{variables.desconto}}" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="addition"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Acréscimo</FormLabel>
                  <FormControl>
                    <Input placeholder="ex: 20" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="freight"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Frete</FormLabel>
                  <FormControl>
                    <Input placeholder="ex: 25" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="deal_id_field"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Campo com ID do Negócio (Opcional)</FormLabel>
                  <FormControl>
                    <Input placeholder="ex: deal.id ou variables.last_deal_id" {...field} />
                  </FormControl>
                  <FormDescription>
                    Caminho do contexto que resolve o deal. Se vazio, usa o deal do contexto ou o último criado (create_deal anterior).
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );

      case 'for_each':
        return (
          <>
            <FormField
              control={form.control}
              name="source"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Fonte (array) *</FormLabel>
                  <FormControl>
                    <Input placeholder="{{variables.api_result}}" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="item_variable"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Variável do item</FormLabel>
                  <FormControl>
                    <Input placeholder="item" {...field} value={field.value ?? 'item'} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="index_variable"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Variável do índice</FormLabel>
                  <FormControl>
                    <Input placeholder="index" {...field} value={field.value ?? 'index'} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="max_iterations"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Máximo de iterações</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      min={1}
                      max={100}
                      {...field}
                      value={field.value ?? 100}
                      onChange={(e) => field.onChange(parseInt(e.target.value) || 100)}
                    />
                  </FormControl>
                  <FormDescription>Teto duro de 100 iterações.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <p className="text-xs text-muted-foreground">
              O ramo "Para cada item" executa uma vez por item do array; ao final segue o ramo "Concluído". Nós de
              espera, pergunta IA, conversa, mensagem com botões aguardando resposta e outro loop NÃO são permitidos
              dentro do corpo.
            </p>
          </>
        );

      case 'update_field':
        return (
          <>
            <FormField
              control={form.control}
              name="field_path"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Campo *</FormLabel>
                  <FormControl>
                    <Input placeholder="ex: contact.status, deal.value" {...field} />
                  </FormControl>
                  <FormDescription>
                    Use notação de ponto para campos aninhados
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="value_type"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Tipo de Valor</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione o tipo" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="static">Valor Fixo</SelectItem>
                      <SelectItem value="dynamic">Valor Dinâmico (variável)</SelectItem>
                      <SelectItem value="expression">Expressão JavaScript</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="value"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Valor *</FormLabel>
                  <FormControl>
                    {form.watch('value_type') === 'expression' ? (
                      <Textarea
                        placeholder="context.deal.value * 1.1"
                        className="font-mono text-sm"
                        {...field}
                      />
                    ) : (
                      <Input
                        placeholder={
                          form.watch('value_type') === 'dynamic'
                            ? '{contact.email}'
                            : 'Valor fixo'
                        }
                        {...field}
                      />
                    )}
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );

      case 'add_tag':
      case 'remove_tag':
        // Fase 85 Onda 6: o executor já suporta target contato/deal (e cor no add_tag); o form
        // agora expõe isso em vez de congelar em 'contact'.
        return (
          <>
            <FormField
              control={form.control}
              name="tag_name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nome da Tag *</FormLabel>
                  <FormControl>
                    <TagNameSelect
                      placeholder="ex: interessado, qualificado"
                      allowVariables
                      webhookVariables={webhookVariables}
                      upstreamVariables={upstreamVariables}
                      customFields={customFields}
                      value={field.value || ''}
                      onChange={field.onChange}
                      name={field.name}
                    />
                  </FormControl>
                  <FormDescription>
                    Selecione uma tag existente (evita duplicata por diferença de maiúsculas) ou digite um nome livre. Aceita variáveis {'{{...}}'}.
                    {node.node_subtype === 'add_tag' ? ' Nome que não existir cria a tag na execução.' : ''}
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="target_type"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Aplicar em</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value || 'contact'}>
                    <FormControl>
                      <SelectTrigger><SelectValue placeholder="Contato" /></SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="contact">Contato</SelectItem>
                      <SelectItem value="deal">Deal</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            {node.node_subtype === 'add_tag' && (
              <FormField
                control={form.control}
                name="color"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Cor (opcional)</FormLabel>
                    <FormControl>
                      <Input type="color" className="h-9 w-16 p-1" {...field} value={field.value || '#3b82f6'} />
                    </FormControl>
                    <FormDescription>Cor da tag, caso ela seja criada agora.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
          </>
        );

      case 'create_deal': {
        // Fase 85 Onda 6: dropdowns de pipeline/estágio (org-scoped), estágio filtrado pelo pipeline.
        const cdPipelineId = form.watch('pipeline_id');
        const cdStages = (stages || []).filter((s: any) => !cdPipelineId || s.pipeline_id === cdPipelineId);
        return (
          <>
            <p className="text-xs text-muted-foreground rounded-md border border-border/60 bg-muted/40 p-2">
              Requer um contato no contexto: use um gatilho que forneça contato (ex: nova mensagem) ou um nó "Criar Contato" antes deste. Sem contato, a criação falha.
            </p>
            <FormField
              control={form.control}
              name="title"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Título *</FormLabel>
                  <FormControl>
                    <Input placeholder="Novo negócio - {{contact.name}}" {...field} />
                  </FormControl>
                  <FormDescription>
                    Pode usar variáveis como {'{{'}contact.name{'}}'}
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
                  <FormLabel>Pipeline *</FormLabel>
                  <Select
                    onValueChange={(v) => { field.onChange(v); form.setValue('stage_id', ''); }}
                    value={field.value || ''}
                  >
                    <FormControl>
                      <SelectTrigger><SelectValue placeholder="Selecione o pipeline" /></SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {(pipelines || []).map((p: any) => (
                        <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="stage_id"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Estágio *</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value || ''} disabled={!cdPipelineId}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder={cdPipelineId ? 'Selecione o estágio' : 'Escolha o pipeline primeiro'} />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {cdStages.map((s: any) => (
                        <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="value"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Valor (Opcional)</FormLabel>
                  <FormControl>
                    <Input placeholder="1000.00 ou {{webhook_payload.valor}}" {...field} />
                  </FormControl>
                  <FormDescription>
                    Número ou variável. Precisa resultar num número válido.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );
      }

      case 'update_deal':
      case 'move_deal':
        return (
          <>
            <FormField
              control={form.control}
              name="deal_id_field"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Campo com ID do Negócio (Opcional)</FormLabel>
                  <FormControl>
                    <Input placeholder="ex: deal.id ou variables.last_deal_id" {...field} />
                  </FormControl>
                  <FormDescription>
                    Caminho do contexto que resolve o deal. Se vazio, usa o deal do contexto ou o último criado (create_deal anterior).
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="target_stage_id"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Novo Estágio *</FormLabel>
                  {/* Fase 85 Onda 6: dropdown de estágios (org), com o pipeline como prefixo. */}
                  <Select onValueChange={field.onChange} value={field.value || ''}>
                    <FormControl>
                      <SelectTrigger><SelectValue placeholder="Selecione o estágio de destino" /></SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {(stages || []).map((s: any) => {
                        const pipe = (pipelines || []).find((p: any) => p.id === s.pipeline_id);
                        return (
                          <SelectItem key={s.id} value={s.id}>
                            {pipe ? `${pipe.name} · ${s.name}` : s.name}
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                  <FormDescription>Estágio de destino do deal.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="value"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Novo Valor (Opcional)</FormLabel>
                  <FormControl>
                    <Input placeholder="1500.00" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );

      case 'create_contact': {
        // Fase 84-03: upsert de contato (webhook → contato). Atributos custom viram attributes_json.
        const attrs: Record<string, string> = form.watch('attributes') || {};
        const attrEntries = Object.entries(attrs);
        const setAttr = (key: string, value: string) => {
          form.setValue('attributes', { ...attrs, [key]: value }, { shouldDirty: true });
        };
        const renameAttr = (oldKey: string, newKey: string) => {
          const next: Record<string, string> = {};
          for (const [k, v] of Object.entries(attrs)) {
            next[k === oldKey ? newKey : k] = v;
          }
          form.setValue('attributes', next, { shouldDirty: true });
        };
        const removeAttr = (key: string) => {
          const next = { ...attrs };
          delete next[key];
          form.setValue('attributes', next, { shouldDirty: true });
        };
        const addAttr = () => {
          let i = 1;
          while (attrs[`campo_${i}`] !== undefined) i++;
          setAttr(`campo_${i}`, '');
        };

        return (
          <>
            <FormField
              control={form.control}
              name="match_by"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Buscar contato existente por *</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value || 'phone'}>
                    <FormControl>
                      <SelectTrigger data-testid="create-contact-match-by">
                        <SelectValue placeholder="Selecione a chave" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="phone">Telefone</SelectItem>
                      <SelectItem value="email">Email</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormDescription>
                    Se já existir contato com este telefone/email na organização, ele é
                    atualizado em vez de duplicado.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="name_template"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nome</FormLabel>
                  <FormControl>
                    <TextareaWithVariables
                      placeholder="{{webhook_payload.nome}}"
                      rows={2}
                      webhookVariables={webhookVariables}
                      upstreamVariables={upstreamVariables}
                      customFields={customFields}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="phone_template"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Telefone {form.watch('match_by') !== 'email' ? '*' : ''}</FormLabel>
                  <FormControl>
                    <TextareaWithVariables
                      placeholder="{{webhook_payload.telefone}}"
                      rows={2}
                      webhookVariables={webhookVariables}
                      upstreamVariables={upstreamVariables}
                      customFields={customFields}
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>
                    Normalizado para o padrão BR (55 + DDD + número) antes de buscar/gravar.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="email_template"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Email {form.watch('match_by') === 'email' ? '*' : ''}</FormLabel>
                  <FormControl>
                    <TextareaWithVariables
                      placeholder="{{webhook_payload.email}}"
                      rows={2}
                      webhookVariables={webhookVariables}
                      upstreamVariables={upstreamVariables}
                      customFields={customFields}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="attributes"
              render={() => {
                // Fase 85 Onda 6: campos personalizados da org listados diretamente; o que
                // sobrar (chaves fora do catálogo) fica na seção "campos livres" abaixo.
                const catalogKeys = new Set(contactCustomOptions.map((o) => o.value));
                const adhocEntries = attrEntries.filter(([k]) => !catalogKeys.has(k));
                return (
                <FormItem>
                  <FormLabel>Campos personalizados (opcional)</FormLabel>
                  <div className="space-y-2">
                    {contactCustomOptions.map((opt) => (
                      <div key={opt.value} className="flex gap-2 items-center">
                        <span className="w-40 text-xs truncate" title={opt.value}>{opt.label}</span>
                        <Input
                          value={attrs[opt.value] ?? ''}
                          onChange={(e) => setAttr(opt.value, e.target.value)}
                          placeholder="valor (aceita {{variáveis}})"
                          className="flex-1 font-mono text-xs"
                        />
                      </div>
                    ))}
                    {adhocEntries.length > 0 && (
                      <p className="text-[10px] uppercase tracking-wide text-muted-foreground pt-1">campos livres</p>
                    )}
                    {adhocEntries.map(([key, value]) => (
                      <div key={key} className="flex gap-2 items-start">
                        <Input
                          value={key}
                          onChange={(e) => renameAttr(key, e.target.value)}
                          placeholder="chave (ex: origem)"
                          className="w-40 font-mono text-xs"
                        />
                        <Input
                          value={value}
                          onChange={(e) => setAttr(key, e.target.value)}
                          placeholder="valor (ex: {{webhook_payload.fonte}})"
                          className="flex-1 font-mono text-xs"
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="text-destructive"
                          onClick={() => removeAttr(key)}
                        >
                          remover
                        </Button>
                      </div>
                    ))}
                    <Button type="button" variant="outline" size="sm" onClick={addAttr}>
                      + adicionar campo livre
                    </Button>
                  </div>
                  <FormDescription>
                    Os campos personalizados da organização aparecem acima. Gravados em
                    attributes_json do contato. Valores aceitam variáveis; vazios são ignorados.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
                );
              }}
            />
          </>
        );
      }

      case 'update_contact':
        return (
          <>
            <FormField
              control={form.control}
              name="field_path"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Campo do Contato *</FormLabel>
                  <FormControl>
                    <FieldPathPicker
                      value={field.value || ''}
                      onChange={field.onChange}
                      groups={contactWriteGroups}
                      loading={fieldsLoading}
                      placeholder="Selecione o campo do contato"
                      data-testid="update-contact-field-picker"
                    />
                  </FormControl>
                  <FormDescription>
                    Campos personalizados são gravados em attributes_json. Use o caminho manual só se souber a chave exata.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="value"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Novo Valor *</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="Valor fixo ou variável, ex: {{contact.name}}"
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>
                    Aceita texto fixo ou variáveis {'{{...}}'} — sempre interpolado.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );

      case 'create_task':
        return (
          <>
            <FormField
              control={form.control}
              name="title"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Título *</FormLabel>
                  <FormControl>
                    <Input placeholder="Ligar para {contact.name}" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="task_description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Descrição da Tarefa (Opcional)</FormLabel>
                  <FormControl>
                    <Textarea placeholder="Detalhes da tarefa..." {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="due_date"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Data de Vencimento (Opcional)</FormLabel>
                  <FormControl>
                    <Input type="date" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="priority"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Prioridade</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione a prioridade" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="low">Baixa</SelectItem>
                      <SelectItem value="medium">Média</SelectItem>
                      <SelectItem value="high">Alta</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );

      case 'send_webhook':
      case 'webhook_http':
        return (
          <>
            <FormField
              control={form.control}
              name="url"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>URL *</FormLabel>
                  <FormControl>
                    <Input placeholder="https://api.example.com/webhook" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="method"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Método HTTP</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione o método" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="GET">GET</SelectItem>
                      <SelectItem value="POST">POST</SelectItem>
                      <SelectItem value="PUT">PUT</SelectItem>
                      <SelectItem value="PATCH">PATCH</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="headers_text"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Headers (JSON)</FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder='{"Authorization": "Bearer xyz", "Content-Type": "application/json"}'
                      className="font-mono text-sm"
                      rows={4}
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>
                    Headers em JSON. Valores aceitam {'{{...}}'} (ex: Authorization: Bearer {'{{variables.token}}'}).
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="body"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Body (JSON) (Opcional)</FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder='{"contact_id": "{{contact.id}}", "event": "automation"}'
                      className="font-mono text-sm"
                      rows={6}
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>
                    Pode usar variáveis entre chaves
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );

      case 'run_campaign':
      case 'start_campaign':
        return (
          <FormField
            control={form.control}
            name="campaign_id"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Campanha (modelo) *</FormLabel>
                {/* Fase 85 Onda 6: dropdown de campanhas modelo (is_template) da org + descrição real. */}
                <Select onValueChange={field.onChange} value={field.value || ''}>
                  <FormControl>
                    <SelectTrigger><SelectValue placeholder="Selecione a campanha modelo" /></SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {templateCampaigns.map((c: any) => (
                      <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormDescription>
                  Clona esta campanha modelo (com os filtros dela) e dispara o processamento.
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        );

      case 'assign_user':
        return (
          <>
            <FormField
              control={form.control}
              name="target_type"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Alvo *</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value || 'deal'}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione o alvo" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="deal">Deal</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormDescription>
                    Atribui o usuário como responsável (assignee_id) do NEGÓCIO. Atribuir a contato ainda não é suportado (fast-follow).
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="user_id"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Usuário</FormLabel>
                  {/* Fase 85 Onda 6: dropdown de membros da org (antes UUID cru). */}
                  <Select onValueChange={field.onChange} value={field.value || ''}>
                    <FormControl>
                      <SelectTrigger><SelectValue placeholder="Selecione o usuário" /></SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {(members || []).map((m: any) => (
                        <SelectItem key={m.user_id} value={m.user_id}>
                          {m.nome || m.email || m.user_id}{m.email ? ` (${m.email})` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormDescription>
                    Membro da organização. Use este OU o caminho dinâmico abaixo.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="user_id_field"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Caminho no Contexto (Opcional)</FormLabel>
                  <FormControl>
                    <Input placeholder="ex: variables.assignee_uuid" {...field} />
                  </FormControl>
                  <FormDescription>
                    Caminho dinâmico no contexto que resolve o user_id (alternativa ao UUID fixo)
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );

      case 'log_event':
        return (
          <FormField
            control={form.control}
            name="event_name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Nome do Evento *</FormLabel>
                <FormControl>
                  <Input placeholder="ex: lead_qualificado, proposta_enviada" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        );

      case 'create_activity':
        return (
          <>
            <FormField
              control={form.control}
              name="activity_type"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Tipo *</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value || 'task'}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione o tipo" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="call">Ligação</SelectItem>
                      <SelectItem value="meeting">Reunião</SelectItem>
                      <SelectItem value="note">Nota</SelectItem>
                      <SelectItem value="task">Tarefa</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="title"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Título *</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="ex: Ligar para {{contact.name}}"
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>
                    Aceita templates ({'{{'}variavel{'}}'})
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Descrição (Opcional)</FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder="Detalhes da atividade..."
                      rows={3}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="due_at_template"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Vencimento (Template ISO)</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="ex: 2026-04-30T15:00:00Z ou {{variables.followup_date}}"
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>
                    {/* Fase 85 Onda 6: além de ISO, aceita delta relativo e HH:MM (fuso da org). */}
                    ISO 8601 (2026-04-30T15:00:00Z), delta relativo (+2 hours, +1 day) ou HH:MM.
                    Aceita variáveis. Vazio = sem vencimento.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="assignee_id"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Responsável (Opcional)</FormLabel>
                  {/* Fase 85 Onda 6: dropdown de membros (antes UUID cru sem validação). */}
                  <Select onValueChange={field.onChange} value={field.value || ''}>
                    <FormControl>
                      <SelectTrigger><SelectValue placeholder="Selecione o responsável" /></SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {(members || []).map((m: any) => (
                        <SelectItem key={m.user_id} value={m.user_id}>
                          {m.nome || m.email || m.user_id}{m.email ? ` (${m.email})` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormDescription>
                    Se vazio, usa o responsável do deal do contexto.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );

      case 'api_request':
        return (
          <>
            <FormField
              control={form.control}
              name="url"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>URL *</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="https://api.example.com/users/{{contact.id}}"
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>Aceita templates</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="method"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Método HTTP</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value || 'POST'}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="GET">GET</SelectItem>
                      <SelectItem value="POST">POST</SelectItem>
                      <SelectItem value="PUT">PUT</SelectItem>
                      <SelectItem value="PATCH">PATCH</SelectItem>
                      <SelectItem value="DELETE">DELETE</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="headers_text"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Headers (JSON)</FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder='{"Authorization": "Bearer xyz", "Content-Type": "application/json"}'
                      className="font-mono text-sm"
                      rows={4}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="body"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Body (Template)</FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder='{"name": "{{contact.name}}", "phone": "{{contact.phone}}"}'
                      className="font-mono text-sm"
                      rows={5}
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>Aceita templates. Ignorado em GET.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="response_mapping_text"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Mapeamento de Resposta (JSON)</FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder='{"user_id": "$.data.id", "score": "$.score"}'
                      className="font-mono text-sm"
                      rows={4}
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>
                    Mapeia caminhos JSONPath simples ($.user.id, $.items[0].name) para variáveis de contexto
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="grid grid-cols-2 gap-3">
              <FormField
                control={form.control}
                name="retry_count"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Retries</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min={0}
                        max={5}
                        {...field}
                        onChange={(e) => field.onChange(parseInt(e.target.value) || 0)}
                      />
                    </FormControl>
                    <FormDescription>Backoff exponencial</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="timeout_ms"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Timeout (ms)</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min={1000}
                        max={60000}
                        step={500}
                        {...field}
                        onChange={(e) => field.onChange(parseInt(e.target.value) || 10000)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
          </>
        );

      case 'field_operations': {
        const operations: Array<{ type: string; target: string; value: string; format?: string; timezone?: string }> =
          form.watch('operations') || [];
        const updateOp = (idx: number, key: 'type' | 'target' | 'value' | 'format' | 'timezone', val: string) => {
          const next = operations.map((o, i) => (i === idx ? { ...o, [key]: val } : o));
          form.setValue('operations', next, { shouldValidate: true });
        };
        const addOp = () => {
          form.setValue(
            'operations',
            [...operations, { type: 'set', target: '', value: '' }],
            { shouldValidate: true }
          );
        };
        const removeOp = (idx: number) => {
          form.setValue(
            'operations',
            operations.filter((_, i) => i !== idx),
            { shouldValidate: true }
          );
        };
        return (
          <FormField
            control={form.control}
            name="operations"
            render={() => (
              <FormItem>
                <FormLabel>Operações *</FormLabel>
                <div className="space-y-3">
                  {operations.map((op, idx) => (
                    <div key={idx} className="rounded-lg border p-3 space-y-2 bg-muted/30">
                      <div className="flex items-start justify-between">
                        <span className="text-xs font-mono text-muted-foreground">op #{idx + 1}</span>
                        <button
                          type="button"
                          onClick={() => removeOp(idx)}
                          className="px-2 py-0.5 text-xs border rounded text-destructive hover:bg-destructive/10"
                        >
                          remover
                        </button>
                      </div>
                      <Select value={op.type} onValueChange={(v) => updateOp(idx, 'type', v)}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="set">set (atribui)</SelectItem>
                          <SelectItem value="increment">increment (numérico)</SelectItem>
                          <SelectItem value="append">append (array)</SelectItem>
                          <SelectItem value="concat">concat (string)</SelectItem>
                          <SelectItem value="delete">delete</SelectItem>
                          <SelectItem value="phone_parse">phone_parse (análise de telefone)</SelectItem>
                          <SelectItem value="date_format">date_format (formatação de data)</SelectItem>
                        </SelectContent>
                      </Select>
                      <Input
                        placeholder="target (ex: variables.score, contact.attributes.tier)"
                        value={op.target}
                        onChange={(e) => updateOp(idx, 'target', e.target.value)}
                      />
                      {op.type !== 'delete' && (
                        <Input
                          placeholder={
                            op.type === 'phone_parse'
                              ? '{{contact.phone}}'
                              : op.type === 'date_format'
                                ? '{{deal.created_at}}'
                                : 'value (aceita templates)'
                          }
                          value={op.value}
                          onChange={(e) => updateOp(idx, 'value', e.target.value)}
                        />
                      )}
                      {op.type === 'phone_parse' && (
                        <p className="text-[11px] text-muted-foreground">
                          Salva objeto {'{e164, is_br, ddd, local, has_ninth_digit, variations}'} no target.
                        </p>
                      )}
                      {op.type === 'date_format' && (
                        <>
                          <Input
                            placeholder="DD/MM/YYYY HH:mm"
                            value={op.format || ''}
                            onChange={(e) => updateOp(idx, 'format', e.target.value)}
                          />
                          <p className="text-[11px] text-muted-foreground">tokens: YYYY YY MM DD HH mm ss</p>
                          <Input
                            placeholder="America/Sao_Paulo (vazio = timezone da org)"
                            value={op.timezone || ''}
                            onChange={(e) => updateOp(idx, 'timezone', e.target.value)}
                          />
                        </>
                      )}
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={addOp}
                    className="text-xs px-2 py-1 border rounded hover:bg-muted"
                  >
                    + adicionar operação
                  </button>
                </div>
                <FormDescription>
                  {/* Fase 85 Onda 7: deixa claro que só mexe em memória do fluxo, não grava no banco. */}
                  Manipula variáveis do fluxo (em memória). Mudanças em contact/deal aqui NÃO
                  persistem no banco: para gravar, use "Atualizar Contato" ou "Atualizar Campo
                  Personalizado".
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        );
      }

      case 'custom_action':
        return (
          <FormField
            control={form.control}
            name="code"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Código JavaScript *</FormLabel>
                <FormControl>
                  <Textarea
                    placeholder="// Use context.* para acessar dados&#10;// Exemplo:&#10;context.contact.custom_field = 'valor';&#10;return { success: true };"
                    className="font-mono text-sm"
                    rows={10}
                    {...field}
                  />
                </FormControl>
                <FormDescription>
                  Código customizado com acesso ao contexto da automação
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        );

      default:
        return (
          <div className="text-center text-muted-foreground py-8">
            Tipo de ação não reconhecido: {node.node_subtype}
          </div>
        );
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
                  placeholder="Descreva o que esta ação faz..."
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

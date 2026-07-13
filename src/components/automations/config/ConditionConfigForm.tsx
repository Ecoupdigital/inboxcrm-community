/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { conditionSchemas } from '@/lib/automation/schemas';
import { useCustomFields } from '@/hooks/useCustomFields';
import { usePipelines } from '@/hooks/usePipelines';
import { useStages } from '@/hooks/useStages';
import { buildConditionFieldGroups } from '@/lib/automation/fieldCatalog';
import { computeUpstreamOutputs } from '@/lib/automation/nodeOutputs';
import { FieldPathPicker } from './FieldPathPicker';
import { TagNameSelect, TagNameMultiSelect } from './TagNameSelect';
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
import { Checkbox } from '@/components/ui/checkbox';
import type { AutomationNode, AutomationEdge } from '@/types/automation';

interface ConditionConfigFormProps {
  node: AutomationNode;
  onSave: (config: any) => Promise<void>;
  onClose: () => void;
  /** Subtypes dos gatilhos da automação — filtra os campos do picker ao contexto real */
  triggerSubtypes?: string[];
  /** Fase 100-02 (S2/COND-05): canvas completo — alimenta computeUpstreamOutputs (BFS reverso) */
  nodes?: AutomationNode[];
  edges?: AutomationEdge[];
  currentNodeId?: string;
}

export function ConditionConfigForm({ node, onSave, onClose, triggerSubtypes, nodes, edges, currentNodeId }: ConditionConfigFormProps) {
  const [isSaving, setIsSaving] = useState(false);
  const { customFields, loading: fieldsLoading } = useCustomFields();
  // COND-05 (100-02): saídas dos nós upstream (BFS reverso) viram opções reais no FieldPathPicker.
  const upstreamOutputs = useMemo(
    () => computeUpstreamOutputs(nodes || [], edges || [], currentNodeId ?? node.id),
    [nodes, edges, currentNodeId, node.id]
  );
  const fieldGroups = useMemo(
    () => buildConditionFieldGroups(customFields, triggerSubtypes, upstreamOutputs),
    [customFields, triggerSubtypes, upstreamOutputs]
  );

  // COND-06 (Fase 100-03): tag/custom/webhook_condition REMOVIDOS — não existiam no executor
  // (default sempre-true) e não estão no palette. Nós legados renderizam como if_else;
  // migração/aviso é fast-follow.
  const getSchema = () => {
    switch (node.node_subtype) {
      case 'if_else':
      case 'field_condition':
        return conditionSchemas['if_else'];
      case 'text_contains':
        return conditionSchemas['text_contains'];
      case 'business_hours':
      case 'time_condition':
        return conditionSchemas['business_hours'];
      case 'channel_type':
        return conditionSchemas['channel_type'];
      case 'switch':
        return conditionSchemas['switch'];
      case 'randomizer':
        return conditionSchemas['randomizer'];
      case 'has_tag':
        return conditionSchemas['has_tag'];
      case 'has_open_deal':
        return conditionSchemas['has_open_deal'];
      case 'is_customer':
        return conditionSchemas['is_customer'];
      case 'contact_age':
        return conditionSchemas['contact_age'];
      case 'message_matches_regex':
        return conditionSchemas['message_matches_regex'];
      case 'deal_in_stage': return conditionSchemas['deal_in_stage'];
      case 'deal_value_threshold': return conditionSchemas['deal_value_threshold'];
      case 'days_in_stage': return conditionSchemas['days_in_stage'];
      case 'days_since_last_deal': return conditionSchemas['days_since_last_deal'];
      case 'tag_added_recently': return conditionSchemas['tag_added_recently'];
      case 'tag_count': return conditionSchemas['tag_count'];
      case 'sla_waiting': return conditionSchemas['sla_waiting'];
      case 'conversation_idle': return conditionSchemas['conversation_idle'];
      case 'unread_aging': return conditionSchemas['unread_aging'];
      case 'is_returning_contact': return conditionSchemas['is_returning_contact'];
      case 'has_open_task': return conditionSchemas['has_open_task'];
      case 'message_count': return conditionSchemas['message_count'];
      case 'unanswered_streak': return conditionSchemas['unanswered_streak'];
      case 'delivery_failing': return conditionSchemas['delivery_failing'];
      case 'replied_to_template': return conditionSchemas['replied_to_template'];
      case 'frequency_cap': return conditionSchemas['frequency_cap'];
      case 'in_active_campaign': return conditionSchemas['in_active_campaign'];
      case 'date_blocklist': return conditionSchemas['date_blocklist'];
      case 'date_field_proximity': return conditionSchemas['date_field_proximity'];
      case 'assignee_role': return conditionSchemas['assignee_role'];
      case 'assignee_load': return conditionSchemas['assignee_load'];
      default:
        return conditionSchemas['if_else'];
    }
  };

  const form = useForm<Record<string, any>>({
    resolver: zodResolver(getSchema()) as never,
    defaultValues: (node.config || {}) as never,
  });

  // deal_in_stage (101-02b): pipeline + etapas do pipeline selecionado no form.
  const { pipelines } = usePipelines();
  const watchedPipeline = form.watch('pipeline_id');
  const { stages } = useStages(watchedPipeline || undefined);

  const handleSubmit = async (data: any) => {
    setIsSaving(true);
    try {
      await onSave(data);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const renderFields = () => {
    switch (node.node_subtype) {
      case 'if_else':
      case 'field_condition':
        return (
          <>
            <FormField
              control={form.control}
              name="field_path"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Campo *</FormLabel>
                  <FormControl>
                    <FieldPathPicker
                      value={field.value || ''}
                      onChange={field.onChange}
                      groups={fieldGroups}
                      loading={fieldsLoading}
                      placeholder="Selecione o campo do CRM"
                      data-testid="if-else-field-picker"
                    />
                  </FormControl>
                  <FormDescription>
                    A lista mostra os campos disponíveis para o gatilho desta automação. Para campos
                    de nós anteriores ou aninhados, digite o caminho manual (notação de ponto).
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="operator"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Operador</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione o operador" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="equals">Igual a</SelectItem>
                      <SelectItem value="not_equals">Diferente de</SelectItem>
                      <SelectItem value="contains">Contém</SelectItem>
                      <SelectItem value="not_contains">Não contém</SelectItem>
                      <SelectItem value="greater_than">Maior que</SelectItem>
                      <SelectItem value="less_than">Menor que</SelectItem>
                      <SelectItem value="is_empty">Está vazio</SelectItem>
                      <SelectItem value="is_not_empty">Não está vazio</SelectItem>
                      <SelectItem value="key_exists">Chave existe</SelectItem>
                      <SelectItem value="key_not_exists">Chave não existe</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            {!['is_empty', 'is_not_empty', 'key_exists', 'key_not_exists'].includes(form.watch('operator')) && (
              <FormField
                control={form.control}
                name="value"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Valor</FormLabel>
                    <FormControl>
                      <Input placeholder="Valor para comparação" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
          </>
        );

      case 'text_contains':
        return (
          <>
            <FormField
              control={form.control}
              name="field_path"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Campo de Texto</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value || 'message.body'}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione o campo" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="message.body">Corpo da Mensagem</SelectItem>
                      <SelectItem value="contact.name">Nome do Contato</SelectItem>
                      <SelectItem value="contact.email">Email do Contato</SelectItem>
                      <SelectItem value="deal.title">Título do Deal</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="keywords"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Palavras-chave *</FormLabel>
                  <FormControl>
                    <Input placeholder="ex: preço, orçamento, desconto" {...field} />
                  </FormControl>
                  <FormDescription>
                    Separe múltiplas palavras por vírgula. Acentos são ignorados (preço = preco).
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="match_mode"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Modo de Correspondência</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value || 'any'}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione o modo" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="any">Qualquer palavra (OU)</SelectItem>
                      <SelectItem value="all">Todas as palavras (E)</SelectItem>
                      <SelectItem value="exact">Correspondência exata</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="case_sensitive"
              render={({ field }) => (
                <FormItem className="flex flex-row items-center gap-2 space-y-0">
                  <FormControl>
                    <Checkbox checked={!!field.value} onCheckedChange={field.onChange} />
                  </FormControl>
                  <FormLabel className="font-normal">Diferenciar maiúsculas/minúsculas</FormLabel>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );

      case 'business_hours':
      case 'time_condition':
        return (
          <>
            <FormField
              control={form.control}
              name="time_type"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Tipo de Condição</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione o tipo" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="hour">Horário do Dia</SelectItem>
                      <SelectItem value="day_of_week">Dia da Semana</SelectItem>
                      <SelectItem value="date_range">Intervalo de Datas</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />

            {form.watch('time_type') === 'hour' && (
              <>
                <FormField
                  control={form.control}
                  name="hour_start"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Horário Inicial</FormLabel>
                      <FormControl>
                        <Input type="time" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="hour_end"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Horário Final</FormLabel>
                      <FormControl>
                        <Input type="time" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </>
            )}

            {form.watch('time_type') === 'day_of_week' && (
              <FormItem>
                <FormLabel>Dias da Semana</FormLabel>
                <div className="grid grid-cols-2 gap-2">
                  {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((day, idx) => (
                    <label key={idx} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        value={idx}
                        onChange={(e) => {
                          const current = form.getValues('days_of_week') || [];
                          if (e.target.checked) {
                            form.setValue('days_of_week', [...current, idx]);
                          } else {
                            form.setValue('days_of_week', current.filter((d: number) => d !== idx));
                          }
                        }}
                        checked={(form.watch('days_of_week') || []).includes(idx)}
                      />
                      <span className="text-sm">{day}</span>
                    </label>
                  ))}
                </div>
              </FormItem>
            )}

            {form.watch('time_type') === 'date_range' && (
              <>
                <FormField
                  control={form.control}
                  name="date_start"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Data Inicial</FormLabel>
                      <FormControl>
                        <Input type="date" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="date_end"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Data Final</FormLabel>
                      <FormControl>
                        <Input type="date" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </>
            )}
          </>
        );

      case 'channel_type': {
        // Fase 68-05 AUTOMACOES-21: apenas tipos reais do executor
        const CHANNELS: Array<{ value: 'whatsapp' | 'whatsapp_cloud' | 'whatsapp_gupshup' | 'ig'; label: string }> = [
          { value: 'whatsapp', label: 'WhatsApp (UazAPI)' },
          { value: 'whatsapp_cloud', label: 'WhatsApp Cloud' },
          { value: 'whatsapp_gupshup', label: 'WhatsApp (Gupshup)' },
          { value: 'ig', label: 'Instagram' },
        ];
        const allowed: string[] = form.watch('allowed_channels') || [];
        const toggleChannel = (value: string) => {
          const next = allowed.includes(value)
            ? allowed.filter((c) => c !== value)
            : [...allowed, value];
          form.setValue('allowed_channels', next, { shouldValidate: true });
        };
        return (
          <FormField
            control={form.control}
            name="allowed_channels"
            render={() => (
              <FormItem>
                <FormLabel>Canais Permitidos *</FormLabel>
                <FormControl>
                  <div className="grid grid-cols-2 gap-2">
                    {CHANNELS.map((c) => (
                      <label
                        key={c.value}
                        className={`flex items-center gap-2 rounded-md border p-2 cursor-pointer text-sm ${
                          allowed.includes(c.value) ? 'border-primary bg-primary/5' : 'hover:bg-muted'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={allowed.includes(c.value)}
                          onChange={() => toggleChannel(c.value)}
                        />
                        <span>{c.label}</span>
                      </label>
                    ))}
                  </div>
                </FormControl>
                <FormDescription>
                  Marque os canais aceitos. O fluxo só segue se a conversa veio de um deles.
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        );
      }

      case 'switch': {
        const cases: Array<{ value: string; handle: string }> = form.watch('cases') || [];
        const updateCase = (idx: number, key: 'value' | 'handle', val: string) => {
          const next = cases.map((c, i) => (i === idx ? { ...c, [key]: val } : c));
          form.setValue('cases', next, { shouldValidate: true });
        };
        const addCase = () => {
          form.setValue('cases', [...cases, { value: '', handle: '' }], { shouldValidate: true });
        };
        const removeCase = (idx: number) => {
          form.setValue('cases', cases.filter((_, i) => i !== idx), { shouldValidate: true });
        };
        return (
          <>
            <FormField
              control={form.control}
              name="field"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Campo para Avaliar *</FormLabel>
                  <FormControl>
                    <FieldPathPicker
                      value={field.value || ''}
                      onChange={field.onChange}
                      groups={fieldGroups}
                      loading={fieldsLoading}
                      placeholder="Selecione o campo do CRM"
                      data-testid="switch-field-picker"
                    />
                  </FormControl>
                  <FormDescription>
                    O valor deste campo será comparado com cada case
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="cases"
              render={() => (
                <FormItem>
                  <FormLabel>Cases *</FormLabel>
                  <div className="space-y-2">
                    {cases.map((c, idx) => (
                      <div key={idx} className="flex gap-2 items-start">
                        <Input
                          placeholder="valor (ex: novo)"
                          value={c.value}
                          onChange={(e) => updateCase(idx, 'value', e.target.value)}
                        />
                        <Input
                          placeholder="handle (ex: case_novo)"
                          value={c.handle}
                          onChange={(e) => updateCase(idx, 'handle', e.target.value)}
                        />
                        <button
                          type="button"
                          onClick={() => removeCase(idx)}
                          className="px-2 py-1 text-xs border rounded text-destructive hover:bg-destructive/10"
                          aria-label="remover case"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={addCase}
                      className="text-xs px-2 py-1 border rounded hover:bg-muted"
                    >
                      + adicionar case
                    </button>
                  </div>
                  <FormDescription>
                    Cada case define um valor e o handle (saída) correspondente. Se nenhum case combinar, segue pelo handle padrão.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="default_handle"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Handle Padrão</FormLabel>
                  <FormControl>
                    <Input placeholder="default" {...field} />
                  </FormControl>
                  <FormDescription>
                    Saída usada quando nenhum case corresponde
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );
      }

      case 'randomizer': {
        const paths: Array<{ handle: string; weight: number }> = form.watch('paths') || [];
        const totalWeight = paths.reduce((sum, p) => sum + (Number(p.weight) || 0), 0);
        const updatePath = (idx: number, key: 'handle' | 'weight', val: string | number) => {
          const next = paths.map((p, i) =>
            i === idx ? { ...p, [key]: key === 'weight' ? Number(val) : String(val) } : p
          );
          form.setValue('paths', next, { shouldValidate: true });
        };
        const addPath = () => {
          form.setValue('paths', [...paths, { handle: '', weight: 0 }], { shouldValidate: true });
        };
        const removePath = (idx: number) => {
          form.setValue('paths', paths.filter((_, i) => i !== idx), { shouldValidate: true });
        };
        return (
          <FormField
            control={form.control}
            name="paths"
            render={() => (
              <FormItem>
                <FormLabel>Caminhos (A/B test) *</FormLabel>
                <div className="space-y-2">
                  {paths.map((p, idx) => (
                    <div key={idx} className="flex gap-2 items-start">
                      <Input
                        placeholder="handle (ex: variant_a)"
                        value={p.handle}
                        onChange={(e) => updatePath(idx, 'handle', e.target.value)}
                      />
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        placeholder="peso (0-100)"
                        value={p.weight}
                        onChange={(e) => updatePath(idx, 'weight', e.target.value)}
                      />
                      <button
                        type="button"
                        onClick={() => removePath(idx)}
                        className="px-2 py-1 text-xs border rounded text-destructive hover:bg-destructive/10"
                        aria-label="remover caminho"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={addPath}
                    className="text-xs px-2 py-1 border rounded hover:bg-muted"
                  >
                    + adicionar caminho
                  </button>
                </div>
                <FormDescription>
                  Total atual: {totalWeight} (deve somar 100)
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        );
      }

      case 'has_tag':
        return (
          <>
            <FormField
              control={form.control}
              name="tag_names"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Tags (por nome) *</FormLabel>
                  <FormControl>
                    <TagNameMultiSelect
                      value={field.value || []}
                      onChange={(names) => form.setValue('tag_names', names, { shouldValidate: true })}
                      placeholder="Selecionar tags..."
                    />
                  </FormControl>
                  <FormDescription>
                    Casa pelo nome exato da tag (sensível a maiúsculas). Selecione tags reais da organização ou digite um nome livre.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="mode"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Modo</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value || 'any'}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione o modo" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="any">Qualquer tag da lista</SelectItem>
                      <SelectItem value="all">Todas as tags da lista</SelectItem>
                      <SelectItem value="none">Nenhuma das tags</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="scope"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Escopo</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value || 'contact'}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione o escopo" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="contact">Contato</SelectItem>
                      <SelectItem value="conversation">Conversa</SelectItem>
                      <SelectItem value="deal">Deal</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );

      case 'has_open_deal':
        return (
          <FormField
            control={form.control}
            name="pipeline_id"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Pipeline</FormLabel>
                <FormControl>
                  <Input placeholder="ID do pipeline (vazio = qualquer)" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        );

      case 'is_customer':
        return (
          <FormField
            control={form.control}
            name="outcome"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Desfecho</FormLabel>
                <Select onValueChange={field.onChange} defaultValue={field.value || 'won'}>
                  <FormControl>
                    <SelectTrigger>
                      <SelectValue placeholder="Selecione o desfecho" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="won">Ganhou um deal (é cliente)</SelectItem>
                    <SelectItem value="lost">Perdeu um deal</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />
        );

      case 'contact_age':
        return (
          <>
            <FormField
              control={form.control}
              name="operator"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Operador</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value || 'greater_than'}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione o operador" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="greater_than">Criado há mais de</SelectItem>
                      <SelectItem value="less_than">Criado há menos de</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="amount"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Quantidade *</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      min={0}
                      value={field.value ?? ''}
                      onChange={(e) =>
                        field.onChange(e.target.value === '' ? undefined : Number(e.target.value))
                      }
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="unit"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Unidade</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value || 'days'}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione a unidade" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="minutes">Minutos</SelectItem>
                      <SelectItem value="hours">Horas</SelectItem>
                      <SelectItem value="days">Dias</SelectItem>
                      <SelectItem value="weeks">Semanas</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );

      case 'message_matches_regex':
        return (
          <>
            <FormField
              control={form.control}
              name="pattern"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Expressão Regular *</FormLabel>
                  <FormControl>
                    <Input placeholder="\b(pix|boleto)\b" {...field} />
                  </FormControl>
                  <FormDescription>
                    Sintaxe JS RegExp; avaliada até 5000 caracteres (ReDoS)
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="flags"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Flags</FormLabel>
                  <FormControl>
                    <Input placeholder="i" {...field} />
                  </FormControl>
                  <FormDescription>
                    i, m, s, u; g e y ignoradas
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="field_path"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Campo de Texto</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value || 'message.body'}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione o campo" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="message.body">Corpo da Mensagem</SelectItem>
                      <SelectItem value="contact.name">Nome do Contato</SelectItem>
                      <SelectItem value="contact.email">Email do Contato</SelectItem>
                      <SelectItem value="deal.title">Título do Deal</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );

      case 'deal_in_stage': {
        const selected: Array<{ stage_id: string; stage_name?: string }> = form.watch('stages') || [];
        const on = (id: string) => selected.some((s) => s.stage_id === id);
        const toggle = (st: { id: string; name: string }) => form.setValue('stages', on(st.id) ? selected.filter((s) => s.stage_id !== st.id) : [...selected, { stage_id: st.id, stage_name: st.name }], { shouldValidate: true });
        return (<>
          <FormField control={form.control} name="pipeline_id" render={({ field }) => (
            <FormItem><FormLabel>Pipeline</FormLabel>
              <Select onValueChange={field.onChange} value={field.value || ''}>
                <FormControl><SelectTrigger><SelectValue placeholder="Todos os pipelines" /></SelectTrigger></FormControl>
                <SelectContent>{pipelines.map((p) => (<SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>))}</SelectContent>
              </Select><FormDescription>Opcional: restringe as etapas ao pipeline.</FormDescription></FormItem>)} />
          <FormField control={form.control} name="stages" render={() => (
            <FormItem><FormLabel>Etapas (uma saída por etapa) *</FormLabel>
              <div className="grid grid-cols-2 gap-2">{stages.map((st) => (
                <label key={st.id} className={`flex items-center gap-2 rounded-md border p-2 cursor-pointer text-sm ${on(st.id) ? 'border-primary bg-primary/5' : 'hover:bg-muted'}`}>
                  <input type="checkbox" checked={on(st.id)} onChange={() => toggle(st)} /><span>{st.name}</span></label>))}</div>
              <FormDescription>Cada etapa marcada vira uma saída. O fluxo segue pela saída da etapa onde o deal está; senão por "default".</FormDescription><FormMessage /></FormItem>)} />
        </>);
      }

      case 'deal_value_threshold':
        return (
          <>
            <FormField
              control={form.control}
              name="agg"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Agregação</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value || 'sum'}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione a agregação" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="sum">Soma</SelectItem>
                      <SelectItem value="max">Maior</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormDescription>
                    Soma ou maior valor entre os deals do contato
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="operator"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Operador</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value || 'greater_or_equal'}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione o operador" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="greater_than">Maior que</SelectItem>
                      <SelectItem value="less_than">Menor que</SelectItem>
                      <SelectItem value="greater_or_equal">Maior ou igual</SelectItem>
                      <SelectItem value="less_or_equal">Menor ou igual</SelectItem>
                      <SelectItem value="equals">Igual a</SelectItem>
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
                  <FormLabel>Valor Limite *</FormLabel>
                  <FormControl>
                    <Input placeholder="ex: 5000" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="only_open"
              render={({ field }) => (
                <FormItem className="flex flex-row items-center gap-2 space-y-0">
                  <FormControl>
                    <Checkbox checked={!!field.value} onCheckedChange={field.onChange} />
                  </FormControl>
                  <FormLabel className="font-normal">Somente deals em aberto</FormLabel>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );

      case 'days_in_stage':
        return (
          <>
            <FormField
              control={form.control}
              name="amount"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Quantidade *</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      min={0}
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
              name="unit"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Unidade</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value || 'days'}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione a unidade" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="minutes">Minutos</SelectItem>
                      <SelectItem value="hours">Horas</SelectItem>
                      <SelectItem value="days">Dias</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="only_open"
              render={({ field }) => (
                <FormItem className="flex flex-row items-center gap-2 space-y-0">
                  <FormControl>
                    <Checkbox checked={field.value !== false} onCheckedChange={field.onChange} />
                  </FormControl>
                  <FormLabel className="font-normal">Somente deals em aberto</FormLabel>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );

      case 'days_since_last_deal':
        return (
          <>
            <FormField
              control={form.control}
              name="amount"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Quantidade *</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      min={0}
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
              name="unit"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Unidade</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value || 'days'}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione a unidade" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="minutes">Minutos</SelectItem>
                      <SelectItem value="hours">Horas</SelectItem>
                      <SelectItem value="days">Dias</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );

      case 'tag_added_recently':
        return (
          <>
            {/* Fase 104-03b: único campo de condição que o executor de fato interpola
                (index.ts:1393) — auditoria confirmou que if_else.value, switch.cases,
                text_contains.keywords, message_matches_regex.pattern e has_tag.tag_names[]
                NÃO interpolam; oferecer picker neles venderia variável que nunca resolve.
                Fase 107-01: campo agora usa TagNameSelect, que COMPÕE o InputWithVariables
                (picker de variável preservado) e adiciona o picker de tags reais. */}
            <FormField
              control={form.control}
              name="tag_name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nome da Tag *</FormLabel>
                  <FormControl>
                    <TagNameSelect
                      placeholder="ex: vip"
                      allowVariables
                      customFields={customFields}
                      upstreamVariables={upstreamOutputs}
                      value={field.value || ''}
                      onChange={field.onChange}
                      name={field.name}
                    />
                  </FormControl>
                  <FormDescription>
                    Casa pelo nome exato da tag. Aceita variáveis {'{{...}}'} (interpoladas na execução).
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="amount"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Quantidade *</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      min={0}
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
              name="unit"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Unidade</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value || 'days'}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione a unidade" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="minutes">Minutos</SelectItem>
                      <SelectItem value="hours">Horas</SelectItem>
                      <SelectItem value="days">Dias</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );

      case 'tag_count':
        return (
          <>
            <FormField
              control={form.control}
              name="operator"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Operador</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value || 'greater_or_equal'}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione o operador" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="greater_than">Maior que</SelectItem>
                      <SelectItem value="less_than">Menor que</SelectItem>
                      <SelectItem value="greater_or_equal">Maior ou igual</SelectItem>
                      <SelectItem value="less_or_equal">Menor ou igual</SelectItem>
                      <SelectItem value="equals">Igual a</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="count"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Quantidade Limite *</FormLabel>
                  <FormControl>
                    <Input placeholder="ex: 3" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );

      // Fase 101-03 (#11/#12/#13): SLA/idle/aging — bloco compartilhado amount+unit (só math no executor).
      case 'sla_waiting':
      case 'conversation_idle':
      case 'unread_aging':
        return (
          <>
            <FormField
              control={form.control}
              name="amount"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Tempo limite *</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      min={1}
                      value={field.value ?? ''}
                      onChange={(e) => field.onChange(Number(e.target.value))}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="unit"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Unidade</FormLabel>
                  <Select value={field.value || 'minutes'} onValueChange={field.onChange}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione a unidade" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="minutes">Minutos</SelectItem>
                      <SelectItem value="hours">Horas</SelectItem>
                      <SelectItem value="days">Dias</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormDescription>
              {node.node_subtype === 'sla_waiting' &&
                'Sim = SLA estourado (cliente aguardando a 1ª resposta há mais que o limite). Requer conversa no contexto (gatilho Nova Mensagem).'}
              {node.node_subtype === 'conversation_idle' &&
                'Sim = conversa parada (sem novas mensagens há mais que o limite).'}
              {node.node_subtype === 'unread_aging' &&
                'Sim = conversa não-lida há mais que o limite.'}
            </FormDescription>
          </>
        );

      // Fase 101-03 (#10): retorno vs primeira vez (COUNT de conversas do contato > threshold).
      case 'is_returning_contact':
        return (
          <>
            <FormField
              control={form.control}
              name="threshold"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Limite de conversas</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      min={1}
                      value={field.value ?? 1}
                      onChange={(e) => field.onChange(Number(e.target.value))}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormDescription>
              Sim (retorno) se o contato tem mais conversas que o limite; padrão 1. Não = primeira vez.
            </FormDescription>
          </>
        );

      // Fase 101-03 (#14): tarefa/atividade pendente do contato (SELECT org-scoped).
      case 'has_open_task':
        return (
          <>
            <FormField
              control={form.control}
              name="include_activities"
              render={({ field }) => (
                <FormItem className="flex flex-row items-center gap-2 space-y-0">
                  <FormControl>
                    <Checkbox checked={!!field.value} onCheckedChange={field.onChange} />
                  </FormControl>
                  <FormLabel className="font-normal">Incluir atividades do CRM</FormLabel>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormDescription>
              Sim se há tarefa pendente do contato. Marcar também conta atividades pendentes do tipo tarefa (crm_activities).
            </FormDescription>
          </>
        );

      // Fase 101-04 (#15): contagem de mensagens da conversa (opcional so inbound / janela).
      case 'message_count':
        return (
          <>
            <FormField control={form.control} name="min_count" render={({ field }) => (
              <FormItem>
                <FormLabel>Minimo de mensagens *</FormLabel>
                <FormControl><Input type="number" min={1} {...field} onChange={(e) => field.onChange(e.target.valueAsNumber)} /></FormControl>
                <FormDescription>Segue por &apos;true&apos; quando a conversa tem pelo menos esse total.</FormDescription>
                <FormMessage />
              </FormItem>
            )} />
            <FormField control={form.control} name="window_minutes" render={({ field }) => (
              <FormItem>
                <FormLabel>Janela (minutos, opcional)</FormLabel>
                <FormControl><Input type="number" min={1} {...field} onChange={(e) => field.onChange(e.target.value === '' ? undefined : e.target.valueAsNumber)} /></FormControl>
                <FormDescription>Vazio = conversa inteira.</FormDescription>
                <FormMessage />
              </FormItem>
            )} />
            <FormField control={form.control} name="only_inbound" render={({ field }) => (
              <FormItem className="flex flex-row items-center gap-2 space-y-0">
                <FormControl><Checkbox checked={!!field.value} onCheckedChange={field.onChange} /></FormControl>
                <FormLabel className="font-normal">Contar apenas mensagens recebidas</FormLabel>
                <FormMessage />
              </FormItem>
            )} />
          </>
        );

      // Fase 101-04 (#16): N recebidas em sequencia (sem resposta enviada).
      case 'unanswered_streak':
        return (
          <FormField control={form.control} name="min_streak" render={({ field }) => (
            <FormItem>
              <FormLabel>Mensagens recebidas seguidas *</FormLabel>
              <FormControl><Input type="number" min={1} {...field} onChange={(e) => field.onChange(e.target.valueAsNumber)} /></FormControl>
              <FormDescription>Quantas recebidas em sequencia (sem resposta enviada) para seguir por &apos;true&apos;.</FormDescription>
              <FormMessage />
            </FormItem>
          )} />
        );

      // Fase 101-04 (#18): ultima mensagem enviada da conversa com status de falha.
      case 'delivery_failing':
        return (
          <p className="text-sm text-muted-foreground">Sem configuracao. Segue por &apos;true&apos; quando a ultima mensagem enviada da conversa esta com status de falha.</p>
        );

      // Fase 101-04 (#19): resposta apos envio de template (janela 24h reaberta).
      case 'replied_to_template':
        return (
          <FormField control={form.control} name="within_hours" render={({ field }) => (
            <FormItem>
              <FormLabel>Janela do template (horas)</FormLabel>
              <FormControl><Input type="number" min={1} {...field} onChange={(e) => field.onChange(e.target.value === '' ? undefined : e.target.valueAsNumber)} /></FormControl>
              <FormDescription>Templates das ultimas N horas (padrao 24); &apos;true&apos; se houve resposta depois do envio.</FormDescription>
              <FormMessage />
            </FormItem>
          )} />
        );

      // Fase 101-04 (#21): anti-spam — automacao ja rodou demais pra este contato na janela.
      case 'frequency_cap':
        return (
          <>
            <FormField control={form.control} name="max_runs" render={({ field }) => (
              <FormItem>
                <FormLabel>Maximo de execucoes na janela *</FormLabel>
                <FormControl><Input type="number" min={0} {...field} onChange={(e) => field.onChange(e.target.valueAsNumber)} /></FormControl>
                <FormDescription>Inclui a execucao atual; passou do teto = &apos;true&apos; (desvie o spam).</FormDescription>
                <FormMessage />
              </FormItem>
            )} />
            <FormField control={form.control} name="window_minutes" render={({ field }) => (
              <FormItem>
                <FormLabel>Janela (minutos) *</FormLabel>
                <FormControl><Input type="number" min={1} {...field} onChange={(e) => field.onChange(e.target.valueAsNumber)} /></FormControl>
                <FormDescription>Padrao 1440 (24h).</FormDescription>
                <FormMessage />
              </FormItem>
            )} />
          </>
        );

      // Fase 101-04 (#26): contato com mensagem de campanha em andamento/agendada.
      case 'in_active_campaign':
        return (
          <p className="text-sm text-muted-foreground">Sem configuracao obrigatoria. Segue por &apos;true&apos; quando o contato tem mensagem de uma campanha em andamento ou agendada.</p>
        );

      // Fase 101-05 (#22): hoje casa lista de datas/feriados (MM-DD ou YYYY-MM-DD), fuso da org.
      case 'date_blocklist':
        return (
          <>
            <FormField
              control={form.control}
              name="dates"
              render={() => (
                <FormItem>
                  <FormLabel>Datas / Feriados</FormLabel>
                  <FormControl>
                    <Textarea
                      rows={5}
                      placeholder={'12-25\n2026-11-15'}
                      value={(form.watch('dates') || []).join('\n')}
                      onChange={(e) =>
                        form.setValue(
                          'dates',
                          e.target.value
                            .split('\n')
                            .map((s) => s.trim())
                            .filter(Boolean),
                          { shouldValidate: true }
                        )
                      }
                    />
                  </FormControl>
                  <FormDescription>
                    Uma data por linha. MM-DD ou YYYY-MM-DD, avaliado no fuso da organizacao.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="recurring"
              render={({ field }) => (
                <FormItem className="flex flex-row items-center gap-2 space-y-0">
                  <FormControl>
                    <Checkbox checked={field.value !== false} onCheckedChange={field.onChange} />
                  </FormControl>
                  <FormLabel className="font-normal">Recorrencia anual</FormLabel>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );

      // Fase 101-05 (#23): data de contact.attributes.<campo> a +/-N dias de hoje.
      case 'date_field_proximity':
        return (
          <>
            <FormField
              control={form.control}
              name="field_path"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Campo de Data *</FormLabel>
                  <FormControl>
                    <FieldPathPicker
                      value={field.value || ''}
                      onChange={field.onChange}
                      groups={fieldGroups}
                      loading={fieldsLoading}
                      placeholder="Ex: contact.attributes.aniversario"
                      data-testid="date-proximity-field-picker"
                    />
                  </FormControl>
                  <FormDescription>Campo com a data a comparar (aniversario, vencimento, etc)</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="days"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Dias de Proximidade *</FormLabel>
                  <FormControl>
                    <Input type="number" min={0} {...field} onChange={(e) => field.onChange(Number(e.target.value))} />
                  </FormControl>
                  <FormDescription>
                    Segue por &apos;true&apos; se a data estiver a ate N dias de hoje (antes ou depois)
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="recurring"
              render={({ field }) => (
                <FormItem className="flex flex-row items-center gap-2 space-y-0">
                  <FormControl>
                    <Checkbox checked={!!field.value} onCheckedChange={field.onChange} />
                  </FormControl>
                  <FormLabel className="font-normal">Aniversario recorrente (ignora o ano)</FormLabel>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );

      // Fase 101-05 (#24): role do responsavel (conversa/deal) via memberships_crmecoup.role.
      case 'assignee_role': {
        const roles: string[] = form.watch('roles') || [];
        const updateRole = (idx: number, val: string) => {
          const next = roles.map((r, i) => (i === idx ? val : r));
          form.setValue('roles', next, { shouldValidate: true });
        };
        const addRole = () => {
          form.setValue('roles', [...roles, ''], { shouldValidate: true });
        };
        const removeRole = (idx: number) => {
          form.setValue(
            'roles',
            roles.filter((_, i) => i !== idx),
            { shouldValidate: true }
          );
        };
        return (
          <>
            <FormField
              control={form.control}
              name="scope"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Escopo</FormLabel>
                  <Select value={field.value || 'conversation'} onValueChange={field.onChange}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione o escopo" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="conversation">Responsavel da conversa</SelectItem>
                      <SelectItem value="deal">Responsavel do deal</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="roles"
              render={() => (
                <FormItem>
                  <FormLabel>Cargos *</FormLabel>
                  <div className="space-y-2">
                    {roles.map((r, idx) => (
                      <div key={idx} className="flex gap-2 items-start">
                        <Input
                          placeholder="ex: admin"
                          value={r}
                          onChange={(e) => updateRole(idx, e.target.value)}
                        />
                        <button
                          type="button"
                          onClick={() => removeRole(idx)}
                          className="px-2 py-1 text-xs border rounded text-destructive hover:bg-destructive/10"
                          aria-label="remover cargo"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={addRole}
                      className="text-xs px-2 py-1 border rounded hover:bg-muted"
                    >
                      + adicionar cargo
                    </button>
                  </div>
                  <FormDescription>
                    admin, funcionario ou cargo custom; segue &apos;true&apos; se o responsavel tiver um destes
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );
      }

      // Fase 101-05 (#25): COUNT de conversas abertas do responsavel vs limite (balanceamento).
      case 'assignee_load':
        return (
          <>
            <FormField
              control={form.control}
              name="scope"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Escopo</FormLabel>
                  <Select value={field.value || 'conversation'} onValueChange={field.onChange}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione o escopo" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="conversation">Responsavel da conversa</SelectItem>
                      <SelectItem value="deal">Responsavel do deal</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="operator"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Operador</FormLabel>
                  <Select value={field.value || 'greater_than'} onValueChange={field.onChange}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione o operador" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="greater_than">Maior que</SelectItem>
                      <SelectItem value="greater_equal">Maior ou igual</SelectItem>
                      <SelectItem value="less_than">Menor que</SelectItem>
                      <SelectItem value="less_equal">Menor ou igual</SelectItem>
                      <SelectItem value="equals">Igual a</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="threshold"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Limite *</FormLabel>
                  <FormControl>
                    <Input type="number" min={0} {...field} onChange={(e) => field.onChange(Number(e.target.value))} />
                  </FormControl>
                  <FormDescription>Conta conversas nao fechadas do responsavel</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        );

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
                  placeholder="Descreva esta condição..."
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

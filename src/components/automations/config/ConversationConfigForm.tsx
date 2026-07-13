/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useMemo, useState } from 'react';
import { ArrowUp, ArrowDown, Plus, Trash2, X, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { computeUpstreamOutputs } from '@/lib/automation/nodeOutputs';
import { TextareaWithVariables } from './TextareaWithVariables';
import { AudioRecorderBar } from '@/components/inbox/AudioRecorderBar';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useToast } from '@/hooks/use-toast';
import { useConfigPanelNav } from '../panel/ConfigPanelNav';
import type { AutomationNode, AutomationEdge } from '@/types/automation';
import type { PayloadVariable } from '@/lib/automation/flattenPayload';

interface ConversationButton {
  id: string;
  title: string;
}

interface ConversationStep {
  id: string;
  kind: 'send_text' | 'user_input' | 'delay' | 'send_audio' | 'send_file';
  text?: string;
  buttons?: ConversationButton[];
  question?: string;
  save_to?: string;
  invalid_response_message?: string;
  timeout_value?: number;
  timeout_unit?: 'minutes' | 'hours';
  seconds?: number;
  media_url?: string;
  mode?: 'upload' | 'url';
  filename?: string;
  caption?: string;
}

interface ConversationConfigFormProps {
  node: AutomationNode;
  onSave: (config: any) => Promise<void>;
  onClose: () => void;
  webhookVariables?: PayloadVariable[];
  nodes?: AutomationNode[];
  edges?: AutomationEdge[];
  currentNodeId?: string;
}

const KIND_LABEL: Record<ConversationStep['kind'], string> = {
  send_text: 'Mensagem',
  user_input: 'Entrada do usuário',
  delay: 'Aguardar',
  send_audio: 'Áudio',
  send_file: 'Arquivo',
};

function genStepId(): string {
  return 'stp_' + Math.random().toString(36).slice(2, 10);
}

function genButtonId(): string {
  return 'btn_' + Math.random().toString(36).slice(2, 10);
}

const MAX_MEDIA_BYTES = 10 * 1024 * 1024; // 10MB

// Upload real no bucket media-files, namespaced por org (mesmo padrão de Inbox.tsx/
// CampaignForm.tsx). Path próprio (media/{org}/automations/...) pra não colidir com
// os anexos de conversa/campanha.
async function uploadAutomationMedia(file: File, orgId: string): Promise<string> {
  const ext = file.name.split('.').pop() || 'bin';
  const path = `media/${orgId}/automations/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
  const { error } = await supabase.storage
    .from('media-files')
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw error;
  const { data } = supabase.storage.from('media-files').getPublicUrl(path);
  return data.publicUrl;
}

function summarizeStep(step: ConversationStep): string {
  if (step.kind === 'send_text') {
    const text = step.text || '';
    const btn = step.buttons?.length ? ` [${step.buttons.length} botão(ões)]` : '';
    return text ? `: "${text.slice(0, 32)}"${btn}` : `(vazio)${btn}`;
  }
  if (step.kind === 'user_input') return ` → {{variables.${step.save_to || 'resposta'}}}`;
  if (step.kind === 'delay') return ` ${step.seconds || 0}s`;
  if (step.kind === 'send_file') return `: ${step.filename || (step.media_url || '').slice(0, 24) || '(sem arquivo)'}`;
  return '';
}

export function ConversationConfigForm({
  node,
  onSave,
  onClose,
  webhookVariables,
  nodes,
  edges,
  currentNodeId,
}: ConversationConfigFormProps) {
  const initialSteps = Array.isArray((node.config as any)?.steps) ? (node.config as any).steps : [];
  const [steps, setSteps] = useState<ConversationStep[]>(initialSteps);
  // Fase 104-03c: a navegação lista<->config do step vira push/pop da pilha do
  // painel (o container é dono do chrome de voltar/breadcrumb). `selectedStepIndex`
  // é derivado de `nav.current`, não é mais estado próprio — fora de um
  // ConfigPanelNavProvider (teste isolado sem harness) `nav.current` fica sempre
  // null e o form renderiza só a lista.
  const nav = useConfigPanelNav();
  const selectedStepIndex =
    nav.current && nav.current.id.startsWith('step-') ? Number(nav.current.id.slice('step-'.length)) : null;
  const [isSaving, setIsSaving] = useState(false);
  // Fase 104-01b tarefa 5: upload de mídia (send_audio/send_file) — 1 flag por step.id.
  const [uploadingSteps, setUploadingSteps] = useState<Set<string>>(new Set());
  const { currentOrganization } = useOrganizationContext();
  const { toast } = useToast();

  // Fase 100-02 (S2): saídas dos nós upstream — alimenta o VariablePicker dos textareas.
  const upstreamVariables = useMemo(
    () => computeUpstreamOutputs(nodes || [], edges || [], currentNodeId ?? node.id),
    [nodes, edges, currentNodeId, node.id]
  );

  const updateStepAt = (index: number, patch: Partial<ConversationStep>) => {
    setSteps((prev) => prev.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  };

  // Fase 104-01b tarefa 5: upload real (send_audio/send_file) com limite de 10MB e
  // toast destructive nos caminhos de erro (padrão do repo, ver CampaignForm.tsx).
  const handleUploadFile = async (index: number, file: File, onSuccess: (url: string) => void) => {
    if (file.size > MAX_MEDIA_BYTES) {
      toast({ title: 'Arquivo muito grande', description: 'Limite de 10MB por arquivo.', variant: 'destructive' });
      return;
    }
    const orgId = currentOrganization?.id;
    if (!orgId) {
      toast({ title: 'Organização não encontrada', description: 'Recarregue a página e tente novamente.', variant: 'destructive' });
      return;
    }
    const stepId = steps[index].id;
    setUploadingSteps((prev) => new Set(prev).add(stepId));
    try {
      const url = await uploadAutomationMedia(file, orgId);
      onSuccess(url);
    } catch (err) {
      toast({
        title: 'Erro no upload',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'destructive',
      });
    } finally {
      setUploadingSteps((prev) => {
        const next = new Set(prev);
        next.delete(stepId);
        return next;
      });
    }
  };

  const handleAddStep = () => {
    const step: ConversationStep = { id: genStepId(), kind: 'send_text', text: '' };
    setSteps((prev) => [...prev, step]);
    // Abre a config do novo step (índice = tamanho antes do push).
    nav.push({ id: `step-${steps.length}`, title: KIND_LABEL.send_text });
  };

  const handleMoveUp = (index: number) => {
    if (index === 0) return;
    setSteps((prev) => {
      const next = [...prev];
      [next[index - 1], next[index]] = [next[index], next[index - 1]];
      return next;
    });
  };

  const handleMoveDown = (index: number) => {
    setSteps((prev) => {
      if (index >= prev.length - 1) return prev;
      const next = [...prev];
      [next[index], next[index + 1]] = [next[index + 1], next[index]];
      return next;
    });
  };

  const handleRemove = (index: number) => {
    setSteps((prev) => prev.filter((_, i) => i !== index));
    if (selectedStepIndex === index) nav.pop();
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await onSave({ ...node.config, type: 'conversation', steps });
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  // Editor de botões (send_text) — reusado só nessa tela. O id do botão É o source_handle
  // da edge no canvas: NUNCA regenerar ao editar o título, só ao criar um botão novo.
  const renderButtonsEditor = (step: ConversationStep, index: number) => {
    const buttons = step.buttons || [];
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium">Botões de resposta (máx. 3)</span>
        </div>
        {buttons.map((b, bi) => (
          <div key={b.id} className="flex items-center gap-2">
            <Input
              value={b.title}
              onChange={(e) => {
                const next = buttons.map((x, i) => (i === bi ? { ...x, title: e.target.value } : x));
                updateStepAt(index, { buttons: next });
              }}
              placeholder="Texto do botão"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="remover botão"
              onClick={() => updateStepAt(index, { buttons: buttons.filter((_, i) => i !== bi) })}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={buttons.length >= 3}
          data-testid={`conversation-add-button-${index}`}
          onClick={() => updateStepAt(index, { buttons: [...buttons, { id: genButtonId(), title: '' }] })}
        >
          <Plus className="h-3 w-3 mr-2" />
          Botão
        </Button>
      </div>
    );
  };

  const renderTimeoutFields = (step: ConversationStep, index: number) => (
    <div className="grid grid-cols-2 gap-2">
      <div>
        <label className="text-xs text-muted-foreground">Timeout</label>
        <Input
          type="number"
          min={1}
          value={step.timeout_value ?? ''}
          onChange={(e) => updateStepAt(index, { timeout_value: e.target.value ? Number(e.target.value) : undefined })}
        />
      </div>
      <div>
        <label className="text-xs text-muted-foreground">Unidade</label>
        <Select
          value={step.timeout_unit || 'hours'}
          onValueChange={(v) => updateStepAt(index, { timeout_unit: v as 'minutes' | 'hours' })}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="minutes">minutos</SelectItem>
            <SelectItem value="hours">horas</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>
  );

  const renderStepConfig = (step: ConversationStep, index: number) => {
    if (step.kind === 'send_text') {
      return (
        <div className="space-y-4">
          <div className="space-y-2">
            <label className="text-sm font-medium">Mensagem</label>
            <TextareaWithVariables
              value={step.text || ''}
              onChange={(e) => updateStepAt(index, { text: e.target.value })}
              placeholder="Olá {{contact.name}}, tudo bem?"
              rows={4}
              webhookVariables={webhookVariables}
              upstreamVariables={upstreamVariables}
            />
          </div>
          {renderButtonsEditor(step, index)}
          {(step.buttons?.length || 0) > 0 && (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">Sem resposta → saída Timeout</p>
              {renderTimeoutFields(step, index)}
            </div>
          )}
        </div>
      );
    }

    if (step.kind === 'user_input') {
      return (
        <div className="space-y-4">
          <div className="space-y-2">
            <label className="text-sm font-medium">Pergunta</label>
            <TextareaWithVariables
              value={step.question || ''}
              onChange={(e) => updateStepAt(index, { question: e.target.value })}
              placeholder="Qual seu nome?"
              rows={3}
              webhookVariables={webhookVariables}
              upstreamVariables={upstreamVariables}
            />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium">Salvar resposta em</label>
            <Input
              value={step.save_to || ''}
              onChange={(e) => updateStepAt(index, { save_to: e.target.value })}
              placeholder="nome_do_cliente"
            />
            <p className="text-xs text-muted-foreground">
              A resposta vira {'{{variables.'}
              {step.save_to || 'nome_do_cliente'}
              {'}}'}
            </p>
          </div>
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">Sem resposta → saída Timeout</p>
            {renderTimeoutFields(step, index)}
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium">Mensagem de resposta inválida (opcional)</label>
            <Input
              value={step.invalid_response_message || ''}
              onChange={(e) => updateStepAt(index, { invalid_response_message: e.target.value })}
              placeholder="Desculpe, não entendi. Pode responder em texto?"
            />
            <p className="text-xs text-muted-foreground">
              Reenviada quando a resposta vier vazia ou só com mídia.
            </p>
          </div>
        </div>
      );
    }

    if (step.kind === 'delay') {
      return (
        <div className="space-y-2">
          <label className="text-sm font-medium">Aguardar (segundos)</label>
          <Input
            type="number"
            min={1}
            max={86400}
            value={step.seconds ?? ''}
            onChange={(e) => updateStepAt(index, { seconds: e.target.value ? Number(e.target.value) : undefined })}
          />
          <p className="text-xs text-muted-foreground">
            Acima de 30s a execução pausa e o cron retoma no horário certo.
          </p>
        </div>
      );
    }

    if (step.kind === 'send_audio') {
      const isUploadingStep = uploadingSteps.has(step.id);
      return (
        <div className="space-y-3">
          <div className="flex items-center gap-2 flex-wrap">
            <AudioRecorderBar
              onSendAudio={(file) => handleUploadFile(index, file, (url) => updateStepAt(index, { media_url: url }))}
              disabled={isUploadingStep}
            >
              {({ micButton, recordingBar, audioPreview }) => (
                <>
                  {micButton}
                  {recordingBar}
                  {audioPreview}
                </>
              )}
            </AudioRecorderBar>
            <input
              type="file"
              accept="audio/*"
              disabled={isUploadingStep}
              className="text-xs"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                handleUploadFile(index, file, (url) => updateStepAt(index, { media_url: url }));
              }}
            />
            {isUploadingStep && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
          </div>
          {step.media_url && (
            <div className="flex items-center gap-2">
              <audio controls src={step.media_url} className="h-8" />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="remover áudio"
                onClick={() => updateStepAt(index, { media_url: undefined })}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Enviado como mensagem de voz (PTT) nos canais que suportam.
          </p>
        </div>
      );
    }

    if (step.kind === 'send_file') {
      const isUploadingStep = uploadingSteps.has(step.id);
      const mode = step.mode || 'upload';
      return (
        <div className="space-y-3">
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">Origem do arquivo</label>
            <Select value={mode} onValueChange={(v) => updateStepAt(index, { mode: v as 'upload' | 'url' })}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="upload">Enviar arquivo</SelectItem>
                <SelectItem value="url">URL dinâmica</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {mode === 'upload' ? (
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <input
                  type="file"
                  disabled={isUploadingStep}
                  className="text-xs"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    handleUploadFile(index, file, (url) => updateStepAt(index, { media_url: url, filename: file.name }));
                  }}
                />
                {isUploadingStep && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
              </div>
              {step.media_url && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="truncate">{step.filename || step.media_url}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="remover arquivo"
                    onClick={() => updateStepAt(index, { media_url: undefined, filename: undefined })}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-1">
              <Input
                value={step.media_url || ''}
                onChange={(e) => updateStepAt(index, { media_url: e.target.value })}
                placeholder="https://... ou {{webhook_payload.arquivo_url}}"
              />
              <p className="text-xs text-muted-foreground">
                URL dinâmica: aceita variáveis (ex: {'{{webhook_payload.arquivo_url}}'}), interpolada no envio.
              </p>
            </div>
          )}
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">Legenda (opcional)</label>
            <Input value={step.caption || ''} onChange={(e) => updateStepAt(index, { caption: e.target.value })} />
          </div>
        </div>
      );
    }

    return null;
  };

  return (
    <div className="space-y-4">
      {selectedStepIndex === null ? (
        <>
          {steps.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhum passo ainda. Clique em "Adicionar passo" para começar.
            </p>
          ) : (
            <div className="space-y-2">
              {steps.map((step, index) => (
                <div
                  key={step.id}
                  data-testid={`conversation-step-${index}`}
                  onClick={() => nav.push({ id: `step-${index}`, title: KIND_LABEL[step.kind] })}
                  className="flex items-center gap-2 p-3 rounded border border-border/60 bg-muted/20 cursor-pointer hover:bg-accent hover:border-primary/60 transition-all"
                >
                  <span className="font-mono text-xs text-muted-foreground">{index + 1}.</span>
                  <span className="flex-1 min-w-0 text-sm truncate">
                    {KIND_LABEL[step.kind]}
                    {summarizeStep(step)}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={index === 0}
                    aria-label="mover passo pra cima"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleMoveUp(index);
                    }}
                  >
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={index === steps.length - 1}
                    aria-label="mover passo pra baixo"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleMoveDown(index);
                    }}
                  >
                    <ArrowDown className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="text-destructive hover:bg-destructive/10"
                    aria-label="remover passo"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleRemove(index);
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          )}
          <Button type="button" variant="outline" size="sm" className="w-full" data-testid="conversation-add-step" onClick={handleAddStep}>
            <Plus className="h-3 w-3 mr-2" />
            Adicionar passo
          </Button>
        </>
      ) : (
        <div className="space-y-4">
          {/* Fase 104-03c: o "voltar" pra lista de passos agora é o chrome do
              NodeConfigPanel (breadcrumb + ArrowLeft no header, via nav.pop()) —
              este form só decide o que renderizar lendo nav.current. */}
          <Select
            value={steps[selectedStepIndex].kind}
            onValueChange={(v) => updateStepAt(selectedStepIndex, { kind: v as ConversationStep['kind'] })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="send_text">Mensagem</SelectItem>
              <SelectItem value="user_input">Entrada do usuário</SelectItem>
              <SelectItem value="delay">Aguardar</SelectItem>
              <SelectItem value="send_audio">Áudio</SelectItem>
              <SelectItem value="send_file">Arquivo</SelectItem>
            </SelectContent>
          </Select>
          {renderStepConfig(steps[selectedStepIndex], selectedStepIndex)}
        </div>
      )}

      <div className="flex gap-2 pt-4">
        <Button
          type="button"
          disabled={isSaving || uploadingSteps.size > 0}
          className="flex-1"
          data-testid="conversation-save"
          onClick={handleSave}
        >
          {isSaving ? 'Salvando...' : 'Salvar'}
        </Button>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}

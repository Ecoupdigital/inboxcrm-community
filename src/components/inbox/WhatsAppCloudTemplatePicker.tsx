import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Loader2, Send, Check, Image as ImageIcon } from 'lucide-react';
import { useWhatsAppCloudTemplates, WaclTemplate } from '@/hooks/useWhatsAppCloudTemplates';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { validateCloudMediaFile, META_MIME_WHITELIST } from '@/lib/whatsapp-cloud-validation';
import {
  parseTemplateParams,
  buildSendComponents,
  missingParams,
  type TemplateComponent,
  type SendParamValues,
} from '@/lib/wacl-template-send';

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  channelId: string;
  conversationId: string;
  to: string;
  onSent?: () => void;
}

const EMPTY_VALUES: SendParamValues = { body: {}, buttons: {}, cards: {} };

/** Extrai a mensagem real de erro de um FunctionsHttpError (o body de 4xx/5xx fica em `context.json()`, padrão do repo). */
async function extractFunctionErrorMessage(error: unknown): Promise<string> {
  let message = error instanceof Error ? error.message : String(error);
  try {
    const ctx = (error as { context?: { json?: () => Promise<{ error?: string }> } })?.context;
    if (ctx && typeof ctx.json === 'function') {
      const body = await ctx.json();
      if (body?.error) message = body.error;
    }
  } catch {
    /* mantém a mensagem padrão */
  }
  return message;
}

function interpolate(text: string, vars: Record<string, string>): string {
  return text.replace(/\{\{(\d+|[a-z][a-z0-9_]*)\}\}/gi, (_, name: string) => vars[name] || `[${name}]`);
}

function buttonLabel(subType: 'url' | 'quick_reply' | 'copy_code'): string {
  if (subType === 'url') return 'Sufixo da URL';
  if (subType === 'copy_code') return 'Código do cupom';
  return 'Payload (opcional)';
}

function MediaField({
  channelId,
  format,
  value,
  onChange,
  urlWarning,
  onUploadStateChange,
}: {
  channelId: string;
  format: 'IMAGE' | 'VIDEO' | 'DOCUMENT';
  value?: SendParamValues['headerMedia'];
  onChange: (v: NonNullable<SendParamValues['headerMedia']>) => void;
  urlWarning?: string;
  onUploadStateChange: (uploading: boolean) => void;
}) {
  const { toast } = useToast();
  const [mode, setMode] = useState<'link' | 'upload'>(value?.mode === 'id' ? 'upload' : 'link');
  const [uploading, setUploading] = useState(false);

  const mediaTypeKey = format === 'IMAGE' ? 'image' : format === 'VIDEO' ? 'video' : 'document';
  const accept = META_MIME_WHITELIST[mediaTypeKey].join(',');

  async function handleFileSelect(file: File) {
    const validation = validateCloudMediaFile(file);
    if (!validation.valid) {
      toast({ title: 'Arquivo inválido', description: validation.error, variant: 'destructive' });
      return;
    }
    setUploading(true);
    onUploadStateChange(true);
    try {
      const fd = new FormData();
      fd.append('channel_id', channelId);
      fd.append('purpose', 'send');
      fd.append('file', file);
      const { data, error } = await supabase.functions.invoke('whatsapp-cloud-template-media', { body: fd });
      if (error) throw new Error(await extractFunctionErrorMessage(error));
      const mediaId = (data as { media_id?: string } | null)?.media_id;
      if (!mediaId) throw new Error('Resposta sem media_id');
      onChange({ mode: 'id', value: mediaId, filename: format === 'DOCUMENT' ? file.name : undefined });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      toast({ title: 'Erro no upload da mídia', description: msg, variant: 'destructive' });
    } finally {
      setUploading(false);
      onUploadStateChange(false);
    }
  }

  return (
    <div className="space-y-2">
      <Tabs value={mode} onValueChange={(v) => setMode(v as 'link' | 'upload')}>
        <TabsList>
          <TabsTrigger value="link">URL pública</TabsTrigger>
          <TabsTrigger value="upload">Enviar arquivo</TabsTrigger>
        </TabsList>
        <TabsContent value="link" className="space-y-1 pt-2">
          <Input
            placeholder="https://..."
            value={value?.mode === 'link' ? value.value : ''}
            onChange={(e) => onChange({ mode: 'link', value: e.target.value })}
          />
          <p className="text-xs text-muted-foreground">A Meta busca a mídia nesta URL no momento do envio.</p>
          {urlWarning && <p className="text-xs text-amber-600">{urlWarning}</p>}
        </TabsContent>
        <TabsContent value="upload" className="space-y-1 pt-2">
          <Input
            type="file"
            accept={accept}
            disabled={uploading}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleFileSelect(file);
            }}
          />
          {uploading && (
            <p className="text-xs text-muted-foreground flex items-center gap-1">
              <Loader2 className="w-3 h-3 animate-spin" /> Enviando mídia...
            </p>
          )}
          {!uploading && value?.mode === 'id' && (
            <p className="text-xs text-green-600 flex items-center gap-1">
              <Check className="w-3 h-3" /> {value.filename || `Mídia enviada (id ${value.value.slice(0, 12)}...)`}
            </p>
          )}
        </TabsContent>
      </Tabs>
      {format === 'DOCUMENT' && (
        <Input
          placeholder="Nome do arquivo (exibido no WhatsApp)"
          value={value?.filename || ''}
          onChange={(e) => onChange({ ...(value || { mode: 'link', value: '' }), filename: e.target.value })}
        />
      )}
    </div>
  );
}

export function WhatsAppCloudTemplatePicker({ open, onOpenChange, channelId, conversationId, to, onSent }: Props) {
  const { approved, loading } = useWhatsAppCloudTemplates(channelId);
  const [selected, setSelected] = useState<WaclTemplate | null>(null);
  const [values, setValues] = useState<SendParamValues>(EMPTY_VALUES);
  const [uploading, setUploading] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const { toast } = useToast();

  function handleClose(v: boolean) {
    onOpenChange(v);
    if (!v) {
      setSelected(null);
      setValues(EMPTY_VALUES);
    }
  }

  function handleSelect(t: WaclTemplate) {
    setSelected(t);
    setValues(EMPTY_VALUES);
  }

  const rawComponents = selected ? (selected.components as unknown as TemplateComponent[]) : [];
  const spec = selected ? parseTemplateParams(selected.category, rawComponents) : null;
  const missing = spec ? missingParams(spec, values) : [];
  const canSend = !!selected && !uploading && missing.length === 0;

  async function handleSend() {
    if (!selected || !spec) return;
    setSending(true);
    try {
      const components = buildSendComponents(spec, values);
      const { error } = await supabase.functions.invoke('whatsapp-cloud-send', {
        body: {
          channel_id: channelId,
          conversation_id: conversationId,
          to,
          type: 'template',
          template: { name: selected.name, language: selected.language, components },
        },
      });
      if (error) throw new Error(await extractFunctionErrorMessage(error));
      toast({ title: 'Template enviado' });
      onSent?.();
      handleClose(false);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      toast({ title: 'Erro ao enviar template', description: msg, variant: 'destructive' });
    } finally {
      setSending(false);
    }
  }

  const headerRawText = rawComponents.find(
    (c) => (c.type || '').toUpperCase() === 'HEADER' && (c.format || '').toUpperCase() === 'TEXT',
  )?.text;

  const hasAnyParams = !!spec && (
    spec.isAuth ||
    !!spec.headerTextVar ||
    !!spec.headerMediaFormat ||
    spec.bodyVars.length > 0 ||
    spec.buttons.length > 0 ||
    spec.cards.length > 0
  );

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Enviar template (fora da janela 24h)</DialogTitle>
          <DialogDescription>
            Esta conversa está fora da janela de 24h da Meta. Você pode enviar apenas templates aprovados.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
        ) : !selected ? (
          <div className="space-y-2">
            {approved.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum template APPROVED disponível.</p>
            ) : (
              approved.map((t) => (
                <button
                  key={t.id}
                  onClick={() => handleSelect(t)}
                  className="w-full text-left border rounded p-3 hover:bg-muted/50 transition"
                >
                  <div className="flex items-center gap-2 mb-1">
                    <span className="font-mono font-medium">{t.name}</span>
                    <Badge variant="outline">{t.language}</Badge>
                    <Badge variant="outline">{t.category}</Badge>
                  </div>
                  <div className="text-xs text-muted-foreground line-clamp-2">
                    {t.components.find((c) => c.type === 'BODY')?.text || ''}
                  </div>
                </button>
              ))
            )}
          </div>
        ) : spec ? (
          <div className="space-y-4">
            <div className="border rounded p-3 bg-muted/40">
              <div className="font-mono text-sm mb-1">{selected.name} ({selected.language})</div>
            </div>

            {spec.isAuth && (
              <div className="space-y-1">
                <label className="text-xs font-medium">Código de verificação</label>
                <Input
                  maxLength={15}
                  value={values.authCode || ''}
                  onChange={(e) => setValues((v) => ({ ...v, authCode: e.target.value }))}
                  placeholder="Código"
                />
                <p className="text-xs text-muted-foreground">Vai no corpo e no botão.</p>
              </div>
            )}

            {!spec.isAuth && spec.headerTextVar && (
              <div className="space-y-1">
                <label className="text-xs font-medium">{`Valor para o cabeçalho {{${spec.headerTextVar}}}`}</label>
                <Input
                  value={values.headerText || ''}
                  onChange={(e) => setValues((v) => ({ ...v, headerText: e.target.value }))}
                  placeholder={`Valor para {{${spec.headerTextVar}}}`}
                />
              </div>
            )}

            {!spec.isAuth && spec.headerMediaFormat && (
              <div className="space-y-1">
                <label className="text-xs font-medium">Mídia do cabeçalho</label>
                <MediaField
                  channelId={channelId}
                  format={spec.headerMediaFormat}
                  value={values.headerMedia}
                  onChange={(m) => setValues((v) => ({ ...v, headerMedia: m }))}
                  onUploadStateChange={(isUp) => setUploading(isUp ? 'Enviando mídia...' : null)}
                />
              </div>
            )}

            {!spec.isAuth && spec.bodyVars.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">Preencha as variáveis do corpo:</p>
                {spec.bodyVars.map((name) => (
                  <div key={name} className="space-y-1">
                    <label className="text-xs font-mono">{`{{${name}}}`}</label>
                    <Input
                      value={values.body[name] || ''}
                      onChange={(e) => setValues((v) => ({ ...v, body: { ...v.body, [name]: e.target.value } }))}
                      placeholder={`Valor para {{${name}}}`}
                    />
                  </div>
                ))}
              </div>
            )}

            {!spec.isAuth && spec.buttons.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">Botões:</p>
                {spec.buttons.map((btn) => (
                  <div key={btn.index} className="space-y-1">
                    <label className="text-xs">{`${buttonLabel(btn.subType)} — ${btn.label}`}</label>
                    {btn.subType === 'url' && btn.urlTemplate && (
                      <p className="text-xs font-mono text-muted-foreground truncate">
                        {btn.urlTemplate.replace(/\{\{\d+\}\}/, '')}
                      </p>
                    )}
                    <Input
                      maxLength={btn.subType === 'copy_code' ? 15 : undefined}
                      value={values.buttons[btn.index] || ''}
                      onChange={(e) => setValues((v) => ({ ...v, buttons: { ...v.buttons, [btn.index]: e.target.value } }))}
                      placeholder={btn.subType === 'quick_reply' ? btn.label : buttonLabel(btn.subType)}
                    />
                  </div>
                ))}
              </div>
            )}

            {!spec.isAuth && spec.cards.length > 0 && (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">Cartões do carrossel:</p>
                {spec.cards.map((card) => {
                  const cardValues = values.cards[card.cardIndex];
                  return (
                    <div key={card.cardIndex} className="border rounded p-3 space-y-2">
                      <p className="text-sm font-medium">Card {card.cardIndex + 1}</p>
                      <MediaField
                        channelId={channelId}
                        format={card.headerFormat}
                        value={cardValues?.media}
                        urlWarning="URL em card de carrossel não é confirmada pela Meta; prefira enviar o arquivo."
                        onChange={(m) =>
                          setValues((v) => ({
                            ...v,
                            cards: { ...v.cards, [card.cardIndex]: { media: m, buttons: v.cards[card.cardIndex]?.buttons || {} } },
                          }))
                        }
                        onUploadStateChange={(isUp) => setUploading(isUp ? 'Enviando mídia...' : null)}
                      />
                      {card.buttons.map((btn) => (
                        <div key={btn.index} className="space-y-1">
                          <label className="text-xs">{`${buttonLabel(btn.subType)} — ${btn.label}`}</label>
                          <Input
                            maxLength={btn.subType === 'copy_code' ? 15 : undefined}
                            value={cardValues?.buttons?.[btn.index] || ''}
                            onChange={(e) =>
                              setValues((v) => ({
                                ...v,
                                cards: {
                                  ...v.cards,
                                  [card.cardIndex]: {
                                    media: v.cards[card.cardIndex]?.media || { mode: 'link', value: '' },
                                    buttons: { ...(v.cards[card.cardIndex]?.buttons || {}), [btn.index]: e.target.value },
                                  },
                                },
                              }))
                            }
                            placeholder={btn.subType === 'quick_reply' ? btn.label : buttonLabel(btn.subType)}
                          />
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}

            {!hasAnyParams && (
              <p className="text-sm text-muted-foreground">Este template não tem parâmetros.</p>
            )}

            {/* Pré-visualização interpolada */}
            <div className="border rounded-lg p-3 bg-emerald-50 dark:bg-emerald-950/30 space-y-1 text-sm">
              <p className="text-xs text-muted-foreground mb-1">Pré-visualização</p>
              {spec.isAuth ? (
                <p>
                  Seu código de verificação é{' '}
                  <span className="font-mono font-semibold">{values.authCode || '••••••'}</span>. Não compartilhe.
                </p>
              ) : (
                <>
                  {spec.headerTextVar && headerRawText && (
                    <p className="font-semibold">
                      {interpolate(headerRawText, { [spec.headerTextVar]: values.headerText || '' })}
                    </p>
                  )}
                  {spec.headerMediaFormat && (
                    <div className="inline-flex items-center gap-1 text-xs bg-background/60 rounded px-2 py-1 mb-1">
                      <ImageIcon className="w-3 h-3" />
                      {spec.headerMediaFormat === 'IMAGE' ? 'Imagem' : spec.headerMediaFormat === 'VIDEO' ? 'Vídeo' : 'Documento'}
                      {values.headerMedia?.value
                        ? ` — ${values.headerMedia.filename || values.headerMedia.value.slice(0, 24)}`
                        : ' (pendente)'}
                    </div>
                  )}
                  <p className="whitespace-pre-wrap">{interpolate(spec.bodyText, values.body)}</p>
                  {spec.footerText && <p className="text-xs text-muted-foreground">{spec.footerText}</p>}
                  {spec.allButtons.length > 0 && (
                    <div className="pt-1 space-y-1 border-t mt-1">
                      {spec.allButtons.map((b, i) => {
                        const paramSpec = spec.buttons.find((bb) => bb.index === i);
                        let extra = '';
                        if (paramSpec?.subType === 'url' && values.buttons[i]) extra = ` (…/${values.buttons[i]})`;
                        if (paramSpec?.subType === 'copy_code' && values.buttons[i]) extra = `: ${values.buttons[i]}`;
                        return (
                          <p key={`${b.type}-${i}`} className="text-xs text-blue-600">
                            {b.text}
                            {extra}
                          </p>
                        );
                      })}
                    </div>
                  )}
                  {spec.cards.length > 0 && (
                    <div className="flex gap-2 overflow-x-auto pt-2">
                      {spec.cards.map((card) => (
                        <div key={card.cardIndex} className="min-w-[120px] border rounded p-2 text-xs bg-background/60">
                          <div className="font-medium mb-1">Card {card.cardIndex + 1}</div>
                          <div className="text-muted-foreground">
                            {values.cards[card.cardIndex]?.media?.value ? 'Mídia definida' : 'Mídia pendente'}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="flex flex-col items-end gap-1 pt-2">
              <div className="flex justify-end gap-2 w-full">
                <Button variant="outline" onClick={() => setSelected(null)}>Voltar</Button>
                <Button onClick={handleSend} disabled={sending || !canSend}>
                  {sending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Send className="w-4 h-4 mr-2" />}
                  Enviar
                </Button>
              </div>
              {!canSend && missing.length > 0 && (
                <p className="text-xs text-muted-foreground">Faltando: {missing.join(', ')}</p>
              )}
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

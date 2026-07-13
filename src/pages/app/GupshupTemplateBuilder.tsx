import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AppLayout } from '@/components/layout/AppLayout';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Plus, X, Loader2, Send, AlertTriangle } from 'lucide-react';
import { useGupshupTemplates, createGupshupTemplate } from '@/hooks/useGupshupTemplates';
import { useToast } from '@/hooks/use-toast';
import {
  emptyGupshupBuilderState,
  normalizeTemplateName,
  detectVariables,
  nextVariableNumber,
  interpolateExamples,
  buildGupshupCreatePayload,
  validateGupshupBuilder,
  parseGupshupTemplate,
  GUPSHUP_LANGUAGE_OPTIONS,
  GUPSHUP_CATEGORY_OPTIONS,
  type GupshupBuilderState,
  type GupshupBuilderButton,
  type GupshupButtonKind,
} from '@/lib/gupshup-template-builder';

const BUTTON_LABELS: Record<GupshupButtonKind, string> = {
  quick_reply: 'Resposta rápida',
  url: 'Link (URL)',
  phone_number: 'Telefone',
};

export default function GupshupTemplateBuilder() {
  const { channelId, duplicateTemplateId } = useParams<{ channelId: string; duplicateTemplateId?: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();
  const isDuplicate = !!duplicateTemplateId;
  const { data: templates } = useGupshupTemplates(channelId ?? null);

  const [state, setState] = useState<GupshupBuilderState>(emptyGupshupBuilderState());
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const hydratedRef = useRef(false);

  const patch = (p: Partial<GupshupBuilderState>) => setState((s) => ({ ...s, ...p }));

  // Duplicação: carrega o template de origem uma vez.
  useEffect(() => {
    if (!isDuplicate || hydratedRef.current || !templates) return;
    const src = templates.find((t) => t.id === duplicateTemplateId);
    if (!src) return;
    const parsed = parseGupshupTemplate(src);
    parsed.name = normalizeTemplateName(`${src.name}_copia`);
    setState(parsed);
    hydratedRef.current = true;
  }, [isDuplicate, duplicateTemplateId, templates]);

  const bodyVars = useMemo(() => detectVariables(state.bodyText), [state.bodyText]);

  // Limpa exemplos órfãos quando a variável some do corpo.
  useEffect(() => {
    setState((s) => {
      const keep: Record<string, string> = {};
      detectVariables(s.bodyText).forEach((n) => { if (s.bodyExamples[n] !== undefined) keep[n] = s.bodyExamples[n]; });
      return { ...s, bodyExamples: keep };
    });
  }, [state.bodyText]);

  function insertBodyVariable() {
    const n = nextVariableNumber(state.bodyText);
    const token = `{{${n}}}`;
    const el = bodyRef.current;
    if (el) {
      const start = el.selectionStart ?? state.bodyText.length;
      const end = el.selectionEnd ?? state.bodyText.length;
      const next = state.bodyText.slice(0, start) + token + state.bodyText.slice(end);
      patch({ bodyText: next });
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(start + token.length, start + token.length);
      });
    } else {
      patch({ bodyText: state.bodyText + token });
    }
  }

  function addButton(kind: GupshupButtonKind) {
    if (state.buttons.length >= 10) return;
    patch({ buttons: [...state.buttons, { kind, text: '' }] });
  }
  function updateButton(i: number, p: Partial<GupshupBuilderButton>) {
    patch({ buttons: state.buttons.map((b, idx) => (idx === i ? { ...b, ...p } : b)) });
  }
  function removeButton(i: number) {
    patch({ buttons: state.buttons.filter((_, idx) => idx !== i) });
  }

  async function handleSubmit() {
    const errs = validateGupshupBuilder(state);
    setErrors(errs);
    if (errs.length > 0) {
      toast({ title: 'Revise o template', description: errs[0], variant: 'destructive' });
      return;
    }
    if (!channelId) return;
    setSubmitting(true);
    try {
      const payload = buildGupshupCreatePayload(state);
      await createGupshupTemplate(channelId, payload as unknown as Record<string, unknown>);
      toast({
        title: 'Template enviado para aprovação',
        description: 'O Gupshup submeteu à Meta. Assim que aprovar, ele aparece na lista (sincronize se demorar).',
      });
      navigate(`/app/channels/whatsapp-gupshup/${channelId}/templates`);
    } catch (e) {
      toast({ title: 'Erro ao criar template', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  }

  const previewBody = interpolateExamples(state.bodyText, state.bodyExamples);
  const previewHeader = state.headerText.replace(/\{\{\d+\}\}/g, () => state.headerExample || '{{1}}');

  return (
    <AppLayout title={isDuplicate ? 'Duplicar template' : 'Criar template'}>
      <div className="grid lg:grid-cols-[1fr_360px] gap-6">
        {/* Coluna do form */}
        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle className="text-base">Dados do template</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1">
                <Label htmlFor="tpl-name">Nome (identificador)</Label>
                <Input
                  id="tpl-name"
                  value={state.name}
                  onChange={(e) => patch({ name: normalizeTemplateName(e.target.value) })}
                  placeholder="ex: retomada_atendimento"
                />
                <p className="text-xs text-muted-foreground">Só minúsculas, números e underscore. Não muda depois de criado.</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Idioma</Label>
                  <Select value={state.language} onValueChange={(v) => patch({ language: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {GUPSHUP_LANGUAGE_OPTIONS.map((o) => (
                        <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>Categoria</Label>
                  <Select value={state.category} onValueChange={(v) => patch({ category: v as GupshupBuilderState['category'] })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {GUPSHUP_CATEGORY_OPTIONS.map((o) => (
                        <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Cabeçalho (opcional)</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <Input
                maxLength={60}
                value={state.headerText}
                onChange={(e) => patch({ headerText: e.target.value })}
                placeholder="Título curto (máx. 60 caracteres)"
              />
              {/\{\{\d+\}\}/.test(state.headerText) && (
                <div className="space-y-1">
                  <Label className="text-xs">Exemplo da variável do cabeçalho</Label>
                  <Input
                    value={state.headerExample}
                    onChange={(e) => patch({ headerExample: e.target.value })}
                    placeholder="ex: João"
                  />
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">Corpo da mensagem</CardTitle>
              <Button variant="outline" size="sm" onClick={insertBodyVariable}>
                <Plus className="w-3.5 h-3.5 mr-1.5" /> Variável
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              <Textarea
                ref={bodyRef}
                rows={6}
                maxLength={1024}
                value={state.bodyText}
                onChange={(e) => patch({ bodyText: e.target.value })}
                placeholder="Oi {{1}}! Sobre a inscrição do {{2}}, podemos continuar?"
              />
              <p className="text-xs text-muted-foreground">
                Use "Variável" para inserir {'{{1}}'}, {'{{2}}'}... na ordem. {state.bodyText.length}/1024
              </p>
              {bodyVars.length > 0 && (
                <div className="space-y-2 pt-1">
                  <Label className="text-xs text-muted-foreground">Exemplo de cada variável (obrigatório pela Meta)</Label>
                  {bodyVars.map((n) => (
                    <div key={n} className="flex items-center gap-2">
                      <span className="inline-flex items-center justify-center min-w-[1.35rem] h-[1.35rem] rounded-full bg-amber-500/25 text-amber-700 dark:text-amber-300 text-xs font-semibold shrink-0">
                        {n}
                      </span>
                      <Input
                        value={state.bodyExamples[n] || ''}
                        onChange={(e) => patch({ bodyExamples: { ...state.bodyExamples, [n]: e.target.value } })}
                        placeholder={`exemplo para a variável ${n}`}
                      />
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Rodapé (opcional)</CardTitle></CardHeader>
            <CardContent>
              <Input
                maxLength={60}
                value={state.footerText}
                onChange={(e) => patch({ footerText: e.target.value })}
                placeholder="Texto pequeno no rodapé (máx. 60)"
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">Botões (opcional)</CardTitle>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" disabled={state.buttons.length >= 10}>
                    <Plus className="w-3.5 h-3.5 mr-1.5" /> Adicionar
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  {(Object.keys(BUTTON_LABELS) as GupshupButtonKind[]).map((k) => (
                    <DropdownMenuItem key={k} onClick={() => addButton(k)}>{BUTTON_LABELS[k]}</DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </CardHeader>
            <CardContent className="space-y-3">
              {state.buttons.length === 0 && (
                <p className="text-xs text-muted-foreground">Nenhum botão. (Ex: "Sim, quero", link do site, telefone.)</p>
              )}
              {state.buttons.map((b, i) => (
                <div key={i} className="border rounded-md p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-muted-foreground">{BUTTON_LABELS[b.kind]}</span>
                    <Button variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={() => removeButton(i)} aria-label="remover botão">
                      <X className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                  <Input
                    maxLength={25}
                    value={b.text}
                    onChange={(e) => updateButton(i, { text: e.target.value })}
                    placeholder="Texto do botão (máx. 25)"
                  />
                  {b.kind === 'url' && (
                    <Input
                      value={b.url || ''}
                      onChange={(e) => updateButton(i, { url: e.target.value })}
                      placeholder="https://..."
                    />
                  )}
                  {b.kind === 'phone_number' && (
                    <Input
                      value={b.phoneNumber || ''}
                      onChange={(e) => updateButton(i, { phoneNumber: e.target.value })}
                      placeholder="+55 51 99999-9999"
                    />
                  )}
                </div>
              ))}
            </CardContent>
          </Card>

          {errors.length > 0 && (
            <Alert variant="destructive">
              <AlertTriangle className="w-4 h-4" />
              <AlertDescription>
                <ul className="list-disc pl-4 space-y-0.5">
                  {errors.map((e, i) => <li key={i}>{e}</li>)}
                </ul>
              </AlertDescription>
            </Alert>
          )}

          <div className="flex justify-end gap-2 pb-6">
            <Button variant="outline" onClick={() => navigate(-1)}>Cancelar</Button>
            <Button onClick={handleSubmit} disabled={submitting}>
              {submitting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Send className="w-4 h-4 mr-2" />}
              Enviar para aprovação
            </Button>
          </div>
        </div>

        {/* Coluna do preview */}
        <div className="lg:sticky lg:top-6 h-fit">
          <Card>
            <CardHeader><CardTitle className="text-base">Pré-visualização</CardTitle></CardHeader>
            <CardContent>
              <div className="rounded-xl bg-[#e5ddd5] dark:bg-[#0b141a] p-3">
                <div className="rounded-lg bg-white dark:bg-[#202c33] shadow-sm p-3 text-sm text-foreground space-y-1 max-w-full">
                  {previewHeader && <p className="font-semibold whitespace-pre-wrap">{previewHeader}</p>}
                  <p className="whitespace-pre-wrap">{previewBody || <span className="text-muted-foreground">O corpo aparece aqui...</span>}</p>
                  {state.footerText && <p className="text-xs text-muted-foreground whitespace-pre-wrap">{state.footerText}</p>}
                  {state.buttons.length > 0 && (
                    <div className="pt-1 space-y-1 border-t mt-1">
                      {state.buttons.map((b, i) => (
                        <p key={i} className="text-xs text-blue-600 text-center">{b.text || BUTTON_LABELS[b.kind]}</p>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <p className="text-xs text-muted-foreground mt-3">
                Ao enviar, o template vai pra fila de aprovação da Meta (via Gupshup). Só dá pra usar depois de aprovado.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </AppLayout>
  );
}

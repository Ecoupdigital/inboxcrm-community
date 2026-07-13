import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AppLayout } from '@/components/layout/AppLayout';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Plus,
  X,
  ChevronUp,
  ChevronDown,
  Loader2,
  Reply,
  ExternalLink,
  Phone,
  Copy,
  PlayCircle,
  FileText,
  Image as ImageIcon,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { useWhatsAppCloudTemplates } from '@/hooks/useWhatsAppCloudTemplates';
import { useWhatsAppCloudTemplateDrafts } from '@/hooks/useWhatsAppCloudTemplateDrafts';
import {
  type BuilderState,
  type BuilderButton,
  type BuilderCard,
  type HeaderKind,
  emptyBuilderState,
  normalizeTemplateName,
  detectVariables,
  validateBuilder,
  buildCreatePayload,
  parseTemplateToBuilderState,
  serializeBuilderState,
  hydrateBuilderState,
} from '@/lib/wacl-template-builder';
import { validateCloudMediaFile } from '@/lib/whatsapp-cloud-validation';

const LANGUAGE_OPTIONS = [
  { value: 'pt_BR', label: 'Português (Brasil)' },
  { value: 'pt_PT', label: 'Português (Portugal)' },
  { value: 'en_US', label: 'Inglês (EUA)' },
  { value: 'en', label: 'Inglês' },
  { value: 'es', label: 'Espanhol' },
  { value: 'es_MX', label: 'Espanhol (México)' },
];

const CATEGORY_OPTIONS: Array<{ value: BuilderState['category']; label: string }> = [
  { value: 'MARKETING', label: 'Marketing' },
  { value: 'UTILITY', label: 'Utilidade' },
  { value: 'AUTHENTICATION', label: 'Autenticação' },
];

const HEADER_KIND_OPTIONS: Array<{ value: HeaderKind; label: string }> = [
  { value: 'none', label: 'Nenhum' },
  { value: 'text', label: 'Texto' },
  { value: 'image', label: 'Imagem' },
  { value: 'video', label: 'Vídeo' },
  { value: 'document', label: 'Documento' },
];

// MIMEs aceitos na criação (Resumable Upload, f96-create-api.md §HEADER de mídia):
// image/jpeg,png | video/mp4 | application/pdf. Validação de tamanho/tipo real via
// validateCloudMediaFile (src/lib/whatsapp-cloud-validation.ts).
const HEADER_FILE_ACCEPT: Record<'image' | 'video' | 'document', string> = {
  image: 'image/jpeg,image/png',
  video: 'video/mp4',
  document: 'application/pdf',
};

const BUTTON_KIND_LABEL: Record<BuilderButton['kind'], string> = {
  quick_reply: 'Resposta rápida',
  url: 'URL',
  phone_number: 'Telefone',
  copy_code: 'Copiar código',
};

// Assinatura visual da página (MessageTemplates.tsx): labels micro-mono-uppercase.
const LABEL_CLASS = 'text-[10px] uppercase tracking-[0.12em] text-muted-foreground font-mono';

// Insere um token na posição do cursor de um textarea/input (mecanismo de
// MessageTemplates.tsx:267-288: selectionStart/End + requestAnimationFrame + setSelectionRange).
function insertAtCursor(
  el: HTMLInputElement | HTMLTextAreaElement | null,
  current: string,
  onChange: (next: string) => void,
  token: string,
) {
  if (!el) {
    onChange(current + token);
    return;
  }
  const start = el.selectionStart ?? current.length;
  const end = el.selectionEnd ?? current.length;
  const next = current.slice(0, start) + token + current.slice(end);
  onChange(next);
  requestAnimationFrame(() => {
    el.focus();
    const pos = start + token.length;
    el.setSelectionRange(pos, pos);
  });
}

function interpolateVars(text: string, examples: Record<string, string>): string {
  return text.replace(/\{\{(\d+|[a-z][a-z0-9_]*)\}\}/g, (_match, key: string) => examples[key] || `[${key}]`);
}

// Renderiza *negrito* da Meta como <strong> via React (sem dangerouslySetInnerHTML).
function renderWithBold(text: string) {
  return text.split(/(\*[^*]+\*)/g).map((part, i) => {
    if (part.length > 2 && part.startsWith('*') && part.endsWith('*')) {
      return <strong key={i}>{part.slice(1, -1)}</strong>;
    }
    return <span key={i}>{part}</span>;
  });
}

function previewButtonIcon(kind: BuilderButton['kind']) {
  switch (kind) {
    case 'quick_reply':
      return <Reply className="w-3.5 h-3.5" />;
    case 'url':
      return <ExternalLink className="w-3.5 h-3.5" />;
    case 'phone_number':
      return <Phone className="w-3.5 h-3.5" />;
    case 'copy_code':
      return <Copy className="w-3.5 h-3.5" />;
  }
}

// Preview ao vivo estilo bolha WhatsApp — interpola os exemplos digitados (header/body/cards/auth).
function BuilderPreview({ state }: { state: BuilderState }) {
  const [headerPreviewUrl, setHeaderPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (state.headerKind === 'image' && state.headerFile) {
      const url = URL.createObjectURL(state.headerFile);
      setHeaderPreviewUrl(url);
      return () => URL.revokeObjectURL(url);
    }
    setHeaderPreviewUrl(null);
  }, [state.headerFile, state.headerKind]);

  if (state.category === 'AUTHENTICATION') {
    return (
      <div className="bg-muted/40 rounded-lg p-4">
        <div className="max-w-[300px] rounded-lg bg-[#d9fdd3] dark:bg-emerald-900/40 p-2 shadow-sm space-y-1 text-sm">
          <p>{'{{1}}'} é seu código de verificação.</p>
          {state.auth.addSecurityRecommendation && <p>Por segurança, não compartilhe este código.</p>}
          {state.auth.codeExpirationMinutes != null && (
            <p>Este código expira em {state.auth.codeExpirationMinutes} minutos.</p>
          )}
          <div className="border-t pt-1 mt-1 flex items-center gap-1.5 text-sky-600">
            <Copy className="w-3.5 h-3.5" /> {state.auth.buttonText}
          </div>
        </div>
      </div>
    );
  }

  const headerText = interpolateVars(state.headerText, state.headerExamples);
  const bodyText = interpolateVars(state.bodyText, state.bodyExamples);

  return (
    <div className="bg-muted/40 rounded-lg p-4">
      <div className="max-w-[300px] rounded-lg bg-[#d9fdd3] dark:bg-emerald-900/40 p-2 shadow-sm space-y-1.5 text-sm">
        {state.headerKind === 'text' && headerText && <p className="font-semibold">{headerText}</p>}

        {(state.headerKind === 'image' || state.headerKind === 'video' || state.headerKind === 'document') && (
          <div className="rounded bg-muted h-32 flex items-center justify-center overflow-hidden">
            {headerPreviewUrl ? (
              <img src={headerPreviewUrl} alt="Prévia do cabeçalho" className="w-full h-full object-cover" />
            ) : state.headerKind === 'video' ? (
              <PlayCircle className="w-8 h-8 text-muted-foreground" />
            ) : (
              <FileText className="w-8 h-8 text-muted-foreground" />
            )}
          </div>
        )}

        {state.carousel && state.carousel.length > 0 && (
          <div className="flex gap-2 overflow-x-auto -mx-1 px-1">
            {state.carousel.map((card, i) => (
              <div key={i} className="min-w-[140px] rounded border bg-background/60 p-1.5 space-y-1">
                <div className="rounded bg-muted h-16 flex items-center justify-center">
                  <ImageIcon className={`w-5 h-5 ${card.file ? 'text-muted-foreground' : 'text-muted-foreground/50'}`} />
                </div>
                {card.bodyText && <p className="text-[11px] whitespace-pre-wrap">{card.bodyText}</p>}
                {card.buttons.map((b, bi) => (
                  <div key={bi} className="text-[10px] text-sky-600 flex items-center gap-1 border-t pt-0.5">
                    {previewButtonIcon(b.kind)} {b.text || BUTTON_KIND_LABEL[b.kind]}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}

        <p className="whitespace-pre-wrap">{renderWithBold(bodyText)}</p>

        {state.footerText && <p className="text-xs text-muted-foreground">{state.footerText}</p>}

        {state.buttons.map((b, i) => (
          <div key={i} className="border-t pt-1 flex items-center gap-1.5 text-sky-600 text-xs">
            {previewButtonIcon(b.kind)} {b.kind === 'copy_code' ? 'Copiar código' : b.text}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function WhatsAppCloudTemplateBuilder() {
  const { channelId, templateId, duplicateTemplateId } = useParams<{
    channelId: string;
    templateId?: string;
    duplicateTemplateId?: string;
  }>();
  const isEdit = !!templateId;
  const isDuplicate = !!duplicateTemplateId;
  const sourceTemplateId = templateId ?? duplicateTemplateId;
  const navigate = useNavigate();
  const { toast } = useToast();

  const [state, setState] = useState<BuilderState>(emptyBuilderState());
  const [namedVarInput, setNamedVarInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [providerError, setProviderError] = useState<unknown | null>(null);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [needsMediaReupload, setNeedsMediaReupload] = useState(false);
  const [editStatus, setEditStatus] = useState<string | null>(null);
  const [loadedEdit, setLoadedEdit] = useState(false);

  const [searchParams] = useSearchParams();
  const draftIdParam = searchParams.get('draftId') ?? undefined;
  const [currentDraftId, setCurrentDraftId] = useState<string | undefined>(draftIdParam);
  const [loadedDraft, setLoadedDraft] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const { drafts, loading: loadingDrafts, saveDraft, deleteDraft } = useWhatsAppCloudTemplateDrafts(channelId);

  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const headerRef = useRef<HTMLInputElement>(null);

  // Modo edição: carrega o template existente e reconstrói o BuilderState (parser reverso).
  const { templates: existingTemplates, loading: loadingTemplates } = useWhatsAppCloudTemplates(channelId);

  useEffect(() => {
    if ((!isEdit && !isDuplicate) || loadedEdit || loadingTemplates) return;
    const tpl = existingTemplates.find((t) => t.id === sourceTemplateId);
    if (!tpl) {
      toast({ title: 'Template não encontrado', variant: 'destructive' });
      navigate(`/app/channels/whatsapp-cloud/${channelId}/templates`);
      return;
    }
    const { state: parsed, needsMediaReupload: needsReupload } = parseTemplateToBuilderState(tpl);
    if (isDuplicate) parsed.name = normalizeTemplateName(`${parsed.name}_copia`);
    setState(parsed);
    setNeedsMediaReupload(needsReupload);
    if (isEdit) setEditStatus(tpl.status);
    setLoadedEdit(true);
  }, [isEdit, isDuplicate, loadedEdit, loadingTemplates, existingTemplates, sourceTemplateId, channelId, navigate, toast]);

  // Rascunho (Fase 98): só hidrata em modo "novo" puro (nunca junto de edit/duplicate,
  // que já carregam de um template real da Meta).
  useEffect(() => {
    if (!draftIdParam || isEdit || isDuplicate || loadedDraft || loadingDrafts) return;
    const draft = drafts.find((d) => d.id === draftIdParam);
    if (!draft) {
      toast({ title: 'Rascunho não encontrado', variant: 'destructive' });
      setLoadedDraft(true);
      return;
    }
    const { state: hydrated, needsMediaReupload: needsReupload } = hydrateBuilderState(draft.builder_state);
    setState(hydrated);
    setNeedsMediaReupload(needsReupload);
    setCurrentDraftId(draft.id);
    setLoadedDraft(true);
  }, [draftIdParam, isEdit, isDuplicate, loadedDraft, loadingDrafts, drafts, toast]);

  const patch = useCallback((partial: Partial<BuilderState>) => {
    setState((prev) => ({ ...prev, ...partial }));
  }, []);

  const bodyVariables = detectVariables(state.bodyText);

  function setBodyExample(key: string, value: string) {
    setState((prev) => ({ ...prev, bodyExamples: { ...prev.bodyExamples, [key]: value } }));
  }

  // Limpa exemplos órfãos quando a variável some do texto do corpo.
  useEffect(() => {
    setState((prev) => {
      const valid = new Set(detectVariables(prev.bodyText));
      const entries = Object.entries(prev.bodyExamples);
      const cleaned = Object.fromEntries(entries.filter(([k]) => valid.has(k)));
      if (Object.keys(cleaned).length === entries.length) return prev;
      return { ...prev, bodyExamples: cleaned };
    });
  }, [state.bodyText]);

  function insertBodyVariable() {
    if (state.parameterFormat === 'POSITIONAL') {
      const nums = bodyVariables.filter((v) => /^\d+$/.test(v)).map(Number);
      const next = nums.length > 0 ? Math.max(...nums) + 1 : 1;
      insertAtCursor(bodyRef.current, state.bodyText, (nextText) => patch({ bodyText: nextText }), `{{${next}}}`);
    } else {
      const name = namedVarInput.trim();
      if (!/^[a-z][a-z0-9_]*$/.test(name)) {
        toast({
          title: 'Nome de variável inválido',
          description: 'Use letras minúsculas, dígitos e underscore, começando por letra.',
          variant: 'destructive',
        });
        return;
      }
      insertAtCursor(bodyRef.current, state.bodyText, (nextText) => patch({ bodyText: nextText }), `{{${name}}}`);
      setNamedVarInput('');
    }
  }

  // Trocar de/para AUTHENTICATION reseta buttons/carousel/header (modos incompatíveis).
  function handleCategoryChange(category: BuilderState['category']) {
    setState((prev) => ({
      ...prev,
      category,
      buttons: category === 'AUTHENTICATION' || prev.category === 'AUTHENTICATION' ? [] : prev.buttons,
      carousel: category === 'AUTHENTICATION' ? null : prev.carousel,
      headerKind: category === 'AUTHENTICATION' ? 'none' : prev.headerKind,
    }));
  }

  const isAuth = state.category === 'AUTHENTICATION';

  // --- Header ---
  const headerVariables = detectVariables(state.headerText);

  function insertHeaderVariable() {
    insertAtCursor(headerRef.current, state.headerText, (next) => patch({ headerText: next }), '{{1}}');
  }

  function setHeaderExample(key: string, value: string) {
    setState((prev) => ({ ...prev, headerExamples: { ...prev.headerExamples, [key]: value } }));
  }

  function handleHeaderFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const result = validateCloudMediaFile(file);
    if (!result.valid) {
      toast({ title: 'Arquivo inválido', description: result.error, variant: 'destructive' });
      return;
    }
    patch({ headerFile: file });
  }

  // --- Botões (top-level) ---
  const buttonCounts = {
    quick_reply: state.buttons.filter((b) => b.kind === 'quick_reply').length,
    url: state.buttons.filter((b) => b.kind === 'url').length,
    phone_number: state.buttons.filter((b) => b.kind === 'phone_number').length,
    copy_code: state.buttons.filter((b) => b.kind === 'copy_code').length,
  };

  function addButton(kind: BuilderButton['kind']) {
    patch({ buttons: [...state.buttons, { kind, text: '' }] });
  }

  function updateButton(index: number, partial: Partial<BuilderButton>) {
    patch({ buttons: state.buttons.map((b, i) => (i === index ? { ...b, ...partial } : b)) });
  }

  function removeButton(index: number) {
    patch({ buttons: state.buttons.filter((_, i) => i !== index) });
  }

  function moveButton(index: number, dir: -1 | 1) {
    const target = index + dir;
    if (target < 0 || target >= state.buttons.length) return;
    const next = [...state.buttons];
    [next[index], next[target]] = [next[target], next[index]];
    patch({ buttons: next });
  }

  // Aviso de agrupamento ao vivo — mesma mensagem da lib (validateBuilder).
  const groupingWarning = !isAuth && !state.carousel
    ? validateBuilder(state).find((e) => e.includes('agrupados'))
    : undefined;

  // --- Autenticação ---
  function patchAuth(partial: Partial<BuilderState['auth']>) {
    patch({ auth: { ...state.auth, ...partial } });
  }

  function addSupportedApp() {
    patchAuth({ supportedApps: [...state.auth.supportedApps, { packageName: '', signatureHash: '' }] });
  }

  function updateSupportedApp(index: number, partial: Partial<{ packageName: string; signatureHash: string }>) {
    patchAuth({
      supportedApps: state.auth.supportedApps.map((a, i) => (i === index ? { ...a, ...partial } : a)),
    });
  }

  function removeSupportedApp(index: number) {
    patchAuth({ supportedApps: state.auth.supportedApps.filter((_, i) => i !== index) });
  }

  // --- Carousel ---
  function toggleCarousel(enabled: boolean) {
    if (enabled) {
      patch({
        carousel: [
          { headerFormat: 'IMAGE', file: null, bodyText: '', buttons: [] },
          { headerFormat: 'IMAGE', file: null, bodyText: '', buttons: [] },
        ],
        headerKind: 'none',
        buttons: [],
      });
    } else {
      patch({ carousel: null });
    }
  }

  function updateCard(index: number, partial: Partial<BuilderCard>) {
    setState((prev) => {
      if (!prev.carousel) return prev;
      return { ...prev, carousel: prev.carousel.map((c, i) => (i === index ? { ...c, ...partial } : c)) };
    });
  }

  function addCard() {
    setState((prev) => {
      if (!prev.carousel || prev.carousel.length >= 10) return prev;
      return { ...prev, carousel: [...prev.carousel, { headerFormat: 'IMAGE', file: null, bodyText: '', buttons: [] }] };
    });
  }

  function removeCard(index: number) {
    setState((prev) => {
      if (!prev.carousel || prev.carousel.length <= 2) return prev;
      return { ...prev, carousel: prev.carousel.filter((_, i) => i !== index) };
    });
  }

  function handleCardFileChange(index: number, e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const result = validateCloudMediaFile(file);
    if (!result.valid) {
      toast({ title: 'Arquivo inválido', description: result.error, variant: 'destructive' });
      return;
    }
    updateCard(index, { file });
  }

  function addCardButton(cardIndex: number, kind: BuilderButton['kind']) {
    const card = state.carousel?.[cardIndex];
    if (!card) return;
    updateCard(cardIndex, { buttons: [...card.buttons, { kind, text: '' }] });
  }

  function updateCardButton(cardIndex: number, buttonIndex: number, partial: Partial<BuilderButton>) {
    const card = state.carousel?.[cardIndex];
    if (!card) return;
    updateCard(cardIndex, { buttons: card.buttons.map((b, i) => (i === buttonIndex ? { ...b, ...partial } : b)) });
  }

  function removeCardButton(cardIndex: number, buttonIndex: number) {
    const card = state.carousel?.[cardIndex];
    if (!card) return;
    updateCard(cardIndex, { buttons: card.buttons.filter((_, i) => i !== buttonIndex) });
  }

  // Consistência ao vivo entre cards — mesma mensagem da lib (a lib revalida no submit).
  const carouselWarning = state.carousel
    ? validateBuilder(state).find((e) => e.includes('mesmos componentes'))
    : undefined;

  const editGateBlocked = isEdit && editStatus !== null && !['APPROVED', 'REJECTED', 'PAUSED'].includes(editStatus);

  async function uploadExample(file: File): Promise<string> {
    const fd = new FormData();
    fd.append('channel_id', channelId!);
    fd.append('purpose', 'example');
    fd.append('file', file);
    const { data, error } = await supabase.functions.invoke('whatsapp-cloud-template-media', { body: fd });
    const result = data as { handle?: string; error?: string } | null;
    if (error || !result?.handle) throw new Error(error?.message || result?.error || 'Falha no upload da mídia');
    return result.handle;
  }

  async function extractProviderErrorBody(err: unknown): Promise<{ error?: string; provider_raw?: unknown } | null> {
    try {
      const ctx = (err as { context?: { json?: () => Promise<unknown> } }).context;
      if (ctx && typeof ctx.json === 'function') {
        return (await ctx.json()) as { error?: string; provider_raw?: unknown };
      }
    } catch {
      // mantém null — description cai no fallback de err.message
    }
    return null;
  }

  // Rascunho (Fase 98): grava o BuilderState atual SEM rodar validateBuilder — um
  // rascunho pode estar incompleto, só precisa do mínimo pra ser identificado depois.
  async function handleSaveDraft() {
    if (!channelId) return;
    setSavingDraft(true);
    try {
      const saved = await saveDraft({
        id: currentDraftId,
        channel_id: channelId,
        name: state.name,
        language: state.language,
        category: state.category,
        builder_state: serializeBuilderState(state),
      });
      setCurrentDraftId(saved.id);
      toast({ title: 'Rascunho salvo' });
    } catch (err) {
      toast({
        title: 'Erro ao salvar rascunho',
        description: err instanceof Error ? err.message : String(err),
        variant: 'destructive',
      });
    } finally {
      setSavingDraft(false);
    }
  }

  async function handleSubmit() {
    const errors = validateBuilder(state);
    setValidationErrors(errors);
    if (errors.length > 0) {
      toast({
        title: errors[0],
        description: errors.length > 1 ? `+${errors.length - 1} erro(s) — veja a lista abaixo do formulário` : undefined,
        variant: 'destructive',
      });
      return;
    }

    setSubmitting(true);
    setProviderError(null);
    try {
      let headerHandle: string | undefined;
      const cardHandles: string[] = [];
      const mediaSteps: Array<{ isHeader: boolean; file: File }> = [];
      if ((state.headerKind === 'image' || state.headerKind === 'video' || state.headerKind === 'document') && state.headerFile) {
        mediaSteps.push({ isHeader: true, file: state.headerFile });
      }
      if (state.carousel) {
        for (const card of state.carousel) {
          if (card.file) mediaSteps.push({ isHeader: false, file: card.file });
        }
      }
      for (let i = 0; i < mediaSteps.length; i++) {
        setUploadProgress(`Enviando mídia ${i + 1} de ${mediaSteps.length}...`);
        const handle = await uploadExample(mediaSteps[i].file);
        if (mediaSteps[i].isHeader) headerHandle = handle;
        else cardHandles.push(handle);
      }
      setUploadProgress(null);

      const template = buildCreatePayload(state, { headerHandle, cardHandles });

      if (isEdit) {
        const { data, error } = await supabase.functions.invoke('whatsapp-cloud-template-manage', {
          body: {
            action: 'edit',
            channel_id: channelId,
            template_id: templateId,
            template: {
              category: template.category,
              components: template.components,
              ...(template.message_send_ttl_seconds ? { message_send_ttl_seconds: template.message_send_ttl_seconds } : {}),
            },
          },
        });
        if (error) throw error;
        const result = data as { template?: { status?: string } } | null;
        toast({ title: 'Template enviado para aprovação', description: `status: ${result?.template?.status || 'PENDING'}` });
      } else {
        const { data, error } = await supabase.functions.invoke('whatsapp-cloud-template-manage', {
          body: { action: 'create', channel_id: channelId, template },
        });
        if (error) throw error;
        const result = data as { meta?: { status?: string } } | null;
        toast({ title: 'Template enviado para aprovação', description: `status: ${result?.meta?.status || 'PENDING'}` });
        if (currentDraftId) {
          // Best-effort: o template já foi criado na Meta, falha ao apagar o rascunho
          // não deve bloquear a navegação de volta pra lista.
          try {
            await deleteDraft(currentDraftId);
          } catch {
            // rascunho fica órfão; usuário pode excluí-lo manualmente na aba Rascunhos
          }
        }
      }
      navigate(`/app/channels/whatsapp-cloud/${channelId}/templates`);
    } catch (err) {
      setUploadProgress(null);
      const body = await extractProviderErrorBody(err);
      setProviderError(body?.provider_raw ?? body ?? (err instanceof Error ? err.message : String(err)));
      toast({
        title: 'Erro ao salvar template',
        description: body?.error || (err instanceof Error ? err.message : String(err)),
        variant: 'destructive',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AppLayout title={isEdit ? 'Editar template' : isDuplicate ? 'Duplicar template' : 'Criar template'}>
      {isEdit && (
        <Alert className="mb-4">
          <AlertDescription>
            A edição reenvia o template para revisão da Meta (aprovados: no máximo 1 edição a cada 24h).
            {editGateBlocked && (
              <span className="block mt-1 text-destructive">
                Aguarde a revisão da Meta para editar (status atual: {editStatus}).
              </span>
            )}
          </AlertDescription>
        </Alert>
      )}
      {isDuplicate && (
        <Alert className="mb-4">
          <AlertDescription>
            Duplicando o template de origem. Ajuste nome, idioma e conteúdo antes de enviar — o envio cria um
            template novo na Meta (nomes de templates aprovados ficam bloqueados por 30 dias após exclusão; use um
            nome diferente se o original ainda existir).
          </AlertDescription>
        </Alert>
      )}
      <div className="grid lg:grid-cols-[1fr_360px] gap-6">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Metadados</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="tpl-name" className={LABEL_CLASS}>Nome</Label>
                <Input
                  id="tpl-name"
                  value={state.name}
                  onChange={(e) => patch({ name: normalizeTemplateName(e.target.value) })}
                  disabled={isEdit}
                  placeholder="pedido_confirmado"
                />
                <p className="text-xs text-muted-foreground">minúsculas, dígitos e underscore; ex: pedido_confirmado</p>
              </div>

              <div className="space-y-1.5">
                <Label className={LABEL_CLASS}>Idioma</Label>
                <Select value={state.language} onValueChange={(v) => patch({ language: v })} disabled={isEdit}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {LANGUAGE_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className={LABEL_CLASS}>Categoria</Label>
                <Select value={state.category} onValueChange={(v) => handleCategoryChange(v as BuilderState['category'])}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {CATEGORY_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  A Meta pode recategorizar automaticamente (ex: UTILITY aprovada como MARKETING).
                </p>
              </div>

              <div className="space-y-1.5">
                <Label className={LABEL_CLASS}>Formato de parâmetros</Label>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant={state.parameterFormat === 'POSITIONAL' ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => patch({ parameterFormat: 'POSITIONAL' })}
                  >
                    {'{{1}}, {{2}}'}
                  </Button>
                  <Button
                    type="button"
                    variant={state.parameterFormat === 'NAMED' ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => patch({ parameterFormat: 'NAMED' })}
                  >
                    {'{{nome}}'}
                  </Button>
                </div>
              </div>

              <details className="text-sm">
                <summary className="cursor-pointer text-muted-foreground">Avançado</summary>
                <div className="mt-2 space-y-1.5">
                  <Label htmlFor="tpl-ttl" className={LABEL_CLASS}>TTL (segundos)</Label>
                  <Input
                    id="tpl-ttl"
                    type="number"
                    value={state.ttlSeconds ?? ''}
                    onChange={(e) => patch({ ttlSeconds: e.target.value ? Number(e.target.value) : null })}
                    placeholder="opcional"
                  />
                </div>
              </details>
            </CardContent>
          </Card>

          {isAuth && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Autenticação</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Templates de autenticação usam texto fixo da Meta. Você define só as opções abaixo.
                </p>

                <div className="flex items-center justify-between rounded-lg border p-3">
                  <div>
                    <p className="text-sm font-medium">Incluir aviso de segurança</p>
                    <p className="text-xs text-muted-foreground">"Por segurança, não compartilhe este código."</p>
                  </div>
                  <Switch
                    checked={state.auth.addSecurityRecommendation}
                    onCheckedChange={(checked) => patchAuth({ addSecurityRecommendation: checked })}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className={LABEL_CLASS}>Expiração do código (minutos)</Label>
                  <Input
                    type="number"
                    min={1}
                    max={90}
                    value={state.auth.codeExpirationMinutes ?? ''}
                    onChange={(e) => patchAuth({ codeExpirationMinutes: e.target.value ? Number(e.target.value) : null })}
                    placeholder="opcional"
                  />
                  <p className="text-xs text-muted-foreground">sem valor, o botão expira em 10 minutos</p>
                </div>

                <div className="space-y-1.5">
                  <Label className={LABEL_CLASS}>Tipo de OTP</Label>
                  <Select
                    value={state.auth.otpType}
                    onValueChange={(v) => patchAuth({ otpType: v as BuilderState['auth']['otpType'] })}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="copy_code">Copiar código</SelectItem>
                      <SelectItem value="one_tap">One-tap</SelectItem>
                      <SelectItem value="zero_tap">Zero-tap</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className={LABEL_CLASS}>Texto do botão</Label>
                  <Input maxLength={25} value={state.auth.buttonText} onChange={(e) => patchAuth({ buttonText: e.target.value })} />
                </div>

                {(state.auth.otpType === 'one_tap' || state.auth.otpType === 'zero_tap') && (
                  <>
                    <div className="space-y-1.5">
                      <Label className={LABEL_CLASS}>Texto de preenchimento automático</Label>
                      <Input maxLength={25} value={state.auth.autofillText} onChange={(e) => patchAuth({ autofillText: e.target.value })} />
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <Label className={LABEL_CLASS}>Apps suportados</Label>
                        <Button type="button" variant="outline" size="sm" disabled={state.auth.supportedApps.length >= 5} onClick={addSupportedApp}>
                          + app
                        </Button>
                      </div>
                      <p className="text-xs text-muted-foreground">somente Android; outros aparelhos caem no copiar código</p>
                      {state.auth.supportedApps.map((app, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <Input
                            placeholder="com.exemplo.app"
                            value={app.packageName}
                            onChange={(e) => updateSupportedApp(i, { packageName: e.target.value })}
                          />
                          <Input
                            placeholder="hash (11 chars)"
                            maxLength={11}
                            value={app.signatureHash}
                            onChange={(e) => updateSupportedApp(i, { signatureHash: e.target.value })}
                          />
                          <Button type="button" variant="ghost" size="icon" aria-label="Remover app" onClick={() => removeSupportedApp(i)}>
                            <X className="w-4 h-4" />
                          </Button>
                        </div>
                      ))}
                    </div>

                    {state.auth.otpType === 'zero_tap' && (
                      <label className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={state.auth.zeroTapTermsAccepted}
                          onChange={(e) => patchAuth({ zeroTapTermsAccepted: e.target.checked })}
                        />
                        Aceito os termos do zero-tap
                      </label>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          )}

          {!isAuth && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Corpo</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <Textarea
                  ref={bodyRef}
                  rows={6}
                  value={state.bodyText}
                  onChange={(e) => patch({ bodyText: e.target.value })}
                  maxLength={1024}
                  placeholder="Olá {{1}}, seu pedido foi confirmado!"
                />
                <div className="flex items-center justify-between text-xs text-muted-foreground font-mono">
                  <span>
                    {'// variáveis detectadas: '}
                    {bodyVariables.length > 0 ? bodyVariables.join(', ') : 'nenhuma'}
                  </span>
                  <span>{state.bodyText.length}/1024</span>
                </div>
                <div className="flex items-center gap-2">
                  {state.parameterFormat === 'POSITIONAL' ? (
                    <Button type="button" variant="outline" size="sm" onClick={insertBodyVariable}>
                      + variável
                    </Button>
                  ) : (
                    <>
                      <Input
                        value={namedVarInput}
                        onChange={(e) => setNamedVarInput(e.target.value)}
                        placeholder="nome_da_variavel"
                        className="max-w-[220px]"
                      />
                      <Button type="button" variant="outline" size="sm" onClick={insertBodyVariable}>
                        Inserir
                      </Button>
                    </>
                  )}
                </div>
                {bodyVariables.map((v) => (
                  <div key={v} className="space-y-1.5">
                    <Label className={LABEL_CLASS}>{`Exemplo para {{${v}}}`}</Label>
                    <Input
                      value={state.bodyExamples[v] || ''}
                      onChange={(e) => setBodyExample(v, e.target.value)}
                    />
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {!isAuth && !state.carousel && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Cabeçalho</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-1.5">
                  <Label className={LABEL_CLASS}>Tipo de cabeçalho</Label>
                  <Select
                    value={state.headerKind}
                    onValueChange={(v) => patch({ headerKind: v as HeaderKind, headerFile: null, headerText: '', headerExamples: {} })}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {HEADER_KIND_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {state.headerKind === 'text' && (
                  <div className="space-y-2">
                    <Input
                      ref={headerRef}
                      value={state.headerText}
                      onChange={(e) => patch({ headerText: e.target.value })}
                      maxLength={60}
                      placeholder="Confirmação de pedido"
                    />
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>{state.headerText.length}/60</span>
                      {headerVariables.length === 0 && (
                        <Button type="button" variant="outline" size="sm" onClick={insertHeaderVariable}>
                          + variável
                        </Button>
                      )}
                    </div>
                    {headerVariables.map((v) => (
                      <div key={v} className="space-y-1.5">
                        <Label className={LABEL_CLASS}>{`Exemplo para {{${v}}}`}</Label>
                        <Input value={state.headerExamples[v] || ''} onChange={(e) => setHeaderExample(v, e.target.value)} />
                      </div>
                    ))}
                  </div>
                )}

                {(state.headerKind === 'image' || state.headerKind === 'video' || state.headerKind === 'document') && (
                  <div className="space-y-2">
                    {needsMediaReupload && (
                      <Alert variant="destructive">
                        <AlertDescription>
                          Reenvie o arquivo de mídia de exemplo antes de enviar.
                        </AlertDescription>
                      </Alert>
                    )}
                    {!state.headerFile ? (
                      <Input type="file" accept={HEADER_FILE_ACCEPT[state.headerKind]} onChange={handleHeaderFileChange} />
                    ) : (
                      <div className="flex items-center justify-between rounded border p-2 text-sm">
                        <span>{state.headerFile.name} ({(state.headerFile.size / 1024).toFixed(0)} KB)</span>
                        <Button type="button" variant="ghost" size="icon" aria-label="Remover arquivo" onClick={() => patch({ headerFile: null })}>
                          <X className="w-4 h-4" />
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {!isAuth && !state.carousel && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Rodapé</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5">
                <Input
                  value={state.footerText}
                  onChange={(e) => patch({ footerText: e.target.value })}
                  maxLength={60}
                  placeholder="Equipe Pincbar"
                />
                <p className="text-xs text-muted-foreground text-right">{state.footerText.length}/60</p>
              </CardContent>
            </Card>
          )}

          {!isAuth && !state.carousel && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-base">Botões</CardTitle>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button type="button" variant="outline" size="sm" disabled={state.buttons.length >= 10}>
                      <Plus className="w-3.5 h-3.5 mr-1.5" /> Adicionar botão
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => addButton('quick_reply')}>Resposta rápida</DropdownMenuItem>
                    <DropdownMenuItem disabled={buttonCounts.url >= 2} onClick={() => addButton('url')}>URL</DropdownMenuItem>
                    <DropdownMenuItem disabled={buttonCounts.phone_number >= 1} onClick={() => addButton('phone_number')}>Telefone</DropdownMenuItem>
                    <DropdownMenuItem disabled={buttonCounts.copy_code >= 1} onClick={() => addButton('copy_code')}>Copiar código</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </CardHeader>
              <CardContent className="space-y-3">
                {state.buttons.length === 0 && <p className="text-sm text-muted-foreground">Nenhum botão adicionado.</p>}
                {state.buttons.map((b, i) => (
                  <div key={i} className="rounded border p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono uppercase text-muted-foreground">{BUTTON_KIND_LABEL[b.kind]}</span>
                      <div className="flex items-center gap-1">
                        <Button type="button" variant="ghost" size="icon" aria-label="Mover para cima" disabled={i === 0} onClick={() => moveButton(i, -1)}>
                          <ChevronUp className="w-4 h-4" />
                        </Button>
                        <Button type="button" variant="ghost" size="icon" aria-label="Mover para baixo" disabled={i === state.buttons.length - 1} onClick={() => moveButton(i, 1)}>
                          <ChevronDown className="w-4 h-4" />
                        </Button>
                        <Button type="button" variant="ghost" size="icon" aria-label="Remover botão" onClick={() => removeButton(i)}>
                          <X className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>

                    {(b.kind === 'quick_reply' || b.kind === 'url' || b.kind === 'phone_number') && (
                      <Input placeholder="Rótulo" maxLength={25} value={b.text} onChange={(e) => updateButton(i, { text: e.target.value })} />
                    )}

                    {b.kind === 'url' && (
                      <>
                        <Input
                          placeholder="https://exemplo.com/pagina"
                          maxLength={2000}
                          value={b.url || ''}
                          onChange={(e) => updateButton(i, { url: e.target.value })}
                        />
                        <p className="text-xs text-muted-foreground">termine com {'{{1}}'} para sufixo dinâmico</p>
                        {b.url?.includes('{{') && (
                          <Input
                            placeholder="URL completa de exemplo"
                            value={b.urlExample || ''}
                            onChange={(e) => updateButton(i, { urlExample: e.target.value })}
                          />
                        )}
                      </>
                    )}

                    {b.kind === 'phone_number' && (
                      <Input
                        placeholder="+5551999999999"
                        maxLength={20}
                        value={b.phoneNumber || ''}
                        onChange={(e) => updateButton(i, { phoneNumber: e.target.value })}
                      />
                    )}

                    {b.kind === 'copy_code' && (
                      <Input
                        placeholder="Código de exemplo"
                        maxLength={15}
                        value={b.copyCodeExample || ''}
                        onChange={(e) => updateButton(i, { copyCodeExample: e.target.value })}
                      />
                    )}
                  </div>
                ))}
                {groupingWarning && <p className="text-xs text-destructive">{groupingWarning}</p>}
              </CardContent>
            </Card>
          )}

          {!isAuth && state.category === 'MARKETING' && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-base">Carrossel de mídia</CardTitle>
                  <p className="text-xs text-muted-foreground mt-1">2 a 10 cards; todos os cards devem ter os mesmos componentes.</p>
                </div>
                <Switch checked={!!state.carousel} onCheckedChange={toggleCarousel} />
              </CardHeader>
              {state.carousel && (
                <CardContent className="space-y-4">
                  {needsMediaReupload && (
                    <Alert variant="destructive">
                      <AlertDescription>Reenvie o arquivo de mídia de exemplo antes de enviar.</AlertDescription>
                    </Alert>
                  )}
                  {state.carousel.map((card, i) => (
                    <div key={i} className="rounded border p-3 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">Card {i + 1}</span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Remover card ${i + 1}`}
                          disabled={state.carousel!.length <= 2}
                          onClick={() => removeCard(i)}
                        >
                          <X className="w-4 h-4" />
                        </Button>
                      </div>

                      <Select
                        value={card.headerFormat}
                        onValueChange={(v) => updateCard(i, { headerFormat: v as 'IMAGE' | 'VIDEO', file: null })}
                      >
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="IMAGE">Imagem</SelectItem>
                          <SelectItem value="VIDEO">Vídeo</SelectItem>
                        </SelectContent>
                      </Select>

                      {!card.file ? (
                        <Input
                          type="file"
                          accept={card.headerFormat === 'IMAGE' ? HEADER_FILE_ACCEPT.image : HEADER_FILE_ACCEPT.video}
                          onChange={(e) => handleCardFileChange(i, e)}
                        />
                      ) : (
                        <div className="flex items-center justify-between rounded border p-2 text-sm">
                          <span>{card.file.name} ({(card.file.size / 1024).toFixed(0)} KB)</span>
                          <Button type="button" variant="ghost" size="icon" aria-label="Remover mídia" onClick={() => updateCard(i, { file: null })}>
                            <X className="w-4 h-4" />
                          </Button>
                        </div>
                      )}

                      <div className="space-y-1">
                        {/* Card sem chips de variável nesta fase (fora de escopo, ver SUMMARY). */}
                        <Textarea
                          rows={2}
                          maxLength={160}
                          value={card.bodyText}
                          onChange={(e) => updateCard(i, { bodyText: e.target.value })}
                          placeholder="Corpo do card (opcional)"
                        />
                        <p className="text-xs text-muted-foreground text-right">{card.bodyText.length}/160</p>
                      </div>

                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <Label className={LABEL_CLASS}>Botões do card</Label>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button type="button" variant="outline" size="sm" disabled={card.buttons.length >= 2}>
                                <Plus className="w-3.5 h-3.5 mr-1.5" /> Adicionar
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onClick={() => addCardButton(i, 'quick_reply')}>Resposta rápida</DropdownMenuItem>
                              <DropdownMenuItem onClick={() => addCardButton(i, 'url')}>URL</DropdownMenuItem>
                              <DropdownMenuItem onClick={() => addCardButton(i, 'phone_number')}>Telefone</DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                        {card.buttons.map((b, bi) => (
                          <div key={bi} className="rounded border p-2 space-y-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-mono uppercase text-muted-foreground">{BUTTON_KIND_LABEL[b.kind]}</span>
                              <Button type="button" variant="ghost" size="icon" aria-label="Remover botão do card" onClick={() => removeCardButton(i, bi)}>
                                <X className="w-4 h-4" />
                              </Button>
                            </div>
                            <Input
                              placeholder="Rótulo"
                              maxLength={25}
                              value={b.text}
                              onChange={(e) => updateCardButton(i, bi, { text: e.target.value })}
                            />
                            {b.kind === 'url' && (
                              <Input
                                placeholder="https://exemplo.com"
                                value={b.url || ''}
                                onChange={(e) => updateCardButton(i, bi, { url: e.target.value })}
                              />
                            )}
                            {b.kind === 'phone_number' && (
                              <Input
                                placeholder="+5551999999999"
                                value={b.phoneNumber || ''}
                                onChange={(e) => updateCardButton(i, bi, { phoneNumber: e.target.value })}
                              />
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}

                  {carouselWarning && <p className="text-xs text-destructive">{carouselWarning}</p>}

                  <Button type="button" variant="outline" size="sm" disabled={state.carousel.length >= 10} onClick={addCard}>
                    <Plus className="w-3.5 h-3.5 mr-1.5" /> Adicionar card
                  </Button>
                </CardContent>
              )}
            </Card>
          )}
        </div>

        <div className="lg:sticky lg:top-4 h-fit">
          <BuilderPreview state={state} />
        </div>
      </div>

      {validationErrors.length > 0 && (
        <div className="mt-4 rounded border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive space-y-1">
          {validationErrors.map((e, i) => <p key={i}>{e}</p>)}
        </div>
      )}

      {providerError != null && (
        <Collapsible className="mt-4">
          <CollapsibleTrigger asChild>
            <Button type="button" variant="outline" size="sm">Detalhes do erro da Meta</Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <pre className="text-xs overflow-auto max-h-64 bg-muted rounded p-2 mt-2">
              {JSON.stringify(providerError, null, 2)}
            </pre>
          </CollapsibleContent>
        </Collapsible>
      )}

      <div className="flex items-center justify-end gap-2 mt-6 sticky bottom-0 bg-background/80 backdrop-blur py-3">
        <Button type="button" variant="outline" onClick={() => navigate(-1)}>
          Cancelar
        </Button>
        {!isEdit && (
          <Button type="button" variant="secondary" disabled={savingDraft || submitting} onClick={handleSaveDraft}>
            {savingDraft && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            Salvar rascunho
          </Button>
        )}
        <Button type="button" disabled={submitting || editGateBlocked} onClick={handleSubmit}>
          {submitting && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
          {uploadProgress || (isEdit ? 'Salvar edição' : 'Criar template')}
        </Button>
      </div>
    </AppLayout>
  );
}

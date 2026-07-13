import React, { useState, useRef, useCallback, useEffect, useImperativeHandle } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Send,
  Paperclip,
  Music,
  FileText,
  Image,
  Video,
  X,
  Bold,
  Italic,
  Strikethrough,
  Code,
  Lock,
  MessageCircle,
} from "lucide-react";
import { Message } from "@/hooks/useMessages";
import { useToast } from "@/hooks/use-toast";
import { useTypingPresence } from "@/hooks/useTypingPresence";
import { supabase } from '@/integrations/supabase/client';
import { useCannedResponses, interpolateCannedResponse } from '@/hooks/useCannedResponses';
import { ReplyPreview } from "./ReplyPreview";
import { EmojiPickerPortal } from "./EmojiPickerPortal";
import { TemplatePicker, type TemplateMediaPick } from "./TemplatePicker";
import { buildContactContext } from "@/lib/template-interpolation";
import { ScheduleMessageButton } from "./ScheduleMessageButton";
import { InteractiveMessageButton } from "./InteractiveMessageButton";
import { AudioRecorderBar } from "./AudioRecorderBar";
import { CannedResponseDropdown } from './CannedResponseDropdown';
import { compressMediaFile, formatBytes } from '@/lib/media-compressor';

export interface ChatInputHandle {
  setFileFromDrop: (file: File) => void;
}

// Constantes de limite de arquivo — modulo-level para nao gerar exhaustive-deps no useImperativeHandle
const MAX_FILES = 5;
// Limite global frontend pra evitar upload acidental gigante.
// Validacao fina por tipo (image 5MB, video 16MB, audio 16MB, document 100MB,
// sticker 500KB) acontece downstream via validateCloudMediaFile (cloud/gupshup)
// e META_SIZE_LIMITS_BYTES. 100MB permite document maximo Meta.
const MAX_FILE_SIZE = 100 * 1024 * 1024; // 100MB (cap absoluto frontend)

interface ChatInputProps {
  conversationId: string;
  conversationStatus: string;
  currentUserId?: string;
  contactId?: string;
  contactName?: string;
  contactData?: { name?: string; phone?: string; email?: string } | null;
  assigneeId?: string;
  replyingTo: Message | null;
  onCancelReply: () => void;
  onSendMessage: (body: string, file?: File, options?: { replyToId?: string; private?: boolean }) => Promise<void> | void;
  /** ECO-124: envia um template COM mídia pelo canal da conversa (valida tipo/tamanho). */
  onSendTemplateMedia?: (pick: TemplateMediaPick) => void;
  onScrollToBottom?: () => void;
  onReopenConversation: () => void;
  /** Fase 90.5: janela 24h Meta expirada — mensagem livre seria descartada pelo
   * provedor em silêncio (erro 131047). Bloqueia envio real; nota interna continua. */
  blockFreeSend?: boolean;
  /** Abre o picker de templates (caminho permitido com janela expirada). */
  onSelectTemplate?: () => void;
}

export const ChatInput = React.forwardRef<ChatInputHandle, ChatInputProps>(
  function ChatInput(
    {
      conversationId,
      conversationStatus,
      currentUserId,
      contactId,
      contactName,
      contactData,
      assigneeId,
      replyingTo,
      onCancelReply,
      onSendMessage,
      onSendTemplateMedia,
      onScrollToBottom,
      onReopenConversation,
      blockFreeSend = false,
      onSelectTemplate,
    },
    ref
  ) {
  // Uncontrolled textarea — zero re-renders per keystroke.
  // We read the value via ref only when needed (send, formatting).
  const messageInputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Draft debounce timer ref (70-04)
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const MAX_DRAFT_SIZE = 4000; // chars

  const [sending, setSending] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<Array<{ file: File; preview: string | null }>>([]);
  const [showFormattingToolbar, setShowFormattingToolbar] = useState(false);
  // Track whether input has content (for send button enabled state) without storing the text
  const [hasText, setHasText] = useState(false);
  // Internal note mode toggle
  const [isNoteMode, setIsNoteMode] = useState(false);
  const { toast } = useToast();

  // Fase 90.5: janela expirada bloqueia envio REAL; nota interna (não vai pro
  // lead) continua liberada — por isso o bloqueio depende do modo atual.
  const sendBlocked = blockFreeSend && !isNoteMode;

  // Canned responses state
  const [cannedFilter, setCannedFilter] = useState('');
  const [showCanned, setShowCanned] = useState(false);
  const [cannedActiveIndex, setCannedActiveIndex] = useState(0);
  const { responses: cannedResponses, isLoading: cannedLoading } = useCannedResponses(cannedFilter);

  // Expose setFileFromDrop to parent (ChatArea) for drag & drop injection
  useImperativeHandle(ref, () => ({
    setFileFromDrop: async (file: File) => {
      if (file.size > MAX_FILE_SIZE) {
        toast({
          title: "Arquivo muito grande",
          description: "O arquivo deve ter no maximo 100MB.",
          variant: "destructive",
        });
        return;
      }
      if (selectedFiles.length >= MAX_FILES) {
        toast({
          title: "Limite de arquivos",
          description: `Maximo de ${MAX_FILES} arquivos por envio.`,
          variant: "destructive",
        });
        return;
      }
      // Comprime imagem antes de adicionar (mirror WhatsApp app)
      let finalFile = file;
      try {
        const result = await compressMediaFile(file);
        if (result.wasCompressed && result.ratio < 0.9) {
          toast({
            title: 'Imagem otimizada',
            description: `${formatBytes(result.originalSize)} → ${formatBytes(result.compressedSize)} (${Math.round((1 - result.ratio) * 100)}% menor)`,
          });
        }
        finalFile = result.file;
      } catch (err) {
        console.warn('[ChatInput] drop compress error:', err);
      }
      const newItem = { file: finalFile, preview: null as string | null };
      setSelectedFiles((prev) => [...prev, newItem]);
      if (finalFile.type.startsWith('image/')) {
        const reader = new FileReader();
        reader.onload = (e) => {
          setSelectedFiles((prev) =>
            prev.map((item) =>
              item.file === finalFile ? { ...item, preview: e.target?.result as string } : item
            )
          );
        };
        reader.readAsDataURL(finalFile);
      }
    },
  }), [toast, selectedFiles.length]);

  // Restore or clear draft when switching conversations (70-04: draft persistente)
  useEffect(() => {
    // RV-008: cancelar timer debounce pendente antes de trocar de conversa,
    // evitando write tardio na chave da conversa anterior.
    if (draftTimerRef.current) {
      clearTimeout(draftTimerRef.current);
      draftTimerRef.current = null;
    }

    if (messageInputRef.current) {
      // Restaurar rascunho salvo (apenas texto principal, nao nota privada)
      const saved = conversationId
        ? localStorage.getItem(`inbox-draft-${conversationId}`) ?? ''
        : '';
      messageInputRef.current.value = saved;
      messageInputRef.current.style.height = 'auto';
      if (saved) {
        // Ajustar altura ao restaurar
        messageInputRef.current.style.height =
          Math.min(messageInputRef.current.scrollHeight, 120) + 'px';
      }
    }
    setHasText(!!conversationId && !!localStorage.getItem(`inbox-draft-${conversationId}`));
    setShowCanned(false);
    setIsNoteMode(false);
    setSelectedFiles([]);

    // RV-008: cleanup no unmount — cancelar timer pendente para evitar write pos-desmontagem.
    return () => {
      if (draftTimerRef.current) {
        clearTimeout(draftTimerRef.current);
        draftTimerRef.current = null;
      }
    };
  }, [conversationId]);

  // Typing presence isolated inside ChatInput
  const { signalTyping, stopTyping } = useTypingPresence({
    conversationId,
    currentUserId,
    currentUserName: currentUserId === assigneeId ? "Voce" : "Atendente",
  });

  const handleFileSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    if (files.length === 0) return;

    const remaining = MAX_FILES - selectedFiles.length;
    if (remaining <= 0) {
      toast({
        title: "Limite de arquivos",
        description: `Maximo de ${MAX_FILES} arquivos por envio.`,
        variant: "destructive",
      });
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const toAdd = files.slice(0, remaining);
    const oversized = toAdd.filter((f) => f.size > MAX_FILE_SIZE);
    if (oversized.length > 0) {
      toast({
        title: "Arquivo muito grande",
        description: `Cada arquivo deve ter no maximo 100MB. ${oversized.length} arquivo(s) removido(s).`,
        variant: "destructive",
      });
    }

    const valid = toAdd.filter((f) => f.size <= MAX_FILE_SIZE);

    // Compress images client-side antes de adicionar (mirror WhatsApp app behavior).
    // Video/audio/document: no-op, passa direto. Compressao roda em Web Worker → UI nao trava.
    const compressed: File[] = [];
    for (const file of valid) {
      try {
        const result = await compressMediaFile(file);
        if (result.wasCompressed && result.ratio < 0.9) {
          toast({
            title: 'Imagem otimizada',
            description: `${file.name}: ${formatBytes(result.originalSize)} → ${formatBytes(result.compressedSize)} (${Math.round((1 - result.ratio) * 100)}% menor)`,
          });
        }
        compressed.push(result.file);
      } catch (err) {
        console.warn('[ChatInput] compress error, using original:', err);
        compressed.push(file);
      }
    }

    // Generate previews for images (usa file final pos-compress)
    compressed.forEach((file) => {
      if (file.type.startsWith('image/')) {
        const reader = new FileReader();
        reader.onload = (e) => {
          setSelectedFiles((prev) =>
            prev.map((item) =>
              item.file === file ? { ...item, preview: e.target?.result as string } : item
            )
          );
        };
        reader.readAsDataURL(file);
      }
    });

    setSelectedFiles((prev) => [
      ...prev,
      ...compressed.map((file) => ({ file, preview: null as string | null })),
    ]);

    // Reset input for re-selection
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const removeFile = useCallback((index: number) => {
    setSelectedFiles((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const removeAllFiles = useCallback(() => {
    setSelectedFiles([]);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, []);

  const handleSendMessage = useCallback(async () => {
    // Fase 90.5: fora da janela 24h a Meta descarta mensagem livre em silêncio
    // (131047) — melhor recusar aqui e apontar o caminho certo (template).
    if (sendBlocked) {
      toast({
        title: 'Janela de 24h expirada',
        description: 'Mensagem comum não chega ao cliente. Envie um template aprovado ou use uma nota interna.',
        variant: 'destructive',
      });
      onSelectTemplate?.();
      return;
    }
    const text = messageInputRef.current?.value?.trim() || "";
    if (!text && selectedFiles.length === 0) return;
    if (sending) return;

    setSending(true);
    try {
      if (selectedFiles.length === 0) {
        // Text only
        await onSendMessage(text, undefined, {
          replyToId: replyingTo?.id,
          private: isNoteMode,
        });
      } else if (selectedFiles.length === 1) {
        // Single file with text as caption
        await onSendMessage(text, selectedFiles[0].file, {
          replyToId: replyingTo?.id,
          private: isNoteMode,
        });
      } else {
        // Multi-file: first file gets the text as caption, rest sent without text
        for (let i = 0; i < selectedFiles.length; i++) {
          const caption = i === 0 ? text : '';
          await onSendMessage(caption, selectedFiles[i].file, {
            replyToId: i === 0 ? replyingTo?.id : undefined,
            private: isNoteMode,
          });
        }
      }

      // Clear textarea via DOM (uncontrolled)
      if (messageInputRef.current) {
        messageInputRef.current.value = "";
        messageInputRef.current.style.height = 'auto';
      }
      setHasText(false);
      setShowCanned(false);
      setSelectedFiles([]);
      // Limpar draft apos envio bem-sucedido (70-04)
      if (conversationId) {
        if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
        localStorage.removeItem(`inbox-draft-${conversationId}`);
      }
      if (fileInputRef.current) fileInputRef.current.value = '';
      onCancelReply();
      stopTyping();

      // Scroll to bottom after sending
      setTimeout(() => {
        requestAnimationFrame(() => {
          onScrollToBottom?.();
        });
      }, 100);
    } catch (error) {
      toast({
        title: "Erro ao enviar mensagem",
        description: "Ocorreu um erro ao enviar a mensagem. Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setSending(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedFiles, sending, replyingTo?.id, isNoteMode, sendBlocked, onSelectTemplate, onSendMessage, onCancelReply, stopTyping, onScrollToBottom, toast]);

  // Canned response selection
  const handleSelectCanned = useCallback((response: { id: string; name: string; content: string }) => {
    const input = messageInputRef.current;
    if (!input) return;

    const val = input.value;
    const cursorPos = input.selectionStart || val.length;
    const textBeforeCursor = val.substring(0, cursorPos);
    // Find the `/` trigger position
    const slashMatch = textBeforeCursor.match(/(^|\s)\/[\w\u00C0-\u024F]*$/);
    if (slashMatch) {
      const slashStart = textBeforeCursor.lastIndexOf('/');
      const interpolated = interpolateCannedResponse(response.content, contactData || null);
      const before = val.substring(0, slashStart);
      const after = val.substring(cursorPos);
      input.value = before + interpolated + after;
      input.style.height = 'auto';
      input.style.height = Math.min(input.scrollHeight, 120) + 'px';
      setHasText(input.value.length > 0);
    }
    setShowCanned(false);
    input.focus();

    // Increment usage_count (fire-and-forget). BUG: .catch() não existe no builder do Supabase
    // (PostgrestFilterBuilder é thenable mas sem .catch) — chamava TypeError e o RPC nem
    // executava. .then(undefined, onError) dispara a query e trata o erro corretamente.
    supabase.rpc('increment_template_usage', { p_template_id: response.id }).then(undefined, () => {});
  }, [contactData]);

  // Fase 75-04: inserir um message template (já interpolado) na posição do cursor.
  // Só insere texto — NÃO envia (REGRA DE OURO).
  const handleInsertTemplate = useCallback((text: string) => {
    const input = messageInputRef.current;
    if (!input) return;
    const val = input.value;
    const pos = input.selectionStart ?? val.length;
    input.value = val.slice(0, pos) + text + val.slice(pos);
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 120) + 'px';
    setHasText(input.value.length > 0);
    input.focus();
  }, []);

  // WhatsApp-style text formatting — reads/writes via ref (no re-render)
  const applyFormatting = useCallback((formatChar: string) => {
    const input = messageInputRef.current;
    if (!input) return;

    const currentText = input.value;
    const start = input.selectionStart || 0;
    const end = input.selectionEnd || 0;
    const selectedText = currentText.substring(start, end);

    if (selectedText) {
      const formattedText = `${formatChar}${selectedText}${formatChar}`;
      input.value = currentText.substring(0, start) + formattedText + currentText.substring(end);
      setTimeout(() => {
        input.focus();
        input.setSelectionRange(start + formatChar.length, end + formatChar.length);
      }, 0);
    } else {
      const formattedText = `${formatChar}${formatChar}`;
      input.value = currentText.substring(0, start) + formattedText + currentText.substring(end);
      setTimeout(() => {
        input.focus();
        input.setSelectionRange(start + formatChar.length, start + formatChar.length);
      }, 0);
    }
    setHasText(input.value.length > 0);
  }, []);

  const handlePaste = useCallback((e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        e.preventDefault();
        const blob = item.getAsFile();
        if (!blob) return;

        if (selectedFiles.length >= MAX_FILES) {
          toast({
            title: "Limite de arquivos",
            description: `Maximo de ${MAX_FILES} arquivos por envio.`,
            variant: "destructive",
          });
          return;
        }

        // Criar File com nome legivel
        const ext = item.type.split('/')[1] || 'png';
        const fileName = `clipboard-${Date.now()}.${ext}`;
        const file = new File([blob], fileName, { type: item.type });

        // Validar tamanho (mesmo limite global frontend: 100MB)
        if (file.size > MAX_FILE_SIZE) {
          toast({
            title: "Arquivo muito grande",
            description: "O arquivo deve ter no maximo 100MB.",
            variant: "destructive",
          });
          return;
        }

        // Add to selectedFiles array
        setSelectedFiles((prev) => [...prev, { file, preview: null }]);

        // Gerar preview (imagem sempre tem preview)
        const reader = new FileReader();
        reader.onload = (ev) => {
          setSelectedFiles((prev) =>
            prev.map((item) =>
              item.file === file ? { ...item, preview: ev.target?.result as string } : item
            )
          );
        };
        reader.readAsDataURL(file);
        return; // processar apenas a primeira imagem
      }
    }
    // Se nao e imagem, deixar o paste default acontecer (texto)
  }, [toast, selectedFiles.length]);

  const handleBold = useCallback(() => applyFormatting('*'), [applyFormatting]);
  const handleItalic = useCallback(() => applyFormatting('_'), [applyFormatting]);
  const handleStrikethrough = useCallback(() => applyFormatting('~'), [applyFormatting]);
  const handleMonospace = useCallback(() => applyFormatting('```'), [applyFormatting]);

  const isClosed = conversationStatus === 'closed';

  return (
    <div className="p-4 border-t border-border/60 bg-card/40">
      {/* Reply preview */}
      {replyingTo && (
        <ReplyPreview
          replyingTo={replyingTo}
          senderName={contactName}
          onCancel={onCancelReply}
        />
      )}

      {/* File preview (multi-file) */}
      {selectedFiles.length > 0 && (
        <div className="mb-3 space-y-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs text-muted-foreground">
              {selectedFiles.length} arquivo{selectedFiles.length > 1 ? 's' : ''} selecionado{selectedFiles.length > 1 ? 's' : ''}
              {selectedFiles.length >= MAX_FILES && ' (limite atingido)'}
            </span>
            {selectedFiles.length > 1 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={removeAllFiles}
                className="h-6 text-xs text-muted-foreground hover:text-destructive"
              >
                remover todos
              </Button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {selectedFiles.map((item, idx) => (
              <div key={idx} className="relative group p-2 bg-accent/50 rounded-lg border border-border flex items-center gap-2 max-w-[200px]">
                {item.preview ? (
                  <img src={item.preview} alt={`Preview ${item.file.name}`} className="w-10 h-10 object-cover rounded" />
                ) : (
                  <div className="w-10 h-10 bg-muted rounded flex items-center justify-center">
                    {item.file.type.startsWith('image/') && <Image className="w-5 h-5" />}
                    {item.file.type.startsWith('video/') && <Video className="w-5 h-5" />}
                    {item.file.type.startsWith('audio/') && <Music className="w-5 h-5" />}
                    {!item.file.type.startsWith('image/') && !item.file.type.startsWith('video/') && !item.file.type.startsWith('audio/') && <FileText className="w-5 h-5" />}
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium truncate">{item.file.name}</p>
                  <p className="text-[10px] text-muted-foreground font-mono tabular-nums">
                    {(item.file.size / 1024 / 1024).toFixed(1)} MB
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => removeFile(idx)}
                  className="h-6 w-6 p-0 opacity-0 group-hover:opacity-100 transition-opacity absolute -top-1 -right-1 bg-destructive text-destructive-foreground rounded-full"
                  aria-label={`Remover ${item.file.name}`}
                >
                  <X className="w-3 h-3" />
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      <AudioRecorderBar
        onSendAudio={async (audioFile) => {
          setSending(true);
          try { await onSendMessage("", audioFile); }
          catch { toast({ title: "Erro ao enviar áudio", description: "Tente novamente.", variant: "destructive" }); }
          finally { setSending(false); }
        }}
        disabled={isClosed || sending || blockFreeSend}
      >
        {({ micButton, recordingBar, audioPreview, isRecording, hasAudio }) => (
          <>
            {recordingBar}
            {audioPreview}

            {/* Internal note mode indicator */}
            {isNoteMode && (
              <div className="mb-2 px-3 py-1.5 bg-amber-100/20 border border-amber-300/40 rounded-md flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 text-amber-500" />
                <span className="text-xs text-amber-600 dark:text-amber-400">
                  nota interna — visivel apenas para membros da equipe
                </span>
              </div>
            )}

            {/* Fase 90.5+: janela 24h expirada — composer de mensagem livre bloqueado.
                Caminhos permitidos: template (banner acima) ou nota interna (botão). */}
            {sendBlocked && (
              <div className="mb-2 px-3 py-2 bg-muted/60 border border-border rounded-md flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 min-w-0">
                  <Lock className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                  <span className="text-xs text-muted-foreground">
                    Fora da janela de 24h, mensagem comum não chega ao cliente. Envie um template aprovado ou registre uma nota interna.
                  </span>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs shrink-0 border-amber-400 text-amber-600 hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-950/40"
                  onClick={() => setIsNoteMode(true)}
                >
                  <Lock className="w-3 h-3 mr-1" /> Nota interna
                </Button>
              </div>
            )}

            {/* Formatting toolbar */}
            {showFormattingToolbar && (
              <div className="mb-2 p-2 bg-muted/50 rounded-lg border border-border flex items-center gap-2">
                <Button variant="ghost" size="sm" onClick={handleBold} className="h-8 w-8 p-0" title="Negrito (Ctrl+B)">
                  <Bold className="w-4 h-4" />
                </Button>
                <Button variant="ghost" size="sm" onClick={handleItalic} className="h-8 w-8 p-0" title="Itálico (Ctrl+I)">
                  <Italic className="w-4 h-4" />
                </Button>
                <Button variant="ghost" size="sm" onClick={handleStrikethrough} className="h-8 w-8 p-0" title="Tachado (Ctrl+Shift+X)">
                  <Strikethrough className="w-4 h-4" />
                </Button>
                <Button variant="ghost" size="sm" onClick={handleMonospace} className="h-8 w-8 p-0" title="Monoespaçado">
                  <Code className="w-4 h-4" />
                </Button>
                <div className="flex-1" />
                <div className="text-xs text-muted-foreground">
                  *negrito* _itálico_ ~tachado~ ```código```
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileSelect}
                accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.txt"
                className="hidden"
                multiple
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                disabled={isClosed || sending || isRecording || sendBlocked}
                aria-label={`Anexar arquivo (máx. ${MAX_FILE_SIZE / 1024 / 1024}MB)`}
                title={`Anexar arquivo (máx. ${MAX_FILE_SIZE / 1024 / 1024}MB)`}
              >
                <Paperclip className="w-4 h-4" />
              </Button>
              {/* Fase 75-04: inserir message template interpolado (não envia) */}
              <TemplatePicker
                onInsert={handleInsertTemplate}
                onPickMedia={onSendTemplateMedia}
                context={buildContactContext(contactData)}
                disabled={isClosed || sending || isRecording}
              />
              {/* Fase 76-05: agendar mensagem (cria registro pending, não envia) */}
              <ScheduleMessageButton
                conversationId={conversationId}
                contactId={contactId}
                disabled={isClosed || sending || isRecording || sendBlocked}
              />
              <InteractiveMessageButton conversationId={conversationId} phone={contactData?.phone} disabled={isClosed || sending || isRecording || sendBlocked} />
              {micButton}
              <EmojiPickerPortal
                onSelectEmoji={(emoji) => {
                  if (messageInputRef.current) {
                    const pos = messageInputRef.current.selectionStart || messageInputRef.current.value.length;
                    const val = messageInputRef.current.value;
                    messageInputRef.current.value = val.slice(0, pos) + emoji + val.slice(pos);
                    messageInputRef.current.focus();
                    setHasText(true);
                  }
                }}
                disabled={isClosed || sending || sendBlocked}
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowFormattingToolbar(!showFormattingToolbar)}
                disabled={isClosed || sending || sendBlocked}
                className={showFormattingToolbar ? "bg-accent" : ""}
                aria-label="Formatacao de texto"
                aria-expanded={showFormattingToolbar}
                title="Formatacao de texto"
              >
                <Bold className="w-4 h-4" />
              </Button>
              <Button
                variant={isNoteMode ? "default" : "outline"}
                size="sm"
                onClick={() => setIsNoteMode((prev) => !prev)}
                disabled={isClosed || sending}
                className={isNoteMode ? "bg-amber-500 hover:bg-amber-600 text-white border-amber-500" : ""}
                aria-label={isNoteMode ? "modo nota interna (clique para voltar a resposta)" : "mudar para nota interna"}
                title={isNoteMode ? "nota interna ativa" : "nota interna"}
              >
                {isNoteMode ? <Lock className="w-4 h-4" /> : <MessageCircle className="w-4 h-4" />}
              </Button>
              <div className="flex-1 relative flex items-end min-w-0">
                <CannedResponseDropdown
                  responses={cannedResponses}
                  isLoading={cannedLoading}
                  activeIndex={cannedActiveIndex}
                  onSelect={handleSelectCanned}
                  visible={showCanned}
                />
                <textarea
                  ref={messageInputRef}
                  data-testid="chat-composer"
                  placeholder={
                    hasAudio ? "Audio pronto para envio" :
                    isNoteMode ? "escreva uma nota interna (visivel apenas para a equipe)..." :
                    sendBlocked ? "janela de 24h expirada — envie um template aprovado ou mude para nota interna 🔒" :
                    selectedFiles.length > 0 ? "adicione uma legenda (opcional)..." :
                    "digite sua mensagem..."
                  }
                  defaultValue=""
                  onChange={(e) => {
                    // Auto-resize (direct DOM, no state)
                    const el = e.target;
                    el.style.height = 'auto';
                    el.style.height = Math.min(el.scrollHeight, 120) + 'px';
                    // Track has-text for send button (lightweight boolean toggle)
                    const has = el.value.length > 0;
                    if (has !== hasText) setHasText(has);
                    // Typing presence
                    if (has) signalTyping();
                    // Canned response detection
                    const val = el.value;
                    const cursorPos = el.selectionStart || val.length;
                    const textBeforeCursor = val.substring(0, cursorPos);
                    const slashMatch = textBeforeCursor.match(/(^|\s)\/([\w\u00C0-\u024F]*)$/);
                    if (slashMatch) {
                      setCannedFilter(slashMatch[2]);
                      setShowCanned(true);
                      setCannedActiveIndex(0);
                    } else {
                      setShowCanned(false);
                    }
                    // Draft persistente por conversa (70-04) \u2014 debounce 300ms, apenas texto principal
                    if (!isNoteMode && conversationId) {
                      if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
                      draftTimerRef.current = setTimeout(() => {
                        const text = el.value;
                        if (text && text.length <= MAX_DRAFT_SIZE) {
                          localStorage.setItem(`inbox-draft-${conversationId}`, text);
                        } else {
                          localStorage.removeItem(`inbox-draft-${conversationId}`);
                        }
                      }, 300);
                    }
                  }}
                  onPaste={handlePaste}
                  onKeyDown={(e) => {
                    // Canned response keyboard nav
                    if (showCanned) {
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setCannedActiveIndex((prev) => Math.min(prev + 1, cannedResponses.length - 1));
                        return;
                      }
                      if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setCannedActiveIndex((prev) => Math.max(prev - 1, 0));
                        return;
                      }
                      if (e.key === 'Enter' && cannedResponses.length > 0) {
                        e.preventDefault();
                        handleSelectCanned(cannedResponses[cannedActiveIndex]);
                        return;
                      }
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        setShowCanned(false);
                        return;
                      }
                    }
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendMessage();
                    }
                    if (e.ctrlKey || e.metaKey) {
                      if (e.key === 'b') { e.preventDefault(); handleBold(); }
                      if (e.key === 'i') { e.preventDefault(); handleItalic(); }
                    }
                  }}
                  rows={1}
                  className={`flex-1 resize-none rounded-md border ${isNoteMode ? 'border-amber-400 bg-amber-50/10' : 'border-input bg-background/60'} px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 pr-12 min-h-[36px] max-h-[120px] transition-colors`}
                  disabled={isClosed || sending || isRecording || hasAudio || sendBlocked}
                  readOnly={hasAudio}
                />
                <Button
                  size="sm"
                  onClick={handleSendMessage}
                  className="absolute right-1 bottom-1 hover:shadow-primary transition-all"
                  disabled={(!hasText && selectedFiles.length === 0 && !hasAudio) || isClosed || sending || isRecording || sendBlocked}
                  aria-label={sendBlocked ? "Envio bloqueado: janela de 24h expirada" : "Enviar mensagem"}
                  title={sendBlocked ? "Janela de 24h expirada — use um template" : "Enviar mensagem (Enter)"}
                >
                  <Send className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </>
        )}
      </AudioRecorderBar>

      {isClosed && (
        <div className="flex items-center gap-4 mt-2">
          <Badge variant="secondary" className="text-xs">
            Conversa fechada
          </Badge>
          <Button variant="outline" size="sm" onClick={onReopenConversation}>
            Reabrir Conversa
          </Button>
        </div>
      )}
    </div>
  );
  }
);

/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect, useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { AppLayout } from "@/components/layout/AppLayout";
import { useConversations, Conversation } from "@/hooks/useConversations";
import { useMessages } from "@/hooks/useMessages";
import { useChannels } from "@/hooks/useChannels";
import { useMembers } from "@/hooks/useMembers";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganizationContext } from "@/contexts/OrganizationContext";
import { useIsMobile } from "@/hooks/use-mobile";
import type { InboxTab } from "@/components/inbox/ConversationTabs";
import { Button } from "@/components/ui/button";
import { MessageSquare } from "lucide-react";
import { cn } from "@/lib/utils";

import { ConversationList } from "@/components/inbox/ConversationList";
import { useConversationSlaConfig } from "@/hooks/useConversationSlaConfig";
import { ChatArea } from "@/components/inbox/ChatArea";
import { BulkAssignBar } from "@/components/inbox/BulkAssignBar";
import { usePermissions } from "@/hooks/usePermissions";
import { UazApiErrorDialog } from "@/components/channels/UazApiErrorDialog";
import { ConversationFilter, ConversationSort } from "@/components/inbox/UnifiedFilters";
import { ConnectionBanner } from "@/components/inbox/ConnectionBanner";
import { useRealtimeConnection } from "@/hooks/useRealtimeConnection";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { uazApiService } from "@/services/uazApiService";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useMessageActions } from "@/hooks/useMessageActions";
import { ForwardDialog } from "@/components/inbox/ForwardDialog";
import { EditMessageDialog } from "@/components/inbox/EditMessageDialog";
import { WhatsAppCloudTemplatePicker } from "@/components/inbox/WhatsAppCloudTemplatePicker";
import { GupshupTemplatePicker } from "@/components/inbox/GupshupTemplatePicker";
import { KeyboardShortcutsDialog } from "@/components/inbox/KeyboardShortcutsDialog";
import { useKeyboardShortcuts, ShortcutDefinition } from "@/hooks/useKeyboardShortcuts";
import type { Message } from "@/hooks/useMessages";
import { useLinkPreview } from "@/hooks/useLinkPreview";
import { validateFileUpload, INBOX_FILE_OPTIONS } from '@/lib/file-validation';
import { useUndoableAction } from '@/hooks/useUndoableAction';
import { useQueryClient } from '@tanstack/react-query';
import { validateCloudMediaFile, inferCloudMediaType } from '@/lib/whatsapp-cloud-validation';
import {
  validateTemplateMediaForChannel,
  channelSupportsCaption,
  extractMediaFilesPath,
  type TemplateMediaType,
} from '@/lib/channel-media-capabilities';
import type { TemplateMediaPick } from '@/components/inbox/TemplatePicker';

interface ErrorData {
  error: string;
  phone?: string;
  processed_phone?: string;
  chatId?: string;
  attempts?: Array<{
    description: string;
    status?: number;
    statusText?: string;
    data?: unknown;
    error?: string;
  }>;
  suggestions?: string[];
}

export default function Inbox() {
  useDocumentTitle('Inbox');
  const { user } = useAuth();
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;
  const { effectiveConfig: slaConfig } = useConversationSlaConfig();
  // Fase 68-03 GESTAO-18: SLA desabilitado = sem badges
  const slaThresholds = slaConfig.enabled
    ? {
        warningMinutes: slaConfig.first_response_warning_minutes,
        breachMinutes: slaConfig.first_response_breach_minutes,
      }
    : null;
  const isMobile = useIsMobile();
  const { status: connectionStatus } = useRealtimeConnection();

  // Subscrever a eventos de "WhatsApp disconnected" do UazAPI service.
  // Quando uma instancia cai, o service detecta no primeiro erro 503 e emite 1 evento.
  // Mostramos toast com link para a pagina de Channels para o admin reconectar.
  useEffect(() => {
    const unsubscribe = uazApiService.onDisconnect(({ channelId, instanceName }) => {
      toast({
        title: "WhatsApp desconectado",
        description: `A instância "${instanceName || channelId.slice(0, 8)}" está offline. Reconecte na página de Canais.`,
        variant: "destructive",
        duration: 10000,
        action: (
          <Link
            to="/app/channels"
            className="inline-flex items-center rounded-md bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent transition-colors"
          >
            Abrir Canais
          </Link>
        ),
      });
    });
    return unsubscribe;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  
  // HOAA-30: aba ativa do inbox (Minhas / Fila / Todas)
  const [activeTab, setActiveTab] = useState<InboxTab>(() => {
    const saved = localStorage.getItem('conversation-active-tab');
    // Migrar valores legados das abas antigas
    if (saved === 'my-assigned') return 'mine';
    if (saved === 'unassigned') return 'queue';
    if (saved === 'all') return 'all';
    return (saved as InboxTab) || 'all';
  });

  // Fase 70-03: aba mapeia para filtros do RPC (RV-003)
  // mine  -> p_assignee='me'        (list_conversations_page filtra no banco)
  // queue -> p_assignee='unassigned'
  // all   -> p_assignee=undefined   (sem filtro — todas)
  // waiting -> p_waiting=true       (aba Aguardando, ordena por waiting_since)
  // filterByTab client-side continua como defesa/ordenacao secundaria, nao filtro primario
  const handleTabChange = (tab: InboxTab) => {
    setActiveTab(tab);
    localStorage.setItem('conversation-active-tab', tab);
    setFilters((prev) => ({
      ...prev,
      waiting: tab === 'waiting' ? true : undefined,
      assignee: tab === 'mine' ? 'me' : tab === 'queue' ? 'unassigned' : prev.assignee === 'me' || prev.assignee === 'unassigned' ? 'all' : prev.assignee,
    }));
  };

  // HOAA-30: verificar se a org tem IA configurada (ao menos 1 config ativa)
  const { data: aiConfigCount = 0 } = useQuery({
    queryKey: ['ai-config-count', orgId],
    enabled: !!orgId,
    staleTime: 5 * 60_000, // 5 minutos — nao muda com frequencia
    queryFn: async () => {
      const { count } = await supabase
        .from('ai_configurations_crmecoup')
        .select('*', { count: 'exact', head: true })
        .eq('org_id', orgId!)
        .eq('is_active', true);
      return count || 0;
    },
  });
  const orgHasAi = aiConfigCount > 0;

  // HOAA-30: selecao multipla para bulk assign (apenas admin/owner)
  const { isAdmin } = usePermissions();
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleClearSelection = () => {
    setSelectedIds([]);
    setSelectionMode(false);
  };

  // Bulk action handlers (70-04)
  const { run: runUndoable } = useUndoableAction();
  const queryClientForBulk = useQueryClient();

  const handleBulkClose = async (ids: string[]) => {
    const now = new Date().toISOString();
    const { error: err } = await supabase
      .from('conversations_crmecoup')
      .update({ status: 'closed', updated_at: now })
      .in('id', ids);
    if (err) throw err;
    queryClientForBulk.invalidateQueries({ queryKey: ['conversations'] });
  };

  const handleBulkMarkRead = async (ids: string[]) => {
    // RV-004: chamar RPC mark_conversation_read por conversa para zerar
    // unread_count per-user (last_read_at) — .update({is_read:true}) direto
    // nao atualizava conversation_reads_crmecoup e o badge ficava com numero antigo.
    await Promise.all(
      ids.map((id) => (supabase.rpc as any)('mark_conversation_read', { p_conversation_id: id }))
    );
    queryClientForBulk.invalidateQueries({ queryKey: ['conversations'] });
    queryClientForBulk.invalidateQueries({ queryKey: ['conversation-counts'] });
  };

  const handleBulkMarkUnread = async (ids: string[]) => {
    // RV-004: marcar nao-lida com unread_count=1 para manter badge coerente.
    // Nao existe RPC de "marcar nao-lida" per-user; setamos is_read=false e
    // unread_count=GREATEST(unread_count, 1) diretamente (sem sobrescrever contagem maior).
    const { error: err } = await supabase.rpc('bulk_mark_unread' as never, { p_ids: ids } as never).then((r) => r, () => ({ error: null }));
    if (err) {
      // Fallback: update direto se nao existir RPC bulk
      await supabase
        .from('conversations_crmecoup')
        .update({ is_read: false } as never)
        .in('id', ids);
    }
    queryClientForBulk.invalidateQueries({ queryKey: ['conversations'] });
    queryClientForBulk.invalidateQueries({ queryKey: ['conversation-counts'] });
  };

  const handleBulkAddTag = async (ids: string[], tagId: string) => {
    // For each conversation we need the contact_id to insert into contact_tags_crmecoup
    const { data: convRows, error: convErr } = await supabase
      .from('conversations_crmecoup')
      .select('contact_id, org_id')
      .in('id', ids);
    if (convErr) throw convErr;

    const uniqueContacts = Array.from(
      new Map((convRows ?? []).map((r: { contact_id: string; org_id: string }) => [r.contact_id, r])).values()
    );
    const inserts = uniqueContacts.map((r: { contact_id: string; org_id: string }) => ({
      contact_id: r.contact_id,
      tag_id: tagId,
      org_id: r.org_id,
    }));

    const { error: tagErr } = await supabase
      .from('contact_tags_crmecoup')
      .upsert(inserts, { onConflict: 'contact_id,tag_id', ignoreDuplicates: true });
    if (tagErr) throw tagErr;
  };

  const handleBulkDelete = (ids: string[]) => {
    // Otimisticamente ocultar do cache
    const previousData = queryClientForBulk.getQueryData<unknown[]>(['conversations']) ?? [];

    queryClientForBulk.setQueryData<{ id: string }[]>(['conversations'], (old) =>
      old ? old.filter((c) => !ids.includes(c.id)) : old
    );

    runUndoable({
      message: `${ids.length} conversa${ids.length > 1 ? 's' : ''} excluida${ids.length > 1 ? 's' : ''}`,
      onUndo: () => {
        // Restaurar cache otimista
        queryClientForBulk.setQueryData(['conversations'], previousData);
      },
      commit: async () => {
        const now = new Date().toISOString();
        const { error: err } = await supabase
          .from('conversations_crmecoup')
          .update({ deleted_at: now, updated_at: now })
          .in('id', ids);
        if (err) throw err;
        queryClientForBulk.invalidateQueries({ queryKey: ['conversations'] });
      },
      onCommitError: () => {
        // Restaurar em caso de erro no commit
        queryClientForBulk.setQueryData(['conversations'], previousData);
        queryClientForBulk.invalidateQueries({ queryKey: ['conversations'] });
      },
    });
  };

  // Filters and sorting state
  const [filters, setFilters] = useState<ConversationFilter>({
    status: 'all',
    assignee: 'all',
    channel: 'all',
    readStatus: 'all'
  });
  const [sort, setSort] = useState<ConversationSort>({
    field: 'last_message_at',
    direction: 'desc'
  });
  
  const {
    conversations,
    loading: conversationsLoading,
    conversationCounts,
    // Fase 70-03: paginação server-side (GAP-FIX: agora usado pelo render)
    pagedConversations,
    loadMore: loadMoreConversations,
    hasMore: hasMoreConversations,
    loadingMore: loadingMoreConversations,
    assignConversation,
    unassignConversation,
    closeConversation,
    reopenConversation,
    deleteConversation,
    markAsRead,
    markAsUnread,
    fetchConversations,
    getConversationById
  } = useConversations(filters, sort);
  
  const { channels } = useChannels();
  const { members } = useMembers();
  const { toast } = useToast();
  
  const [selectedConversation, setSelectedConversation] = useState<Conversation | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  // throttle do refetch-by-id da conversa selecionada fora do filtro (re-sync realtime).
  const selectedRefetchAtRef = useRef<number>(0);
  const [searchTerm, setSearchTerm] = useState("");
  const [errorDialogOpen, setErrorDialogOpen] = useState(false);
  const [errorData, setErrorData] = useState<ErrorData | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [conversationToDelete, setConversationToDelete] = useState<string | null>(null);
  const [dealDeleteDialogOpen, setDealDeleteDialogOpen] = useState(false);
  const [conversationWithDeal, setConversationWithDeal] = useState<{
    conversationId: string;
    dealId: string;
    dealTitle: string;
  } | null>(null);
  const [forceShowProfile, setForceShowProfile] = useState(false);
  const [showShortcutsDialog, setShowShortcutsDialog] = useState(false);
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  const [gupshupPickerOpen, setGupshupPickerOpen] = useState(false);
  const searchToggleRef = useRef<(() => void) | null>(null);

  const {
    messages,
    loading: messagesLoading,
    loadingMore,
    hasMore,
    loadMoreMessages,
    sendMessage
  } = useMessages(selectedConversation?.id);

  // Fase 12: link preview unfurl
  const { triggerUnfurl } = useLinkPreview();
  const prevMsgCountForUnfurlRef = useRef(0);
  useEffect(() => {
    if (messages.length > prevMsgCountForUnfurlRef.current) {
      const newMessages = messages.slice(prevMsgCountForUnfurlRef.current);
      for (const msg of newMessages) {
        if (msg.body && !msg.link_preview) {
          triggerUnfurl(msg.id, msg.body);
        }
      }
    }
    prevMsgCountForUnfurlRef.current = messages.length;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages.length, triggerUnfurl]);

  // Fase 5: acoes de mensagem (react / edit / delete / forward)
  const messageActions = useMessageActions({
    channelId: selectedConversation?.channel_id ?? undefined,
    channelType: selectedConversation?.channels_crmecoup?.type,
  });

  // Keyboard shortcuts
  const shortcuts = useMemo<ShortcutDefinition[]>(() => [
    {
      key: 'f',
      ctrl: true,
      description: 'Buscar na conversa',
      category: 'Chat',
      handler: () => searchToggleRef.current?.(),
      global: true,
    },
    {
      key: '/',
      ctrl: true,
      description: 'Abrir atalhos de teclado',
      category: 'Geral',
      handler: () => setShowShortcutsDialog((prev) => !prev),
      global: true,
    },
    {
      key: 'ArrowUp',
      alt: true,
      description: 'Conversa anterior',
      category: 'Navegação',
      handler: () => {
        if (!selectedConversation || conversations.length === 0) return;
        const currentIdx = conversations.findIndex((c: { id: string }) => c.id === selectedConversation.id);
        if (currentIdx > 0) {
          setSelectedConversation(conversations[currentIdx - 1]);
        }
      },
      global: false,
    },
    {
      key: 'ArrowDown',
      alt: true,
      description: 'Próxima conversa',
      category: 'Navegação',
      handler: () => {
        if (!selectedConversation || conversations.length === 0) return;
        const currentIdx = conversations.findIndex((c: { id: string }) => c.id === selectedConversation.id);
        if (currentIdx < conversations.length - 1) {
          setSelectedConversation(conversations[currentIdx + 1]);
        }
      },
      global: false,
    },
  ], [selectedConversation, conversations]);

  useKeyboardShortcuts(shortcuts);

  const [forwardingMessage, setForwardingMessage] = useState<Message | null>(null);
  const [editingMessage, setEditingMessage] = useState<Message | null>(null);
  const [emojiPickerMessage, setEmojiPickerMessage] = useState<Message | null>(null);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [deletingMessage, setDeletingMessage] = useState<Message | null>(null);

  // Seleção da conversa a partir de ?conversation=<id>.
  // Reativo via useSearchParams: além do reload completo de "iniciar conversa", também
  // abre o chat em navegação SPA (sininho de notificação, deep-link) com a Inbox já montada.
  useEffect(() => {
    const conversationId = searchParams.get('conversation');

    if (conversationId) {
      // Caminho rápido: já está na lista carregada.
      const inList = conversations.find(c => c.id === conversationId);
      if (inList) {
        setSelectedConversation(inList);
        setSearchParams({}, { replace: true });
        return;
      }

      // Fora da lista (recém-criada, filtrada por aba/filtro, ou lista ainda carregando):
      // busca direto por id. NÃO limpamos o param aqui: se este efeito re-rodar (a lista
      // carrega / realtime) e cancelar o fetch via cleanup, o param AINDA presente faz a
      // nova execução RE-tentar a abertura. Limpar antes deixaria a intenção órfã e o
      // auto-select abriria a primeira conversa da lista (bug ECO-112 em prod).
      // Enquanto o param existe, o bloco acima retorna cedo e o auto-select NUNCA roda.
      let cancelled = false;
      getConversationById(conversationId)
        .then((fresh) => {
          if (cancelled) return;
          if (fresh) setSelectedConversation(fresh);
          // Resolveu (achou ou não-acessível): limpa o param p/ não re-disparar a cada
          // evento realtime. Se não achou, cai no auto-select no próximo run (fallback ok).
          setSearchParams({}, { replace: true });
        })
        .catch((err) => {
          if (cancelled) return;
          console.error('❌ Erro ao abrir conversa pelo parâmetro da URL:', err);
          setSearchParams({}, { replace: true });
        });
      return () => {
        cancelled = true;
      };
    }

    // Fase 90.2: deep-link por CONTATO (?contact=<id>) — usado pelo balão do CRM
    // quando o deal não tem conversation_id (deals criados pela IA). Resolve a
    // conversa mais recente do contato e abre. Mesma disciplina do bloco acima:
    // o param só é limpo depois de resolver, pra o auto-select não roubar a vez.
    const contactId = searchParams.get('contact');
    if (contactId) {
      let cancelled = false;
      (async () => {
        try {
          const { data: conv } = await supabase
            .from('conversations_crmecoup')
            .select('id')
            .eq('contact_id', contactId)
            .order('last_message_at', { ascending: false, nullsFirst: false })
            .limit(1)
            .maybeSingle();
          if (cancelled) return;
          if (conv?.id) {
            const fresh = await getConversationById(conv.id);
            if (!cancelled && fresh) setSelectedConversation(fresh);
          } else {
            toast({
              title: 'Sem conversa com este contato',
              description: 'Este contato ainda não tem nenhuma conversa no Inbox.',
            });
          }
        } catch (err) {
          console.error('❌ Erro ao abrir conversa pelo contato da URL:', err);
        } finally {
          if (!cancelled) setSearchParams({}, { replace: true });
        }
      })();
      return () => {
        cancelled = true;
      };
    }

    // Auto-select da primeira conversa (desktop) SÓ quando não há parâmetro de URL.
    // No mobile não auto-seleciona: selectedConversation=null = usuário voltou à lista.
    if (conversations.length > 0 && !selectedConversation && !isMobile) {
      setSelectedConversation(conversations[0]);
    }
  }, [searchParams, setSearchParams, conversations, selectedConversation, isMobile, getConversationById]);

  // Re-sync selectedConversation quando realtime atualiza o array conversations.
  // Sem isso, last_inbound_message_at (e outros campos) ficam stale no state local
  // e UI deriva dados antigos (ex: banner "janela 24h expirada" persistindo apos
  // contato responder via webhook).
  useEffect(() => {
    if (!selectedConversation) return;
    const fresh = conversations.find((c: { id: string }) => c.id === selectedConversation.id);
    if (fresh) {
      const changed =
        fresh.last_inbound_message_at !== selectedConversation.last_inbound_message_at ||
        fresh.last_message_at !== selectedConversation.last_message_at ||
        fresh.status !== selectedConversation.status ||
        fresh.assignee_id !== selectedConversation.assignee_id ||
        (fresh as { deleted_at?: string }).deleted_at !== (selectedConversation as { deleted_at?: string }).deleted_at ||
        fresh.unread_count !== selectedConversation.unread_count;
      if (changed) setSelectedConversation(fresh);
      return;
    }

    // Conversa selecionada está FORA da lista/filtro atual (aberta por ?conversation=<id>):
    // a lista não a atualiza via realtime, então status/unread/janela-24h ficariam stale.
    // Refetch direto por id, throttled, só aplicando quando algo realmente mudou.
    const now = Date.now();
    if (now - selectedRefetchAtRef.current < 4000) return;
    selectedRefetchAtRef.current = now;
    let cancelled = false;
    getConversationById(selectedConversation.id)
      .then((byId) => {
        if (cancelled || !byId) return;
        const changed =
          byId.last_inbound_message_at !== selectedConversation.last_inbound_message_at ||
          byId.last_message_at !== selectedConversation.last_message_at ||
          byId.status !== selectedConversation.status ||
          byId.assignee_id !== selectedConversation.assignee_id ||
          byId.unread_count !== selectedConversation.unread_count;
        if (changed) setSelectedConversation(byId);
      })
      .catch(() => { /* re-sync best-effort: silencioso */ });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversations, selectedConversation?.id]);

  const breadcrumbs = [
    { title: "Dashboard", href: "/app" },
    { title: "Inbox" },
  ];

  // Tipo enviado para a UazAPI no endpoint /send/media
  // (UazAPI aceita image, video, audio, ptt, myaudio, document, etc.)
  const getUazapiMediaType = (file: File) => {
    if (file.type.startsWith('image/')) {
      return 'image';
    } else if (file.type.startsWith('video/')) {
      return 'video';
    } else if (file.type.startsWith('audio/')) {
      // Para áudios gravados pelo mic, usar 'ptt' (Push-to-Talk)
      return file.name.includes('audio-') ? 'ptt' : 'audio';
    } else {
      return 'document';
    }
  };

  // Tipo canonico persistido na coluna messages_crmecoup.media_type
  // (frontend usa para decidir se renderiza <audio> / <video> / <img> / documento)
  const getCanonicalMediaType = (file: File): 'image' | 'video' | 'audio' | 'document' => {
    if (file.type.startsWith('image/')) return 'image';
    if (file.type.startsWith('video/')) return 'video';
    if (file.type.startsWith('audio/')) return 'audio';
    return 'document';
  };

  // Retry helper with exponential backoff
  const withRetry = async <T,>(
    fn: () => Promise<T>,
    maxAttempts = 3,
    baseDelayMs = 1000
  ): Promise<T> => {
    let lastError: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await fn();
      } catch (err) {
        lastError = err;
        // Don't retry on 4xx client errors (except 429)
        const errObj = err as { status?: number; response?: { status?: number } };
        const status = errObj?.status || errObj?.response?.status;
        if (status && status >= 400 && status < 500 && status !== 429) throw err;
        if (attempt < maxAttempts) {
          const delay = baseDelayMs * Math.pow(2, attempt - 1);
          await new Promise(r => setTimeout(r, delay));
        }
      }
    }
    throw lastError;
  };

  const handleSendMessage = async (
    body: string,
    file?: File,
    options?: {
      replyToId?: string;
      private?: boolean;
      // ECO-124: mídia de template JÁ no bucket media-files (pula o upload). A validação
      // por canal acontece em handleSendTemplateMedia antes de chegar aqui.
      templateMedia?: { url: string; type: TemplateMediaType; mime: string; filename: string | null; size: number | null };
    },
  ) => {
    if (!selectedConversation) return;
    const tplMedia = options?.templateMedia ?? null;

    // ONDA0 GES-CH-01: conversa órfã de canal — sem envio fantasma.
    // Nota interna (options?.private) continua permitida: não passa por provider.
    if (!selectedConversation.channel_id && !options?.private) {
      toast({
        title: 'Canal removido',
        description: 'Esta conversa pertence a um canal excluído. Não é possível enviar mensagens (notas internas são permitidas).',
        variant: 'destructive',
      });
      return;
    }

    // SEC-023: Validate file upload before processing
    if (file) {
      const validation = validateFileUpload(file, INBOX_FILE_OPTIONS);
      if (!validation.valid) {
        toast({ title: "Arquivo invalido", description: validation.error, variant: "destructive" });
        return;
      }
    }

    // WCIP-32-04: Validacao adicional de limites Meta para canal whatsapp_cloud
    const isCloudChannelSend = selectedConversation?.channels_crmecoup?.type === 'whatsapp_cloud';
    // Fase 51-07: Gupshup BSP usa mesmos limites Meta (oficial WhatsApp Business Platform)
    const isGupshupChannelSend = selectedConversation?.channels_crmecoup?.type === 'whatsapp_gupshup';
    const isOfficialBSPSend = isCloudChannelSend || isGupshupChannelSend;
    if (file && isOfficialBSPSend) {
      const cloudValidation = validateCloudMediaFile(file);
      if (!cloudValidation.valid) {
        toast({
          title: "Arquivo nao aceito pelo WhatsApp oficial",
          description: cloudValidation.error,
          variant: "destructive",
        });
        return;
      }
    }

    // Auto-assign (fire-and-forget)
    if (!selectedConversation.assignee_id && user?.id) {
      assignConversation(selectedConversation.id, user.id).catch(() => {});
    }

    const mediaType = file ? getCanonicalMediaType(file) : (tplMedia ? tplMedia.type : null);
    // Template media usa o tipo canônico direto (sem PTT — não é áudio gravado no mic).
    const providerMediaType = file ? getUazapiMediaType(file) : (tplMedia ? tplMedia.type : null);

    // Internal note: save to DB only, do NOT send via provider
    if (options?.private) {
      try {
        let mediaUrl: string | null = null;
        if (file) {
          const fileExtension = file.name.split('.').pop();
          const fileName = `${Date.now()}-${Math.random().toString(36).substring(2)}.${fileExtension}`;
          const filePath = `media/${selectedConversation.org_id}/${fileName}`;
          const { error: uploadError } = await supabase.storage
            .from('media-files')
            .upload(filePath, file, { contentType: file.type, upsert: false });
          if (uploadError) throw uploadError;
          const { data: urlData } = supabase.storage.from('media-files').getPublicUrl(filePath);
          mediaUrl = urlData.publicUrl;
        } else if (tplMedia) {
          // Mídia de template já está no storage; nota interna não envia ao provedor.
          mediaUrl = tplMedia.url;
        }
        await sendMessage({
          conversation_id: selectedConversation.id,
          body: body || '',
          direction: 'out',
          media_url: mediaUrl,
          media_type: mediaType,
          reply_to_id: options.replyToId ?? null,
          private: true,
        });
      } catch (error) {
        toast({ title: "Erro ao salvar nota", description: "Tente novamente.", variant: "destructive" });
      }
      return;
    }

    // For files: create a local object URL for instant preview in the bubble.
    // Template media já tem URL acessível (no bucket) — usa direto como preview.
    const localPreviewUrl = file ? URL.createObjectURL(file) : (tplMedia ? tplMedia.url : null);

    try {
      // 1. Insert message to DB immediately (with local preview URL for files)
      //    Real-time subscription will show it in the chat instantly with status "queued"
      const messageData = await sendMessage({
        conversation_id: selectedConversation.id,
        body: body || '',
        direction: 'out',
        media_url: localPreviewUrl, // local blob URL — replaced with remote URL after upload
        media_type: mediaType,
        reply_to_id: options?.replyToId ?? null,
      });

      // 2. Return immediately — the rest runs in background
      //    The message is already visible with "queued" status (clock icon)

      // Background: upload file, send via provider, update status
      const conversationSnapshot = selectedConversation;
      const messageId = messageData.id;

      const backgroundSend = async () => {
        let remoteMediaUrl: string | null = localPreviewUrl;

        // Upload file to Supabase Storage (if any)
        if (file) {
          const fileExtension = file.name.split('.').pop();
          const fileName = `${Date.now()}-${Math.random().toString(36).substring(2)}.${fileExtension}`;
          const filePath = `media/${conversationSnapshot.org_id}/${fileName}`;

          const { error: uploadError } = await supabase.storage
            .from('media-files')
            .upload(filePath, file, { contentType: file.type, upsert: false });

          if (uploadError) {
            // Upload failed — mark message as failed
            await supabase
              .from('messages_crmecoup')
              .update({ status: 'failed', error_json: { error: uploadError.message } })
              .eq('id', messageId);
            toast({ title: "Erro no upload", description: uploadError.message, variant: "destructive" });
            return;
          }

          const { data: urlData } = supabase.storage.from('media-files').getPublicUrl(filePath);
          remoteMediaUrl = urlData.publicUrl;

          // Replace local blob URL with remote URL in DB
          await supabase
            .from('messages_crmecoup')
            .update({ media_url: remoteMediaUrl })
            .eq('id', messageId);
        } else if (tplMedia) {
          // ECO-124: mídia do template já está no bucket. NÃO passamos a URL pública pro
          // provedor — geramos uma signed URL (TTL 1h) pra ele baixar; assim funciona mesmo
          // quando o bucket virar privado (Fase 83). A linha da mensagem mantém a URL
          // de referência (formato público), que o chat assina sob demanda pra exibir.
          const path = extractMediaFilesPath(tplMedia.url);
          if (path) {
            const { data: signed } = await supabase.storage.from('media-files').createSignedUrl(path, 3600);
            remoteMediaUrl = signed?.signedUrl ?? tplMedia.url;
          } else {
            remoteMediaUrl = tplMedia.url;
          }
        }

        // Send via provider with retry
        const channelConfig = conversationSnapshot.channels_crmecoup;
        const contact = conversationSnapshot.contacts_crmecoup;

        const sendViaProvider = async (): Promise<{ providerMessageId?: string; persistedByEdge?: boolean }> => {
          if (channelConfig?.type === 'whatsapp_cloud' && contact?.phone) {
            // WCIP-32-01: Detectar mediaType e montar payload correto baseado no MIME
            const cloudMediaType = file ? inferCloudMediaType(file.type) : (tplMedia ? tplMedia.type : null);

            // Montar payload conforme tipo
            type CloudSendBody = {
              channel_id: string;
              conversation_id: string;
              message_id?: string;
              to: string;
              type: 'text' | 'image' | 'video' | 'audio' | 'document' | 'sticker';
              body?: string;
              media_url?: string;
              caption?: string;
              filename?: string;
              reply_to_id?: string;
            };

            const cloudBody: CloudSendBody = {
              channel_id: channelConfig.id,
              conversation_id: conversationSnapshot.id,
              message_id: messageId,
              to: contact.phone,
              type: 'text',
              reply_to_id: options?.replyToId,
            };

            if (cloudMediaType && remoteMediaUrl) {
              cloudBody.type = cloudMediaType;
              cloudBody.media_url = remoteMediaUrl;

              // image, video, document aceitam caption (Meta nao aceita caption em audio/sticker)
              if (cloudMediaType === 'image' || cloudMediaType === 'video' || cloudMediaType === 'document') {
                if (body) cloudBody.caption = body;
              }
              // document precisa de filename
              if (cloudMediaType === 'document') {
                cloudBody.filename = file?.name ?? tplMedia?.filename ?? 'document';
              }
            } else {
              // Texto puro (sem midia ou tipo nao reconhecido)
              cloudBody.body = body;
            }

            const { data, error } = await supabase.functions.invoke('whatsapp-cloud-send', {
              body: cloudBody,
            });
            if (error) {
              const errPayload = data && typeof data === 'object' ? data : {};
              throw { ...errPayload, error: (errPayload as any).error || 'Erro ao enviar via WhatsApp Cloud', status: 502 };
            }
            // Fase 62 INBOX-04: data.message_id e o UUID LOCAL; o wamid real vem em data.wamid
            // e o edge ja persistiu status+provider_message_id na linha (message_id foi passado).
            return { providerMessageId: data?.wamid, persistedByEdge: true };
          }

          // Fase 51-07: WhatsApp Gupshup BSP (mesmo perfil oficial Meta)
          if (channelConfig?.type === 'whatsapp_gupshup' && contact?.phone) {
            // Reaproveita inferCloudMediaType (Gupshup aceita mesmos formatos Meta)
            const gsMediaType = file ? inferCloudMediaType(file.type) : (tplMedia ? tplMedia.type : null);

            type GupshupSendBody = {
              channel_id: string;
              conversation_id: string;
              message_id?: string;
              to: string;
              type: 'text' | 'image' | 'video' | 'audio' | 'document' | 'sticker';
              body?: string;
              media_url?: string;
              caption?: string;
              filename?: string;
            };

            const gupshupBody: GupshupSendBody = {
              channel_id: channelConfig.id,
              conversation_id: conversationSnapshot.id,
              message_id: messageId,
              to: contact.phone.replace(/\D/g, ''),
              type: 'text',
            };

            if (gsMediaType && remoteMediaUrl) {
              gupshupBody.type = gsMediaType;
              gupshupBody.media_url = remoteMediaUrl;
              if (gsMediaType === 'image' || gsMediaType === 'video' || gsMediaType === 'document') {
                if (body) gupshupBody.caption = body;
              }
              if (gsMediaType === 'document') {
                gupshupBody.filename = file?.name ?? tplMedia?.filename ?? 'document';
              }
            } else {
              gupshupBody.body = body;
            }

            const { data, error } = await supabase.functions.invoke('gupshup-send', {
              body: gupshupBody,
            });
            if (error) {
              const errPayload = data && typeof data === 'object' ? data : {};
              const errCode = (errPayload as any).code;
              const errMsg = (errPayload as any).error || 'Erro ao enviar via Gupshup';
              // OUT_OF_WINDOW_USE_TEMPLATE: backend detectou janela 24h expirada
              if (errCode === 'OUT_OF_WINDOW_USE_TEMPLATE') {
                toast({
                  title: 'Janela 24h expirada',
                  description: 'Use um template aprovado para iniciar a conversa.',
                  variant: 'destructive',
                });
                setGupshupPickerOpen(true);
              }
              throw { ...errPayload, error: errMsg, code: errCode, status: 502 };
            }
            // Fase 62 INBOX-04: idem cloud — provider_message_id real vem em data.provider_message_id.
            return { providerMessageId: data?.provider_message_id, persistedByEdge: true };
          }

          if (channelConfig?.provider === 'UazAPI' && contact?.phone) {
            const { data, error } = await supabase.functions.invoke('uazapi-send', {
              body: {
                channel_id: channelConfig.id,
                phone: contact.phone,
                message: body,
                media_url: remoteMediaUrl,
                media_type: providerMediaType,
                reply_to_id: options?.replyToId,
              },
            });
            if (error) {
              const errPayload = data && typeof data === 'object' ? data : {};
              throw { ...errPayload, error: errPayload.error || 'Erro ao enviar via UazAPI', status: 502 };
            }
            return { providerMessageId: data?.uazapi_response?.id };
          }

          if (channelConfig?.provider === 'Meta Business' && contact?.instagram_id) {
            const { data, error } = await supabase.functions.invoke('instagram-send', {
              body: {
                channel_id: channelConfig.id,
                recipient_id: contact.instagram_id,
                message: body,
                media_url: remoteMediaUrl,
                media_type: mediaType,
              },
            });
            if (error) {
              const errPayload = data && typeof data === 'object' ? data : {};
              throw { ...errPayload, error: errPayload.error || 'Erro ao enviar via Instagram', status: 502 };
            }
            return { providerMessageId: data?.message_id };
          }

          throw new Error(
            `Canal sem rota de envio: provider=${channelConfig?.provider ?? '?'} type=${channelConfig?.type ?? '?'} (contato sem telefone/instagram_id ou provider não suportado)`
          );
        };

        try {
          const result = await withRetry(sendViaProvider);
          if (!result.persistedByEdge) {
            await supabase
              .from('messages_crmecoup')
              .update({
                status: result.providerMessageId ? 'sent' : 'sent',
                provider_message_id: result.providerMessageId || null,
              })
              .eq('id', messageId);
          }
        } catch (providerError) {
          const errObj = providerError as { error?: string; message?: string; phone?: string };
          const errReason = errObj?.error || errObj?.message || 'Unknown error';
          const isNoRoute = errReason.includes('Canal sem rota de envio');
          await supabase
            .from('messages_crmecoup')
            .update({
              status: 'failed',
              error_json: { error: errReason },
            })
            .eq('id', messageId);

          setErrorData({
            error: errReason,
            phone: contact?.phone,
            suggestions: isNoRoute
              ? [
                  'O contato não possui telefone ou instagram_id configurado',
                  'Verifique se o canal está corretamente configurado',
                  'Certifique-se que o contato tem um canal de destino válido',
                ]
              : [
                  'Verifique se o canal está configurado corretamente',
                  'Confirme se a instância está conectada',
                  'O sistema tentou 3 vezes com intervalo crescente',
                ],
            ...(typeof providerError === 'object' && providerError !== null ? providerError as Record<string, unknown> : {}),
          });
          setErrorDialogOpen(true);
          toast({
            title: "Mensagem não enviada",
            description: isNoRoute
              ? 'Canal/contato sem destino válido'
              : 'Mensagem salva, mas não foi possível enviar após 3 tentativas.',
            variant: "destructive",
          });
        } finally {
          // Revoke local blob URL to free memory
          if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
        }
      };

      // Fire and forget — don't await
      backgroundSend();

    } catch (error) {
      setErrorData({
        error: error instanceof Error ? error.message : 'Erro inesperado ao enviar mensagem',
        suggestions: [
          'Verifique sua conexão com a internet',
          'Tente recarregar a página',
        ],
      });
      setErrorDialogOpen(true);
      throw error;
    }
  };

  // ECO-124: envia um template COM mídia pelo canal da conversa. Valida tipo/tamanho/MIME
  // contra a capacidade do canal ANTES de disparar; se não suportar, avisa e NÃO envia.
  // A mídia já está no bucket (subida na criação do template) — pula o re-upload.
  const handleSendTemplateMedia = async (pick: TemplateMediaPick) => {
    if (!selectedConversation) return;
    const channel = selectedConversation.channels_crmecoup;

    const check = validateTemplateMediaForChannel(
      { type: pick.media_type, mime: pick.media_mime, size: pick.media_size },
      channel,
    );
    if (!check.ok) {
      toast({
        title: 'Mídia não suportada neste canal',
        description: check.reason,
        variant: 'destructive',
      });
      return;
    }

    const descriptor = {
      url: pick.media_url,
      type: pick.media_type,
      mime: pick.media_mime,
      filename: pick.media_filename,
      size: pick.media_size,
    };

    const caption = pick.caption?.trim() || '';
    const captionFitsWithMedia = channelSupportsCaption(pick.media_type, channel);

    // Caption junto da mídia quando o canal aceita (ex: imagem/vídeo/doc no WhatsApp).
    await handleSendMessage(captionFitsWithMedia ? caption : '', undefined, { templateMedia: descriptor });

    // Áudio no WhatsApp não carrega legenda — em vez de descartar calado, manda o texto
    // como mensagem separada logo em seguida e avisa.
    if (caption && !captionFitsWithMedia) {
      await handleSendMessage(caption, undefined, {});
      toast({
        title: 'Legenda enviada à parte',
        description: 'Áudio não aceita legenda neste canal; o texto foi enviado como mensagem separada.',
      });
    }
  };

  // Fase 5: handlers de acoes de mensagem
  const handleReactMessage = (message: Message, emoji?: string) => {
    if (emoji !== undefined) {
      // Toggle direto vindo da reactions bar (pode ser string vazia para remover)
      void messageActions.reactToMessage(message.id, emoji);
      return;
    }
    // Vindo do context menu — abre picker
    setEmojiPickerMessage(message);
    setEmojiPickerOpen(true);
  };

  const handleEditMessage = (message: Message) => {
    setEditingMessage(message);
  };

  const handleForwardMessage = (message: Message) => {
    setForwardingMessage(message);
  };

  const handleDeleteForAll = (message: Message) => {
    setDeletingMessage(message);
  };

  const handleDeleteLocal = async (message: Message) => {
    const res = await messageActions.deleteMessageLocal(message.id);
    if (res.success) {
      toast({ title: "Mensagem ocultada" });
    }
  };

  const handleConfirmEdit = async (message: Message, newText: string) => {
    const res = await messageActions.editMessage(message.id, newText);
    if (!res.success) throw new Error(res.error || "Erro ao editar");
  };

  const handleConfirmForward = async (target: Conversation, message: Message) => {
    const targetPhone = target.contacts_crmecoup?.phone;
    if (!targetPhone) {
      toast({
        title: "Conversa sem telefone",
        description: "Não é possível encaminhar para uma conversa sem número.",
        variant: "destructive",
      });
      return;
    }
    const res = await messageActions.forwardMessage({
      targetConversationId: target.id,
      targetPhone,
      body: message.body || "",
      mediaUrl: message.media_url,
      mediaType: message.media_type,
    });
    if (res.success) {
      toast({ title: "Mensagem encaminhada" });
    }
  };

  const handleConfirmDeleteForAll = async () => {
    if (!deletingMessage) return;
    await messageActions.deleteMessageForAll(deletingMessage.id);
    setDeletingMessage(null);
  };

  const handleAssignConversation = async (assigneeId: string) => {
    if (!selectedConversation) return;
    
    try {
      await assignConversation(selectedConversation.id, assigneeId);
      toast({
        title: "Conversa atribuída",
        description: "A conversa foi atribuída com sucesso.",
      });
    } catch (error) {
      toast({
        title: "Erro ao atribuir conversa",
        description: "Ocorreu um erro ao atribuir a conversa.",
        variant: "destructive",
      });
    }
  };

  const handleUnassignConversation = async () => {
    if (!selectedConversation) return;
    
    try {
      await unassignConversation(selectedConversation.id);
      toast({
        title: "Atribuição removida",
        description: "A conversa foi desatribuída com sucesso.",
      });
    } catch (error) {
      toast({
        title: "Erro ao desatribuir conversa",
        description: "Ocorreu um erro ao desatribuir a conversa.",
        variant: "destructive",
      });
    }
  };

  const handleCloseConversation = async () => {
    if (!selectedConversation) return;
    
    try {
      await closeConversation(selectedConversation.id);
      toast({
        title: "Conversa fechada",
        description: "A conversa foi fechada com sucesso.",
      });
    } catch (error) {
      toast({
        title: "Erro ao fechar conversa",
        description: "Ocorreu um erro ao fechar a conversa.",
        variant: "destructive",
      });
    }
  };

  const handleReopenConversation = async () => {
    if (!selectedConversation) return;
    
    try {
      await reopenConversation(selectedConversation.id);
      toast({
        title: "Conversa reaberta",
        description: "A conversa foi reaberta com sucesso.",
      });
    } catch (error) {
      toast({
        title: "Erro ao reabrir conversa",
        description: "Ocorreu um erro ao reabrir a conversa.",
        variant: "destructive",
      });
    }
  };

  const handleSnooze = async (until: string) => {
    if (!selectedConversation) return;
    const { error } = await supabase
      .from('conversations_crmecoup')
      .update({ status: 'snoozed', snoozed_until: until })
      .eq('id', selectedConversation.id);
    if (error) {
      toast({ title: 'Erro ao adiar conversa', description: error.message, variant: 'destructive' });
      return;
    }
    toast({ title: 'Conversa adiada', description: `Reaparecerá em ${new Date(until).toLocaleString('pt-BR')}.` });
  };

  const handleUpdateStatus = async (status: string) => {
    if (!selectedConversation) return;
    const { error } = await supabase
      .from('conversations_crmecoup')
      .update({ status })
      .eq('id', selectedConversation.id);
    if (error) {
      toast({ title: 'Erro ao atualizar status', description: error.message, variant: 'destructive' });
      return;
    }
    toast({ title: `Status atualizado para ${status}` });
  };

  const handleDeleteConversation = async () => {
    if (!conversationToDelete) return;
    
    try {
      // First, check if there's a deal associated with this conversation
      const { data: associatedDeals } = await supabase
        .from('deals_crmecoup')
        .select('id, title')
        .eq('conversation_id', conversationToDelete);

      // If there's an associated deal, ask for confirmation
      if (associatedDeals && associatedDeals.length > 0) {
        const deal = associatedDeals[0];
        setConversationWithDeal({
          conversationId: conversationToDelete,
          dealId: deal.id,
          dealTitle: deal.title
        });
        setDeleteDialogOpen(false);
        setDealDeleteDialogOpen(true);
        return;
      }
      
      // No associated deal, proceed with normal deletion
      await deleteConversation(conversationToDelete);
      
      // If deleting the currently selected conversation, clear selection
      if (selectedConversation?.id === conversationToDelete) {
        setSelectedConversation(null);
      }
      
      setDeleteDialogOpen(false);
      setConversationToDelete(null);
      toast({
        title: "Conversa excluída",
        description: "A conversa foi excluída permanentemente.",
      });
    } catch (error) {
      toast({
        title: "Erro ao excluir conversa",
        description: "Ocorreu um erro ao excluir a conversa.",
        variant: "destructive",
      });
    }
  };

  const handleDeleteConversationWithDeal = async (deleteDeal: boolean) => {
    if (!conversationWithDeal) return;
    
    try {
      // Delete the deal first if requested
      if (deleteDeal) {
        const { error: dealDeleteError } = await supabase
          .from('deals_crmecoup')
          .delete()
          .eq('id', conversationWithDeal.dealId);
        
        if (dealDeleteError) {
          throw dealDeleteError;
        }
      } else {
        // Just unlink the deal from the conversation
        const { error: dealUpdateError } = await supabase
          .from('deals_crmecoup')
          .update({ conversation_id: null })
          .eq('id', conversationWithDeal.dealId);
        
        if (dealUpdateError) {
          throw dealUpdateError;
        }
      }
      
      // Now delete the conversation
      await deleteConversation(conversationWithDeal.conversationId);
      
      // If deleting the currently selected conversation, clear selection
      if (selectedConversation?.id === conversationWithDeal.conversationId) {
        setSelectedConversation(null);
      }
      
      setDealDeleteDialogOpen(false);
      setConversationWithDeal(null);
      setConversationToDelete(null);
      
      toast({
        title: "Conversa excluída",
        description: deleteDeal 
          ? "A conversa e o deal foram excluídos permanentemente." 
          : "A conversa foi excluída. O deal foi mantido sem vinculação.",
      });
    } catch (error) {
      toast({
        title: "Erro ao excluir",
        description: "Ocorreu um erro durante a exclusão.",
        variant: "destructive",
      });
    }
  };

  const handleViewProfile = (conversation: Conversation) => {
    // Selecionar a conversa primeiro
    setSelectedConversation(conversation);
    // Marcar como lida ao visualizar
    if (!conversation.is_read) {
      handleMarkAsRead(conversation.id, false); // false = não mostrar toast
    }
    // Forçar abertura do perfil
    setForceShowProfile(true);
    // Reset após um tempo para não interferir em futuras seleções
    setTimeout(() => setForceShowProfile(false), 100);
  };

  const handleAssignConversationFromList = async (conversationId: string, assigneeId: string) => {
    try {
      await assignConversation(conversationId, assigneeId);
      toast({
        title: "Conversa atribuída",
        description: "A conversa foi atribuída com sucesso.",
      });
    } catch (error) {
      toast({
        title: "Erro ao atribuir conversa",
        description: "Ocorreu um erro ao atribuir a conversa.",
        variant: "destructive",
      });
    }
  };

  const handleUnassignConversationFromList = async (conversationId: string) => {
    try {
      await unassignConversation(conversationId);
      toast({
        title: "Atribuição removida",
        description: "A conversa foi desatribuída com sucesso.",
      });
    } catch (error) {
      toast({
        title: "Erro ao desatribuir conversa",
        description: "Ocorreu um erro ao desatribuir a conversa.",
        variant: "destructive",
      });
    }
  };

  const handleCloseConversationFromList = async (conversationId: string) => {
    try {
      await closeConversation(conversationId);
      toast({
        title: "Conversa fechada",
        description: "A conversa foi fechada com sucesso.",
      });
    } catch (error) {
      toast({
        title: "Erro ao fechar conversa",
        description: "Ocorreu um erro ao fechar a conversa.",
        variant: "destructive",
      });
    }
  };

  const handleReopenConversationFromList = async (conversationId: string) => {
    try {
      await reopenConversation(conversationId);
      toast({
        title: "Conversa reaberta",
        description: "A conversa foi reaberta com sucesso.",
      });
    } catch (error) {
      toast({
        title: "Erro ao reabrir conversa",
        description: "Ocorreu um erro ao reabrir a conversa.",
        variant: "destructive",
      });
    }
  };

  const handleDeleteConversationFromList = (conversationId: string) => {
    setConversationToDelete(conversationId);
    setDeleteDialogOpen(true);
  };

  const handleMarkAsRead = async (conversationId: string, showToast: boolean = true) => {
    try {
      await markAsRead(conversationId);
      if (showToast) {
        toast({
          title: "Marcada como lida",
          description: "A conversa foi marcada como lida.",
        });
      }
    } catch (error) {
      if (showToast) {
        toast({
          title: "Erro ao marcar como lida",
          description: "Ocorreu um erro ao marcar a conversa como lida.",
          variant: "destructive",
        });
      }
    }
  };

  const handleMarkAsUnread = async (conversationId: string) => {
    try {
      await markAsUnread(conversationId);
      toast({
        title: "Marcada como não lida",
        description: "A conversa foi marcada como não lida.",
      });
    } catch (error) {
      toast({
        title: "Erro ao marcar como não lida",
        description: "Ocorreu um erro ao marcar a conversa como não lida.",
        variant: "destructive",
      });
    }
  };

  const handleConversationCreated = () => {
    // Refresh conversations list and reset selected conversation
    fetchConversations();
    setSelectedConversation(null);
  };

  // WhatsApp Cloud API: janela 24h
  function isOutsideWindow(conv: any) {
    if (!conv?.last_inbound_message_at) return true;
    const ageHours = (Date.now() - new Date(conv.last_inbound_message_at).getTime()) / 3_600_000;
    return ageHours > 24;
  }

  const isCloudChannel = selectedConversation?.channels_crmecoup?.type === 'whatsapp_cloud';
  // Fase 51-07: Gupshup BSP tambem honra janela 24h Meta
  const isGupshupChannel = selectedConversation?.channels_crmecoup?.type === 'whatsapp_gupshup';
  const isOfficialBSPChannel = isCloudChannel || isGupshupChannel;
  const outsideWindow = isOfficialBSPChannel && isOutsideWindow(selectedConversation);

  // Props compartilhadas entre o render desktop e o drawer mobile.
  // Extraidas para evitar duplicacao (antes existia um `ConversationListComponent`
  // declarado inline no render, que causava desmontagem/remontagem a cada render
  // do Inbox — e.g. a cada keystroke no input).
  const conversationListProps = {
    conversations,
    selectedConversation: selectedConversation ?? undefined,
    onSelectConversation: (conversation: typeof selectedConversation) => {
      setSelectedConversation(conversation);
      // Marcar como lida automaticamente se nao estiver lida
      if (conversation && !conversation.is_read) {
        handleMarkAsRead(conversation.id, false); // false = nao mostrar toast
      }
    },
    searchTerm,
    onSearchChange: setSearchTerm,
    loading: conversationsLoading,
    currentUserId: user?.id,
    onConversationCreated: handleConversationCreated,
    onViewProfile: handleViewProfile,
    onAssignConversation: handleAssignConversationFromList,
    onUnassignConversation: handleUnassignConversationFromList,
    onCloseConversation: handleCloseConversationFromList,
    onReopenConversation: handleReopenConversationFromList,
    onDeleteConversation: handleDeleteConversationFromList,
    onMarkAsRead: handleMarkAsRead,
    onMarkAsUnread: handleMarkAsUnread,
    filters,
    onFiltersChange: setFilters,
    sort,
    onSortChange: setSort,
    channels,
    members,
    conversationCounts,
    slaThresholds: slaThresholds ?? undefined,
    // HOAA-30: abas e badges
    activeTab,
    onTabChange: handleTabChange,
    // Fase 70-03: paginação e aba Aguardando (GAP-FIX: pagedConversations conectado ao render)
    pagedConversations,
    waitingCount: (conversationCounts as { waiting?: number })?.waiting,
    hasMore: hasMoreConversations,
    loadingMore: loadingMoreConversations,
    onLoadMore: loadMoreConversations,
    orgHasAi,
    // HOAA-30: selecao multipla
    selectionMode,
    selectedIds,
    onToggleSelect: handleToggleSelect,
    onToggleSelectionMode: isAdmin ? () => setSelectionMode((prev) => !prev) : undefined,
  };

  return (
    <AppLayout breadcrumbs={breadcrumbs}>
      <ConnectionBanner status={connectionStatus} />
      <div className={cn(
        "h-[calc(100vh-8rem)] overflow-hidden",
        isMobile
          ? "flex flex-col"
          : "grid grid-cols-[minmax(280px,30%)_minmax(0,1fr)] gap-4"
      )}>
        {/* Lista de Conversas */}
        <div className={cn(
          "flex-col min-h-0 overflow-hidden",
          isMobile && selectedConversation ? "hidden" : "flex",
          isMobile && "flex-1"
        )}>
          <ConversationList {...conversationListProps} />
        </div>

        {/* Chat Area */}
        <div className={cn(
          "gap-4 min-h-0 min-w-0",
          isMobile && !selectedConversation ? "hidden" : "flex",
          isMobile && "flex-1"
        )}>
          {selectedConversation ? (
            <div className="flex-1 flex flex-col min-h-0 min-w-0">
              <ChatArea
                conversation={selectedConversation}
                messages={messages}
                loading={messagesLoading}
                loadingMore={loadingMore}
                hasMore={hasMore}
                onLoadMore={loadMoreMessages}
                onSendMessage={handleSendMessage}
                onSendTemplateMedia={handleSendTemplateMedia}
                onReactMessage={handleReactMessage}
                onForwardMessage={handleForwardMessage}
                onEditMessage={handleEditMessage}
                onDeleteMessageForAll={handleDeleteForAll}
                onDeleteMessageLocal={handleDeleteLocal}
                onAssignConversation={handleAssignConversation}
                onUnassignConversation={handleUnassignConversation}
                onCloseConversation={handleCloseConversation}
                onReopenConversation={handleReopenConversation}
                onDeleteConversation={() => {
                  setConversationToDelete(selectedConversation.id);
                  setDeleteDialogOpen(true);
                }}
                onSnooze={handleSnooze}
                onUpdateStatus={handleUpdateStatus}
                currentUserId={user?.id}
                forceShowProfile={forceShowProfile}
                onProfileToggle={(isOpen) => {
                  if (!isOpen) {
                    setForceShowProfile(false);
                  }
                }}
                onRegisterSearchToggle={(toggle) => { searchToggleRef.current = toggle; }}
                slaThresholds={slaThresholds ?? undefined}
                orgHasAi={orgHasAi}
                outsideWindow={outsideWindow}
                onBack={isMobile ? () => setSelectedConversation(null) : undefined}
                onSelectTemplate={() => {
                  if (isGupshupChannel) {
                    setGupshupPickerOpen(true);
                  } else {
                    setTemplatePickerOpen(true);
                  }
                }}
              />
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center bg-muted/30 rounded-lg border border-dashed border-border">
              <div className="text-center max-w-sm px-6 py-12">
                <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-muted">
                  <MessageSquare className="h-8 w-8 text-muted-foreground" />
                </div>
                <h3 className="text-lg font-semibold mb-2">Selecione uma conversa</h3>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Escolha uma conversa ao lado para começar a conversar.
                  Suas mensagens aparecerão aqui.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Error Dialog */}
      <UazApiErrorDialog
        open={errorDialogOpen}
        onOpenChange={setErrorDialogOpen}
        errorData={errorData || { error: 'Erro desconhecido' }}
      />

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="tracking-tight">Excluir conversa?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação não pode ser desfeita. Todas as mensagens e histórico serão perdidos permanentemente.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteConversation}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Dialog de confirmação para excluir conversa com deal */}
      <AlertDialog open={dealDeleteDialogOpen} onOpenChange={setDealDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="tracking-tight">Deal vinculado encontrado</AlertDialogTitle>
            <AlertDialogDescription>
              Esta conversa possui um deal vinculado: <strong>"{conversationWithDeal?.dealTitle}"</strong>
              <br /><br />
              O que você deseja fazer com o deal?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col sm:flex-row gap-2">
            <AlertDialogCancel onClick={() => {
              setDealDeleteDialogOpen(false);
              setConversationWithDeal(null);
              setConversationToDelete(null);
            }}>
              Cancelar
            </AlertDialogCancel>
            <Button
              variant="outline"
              onClick={() => handleDeleteConversationWithDeal(false)}
            >
              Manter deal (sem vinculação)
            </Button>
            <AlertDialogAction
              onClick={() => handleDeleteConversationWithDeal(true)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Excluir deal também
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Fase 5: dialogs de acoes de mensagem */}
      <ForwardDialog
        open={!!forwardingMessage}
        onOpenChange={(o) => !o && setForwardingMessage(null)}
        message={forwardingMessage}
        conversations={conversations}
        onForward={handleConfirmForward}
      />

      <EditMessageDialog
        open={!!editingMessage}
        onOpenChange={(o) => !o && setEditingMessage(null)}
        message={editingMessage}
        onSave={handleConfirmEdit}
      />

      {/* Emoji picker (vindo do context menu — Dialog em vez de Popover para evitar anchor) */}
      <Dialog
        open={emojiPickerOpen}
        onOpenChange={(o) => {
          setEmojiPickerOpen(o);
          if (!o) setEmojiPickerMessage(null);
        }}
      >
        <DialogContent className="max-w-xs p-4">
          <DialogHeader>
            <DialogTitle className="tracking-tight">Reagir com</DialogTitle>
          </DialogHeader>
          <div className="flex flex-wrap justify-center gap-2">
            {['❤️', '👍', '👎', '😂', '😮', '🙏'].map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  if (emojiPickerMessage) {
                    void messageActions.reactToMessage(emojiPickerMessage.id, emoji);
                  }
                  setEmojiPickerOpen(false);
                  setEmojiPickerMessage(null);
                }}
                className="rounded p-3 text-2xl transition-colors hover:bg-accent"
                aria-label={`Reagir com ${emoji}`}
              >
                {emoji}
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Keyboard Shortcuts Dialog */}
      <KeyboardShortcutsDialog
        open={showShortcutsDialog}
        onOpenChange={setShowShortcutsDialog}
      />

      {/* Confirmacao de "Apagar para todos" */}
      <AlertDialog
        open={!!deletingMessage}
        onOpenChange={(o) => !o && setDeletingMessage(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="tracking-tight">Apagar mensagem para todos?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta mensagem será removida para você e para o destinatário. Esta ação
              não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDeleteForAll}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Apagar para todos
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* HOAA-30 / 70-04: Barra de acoes em massa (admin/owner) */}
      {isAdmin && selectionMode && (
        <BulkAssignBar
          selectedIds={selectedIds}
          onClear={handleClearSelection}
          onBulkClose={handleBulkClose}
          onBulkMarkRead={handleBulkMarkRead}
          onBulkMarkUnread={handleBulkMarkUnread}
          onBulkAddTag={handleBulkAddTag}
          onBulkDelete={handleBulkDelete}
        />
      )}

      {/* WhatsApp Cloud API: template picker (janela 24h expirada) */}
      {isCloudChannel && selectedConversation?.id && (
        <WhatsAppCloudTemplatePicker
          open={templatePickerOpen}
          onOpenChange={setTemplatePickerOpen}
          channelId={selectedConversation.channel_id ?? ''}
          conversationId={selectedConversation.id}
          to={selectedConversation.contacts_crmecoup?.phone || ''}
          onSent={() => { /* messages refetch ocorre via realtime */ }}
        />
      )}

      {/* Fase 51-07: Gupshup BSP template picker (janela 24h expirada) */}
      {isGupshupChannel && selectedConversation?.id && (
        <GupshupTemplatePicker
          open={gupshupPickerOpen}
          onOpenChange={setGupshupPickerOpen}
          channelId={selectedConversation.channel_id ?? ''}
          conversationId={selectedConversation.id}
          toPhone={selectedConversation.contacts_crmecoup?.phone || ''}
          onSent={() => { /* messages refetch ocorre via realtime */ }}
        />
      )}
    </AppLayout>
  );
}
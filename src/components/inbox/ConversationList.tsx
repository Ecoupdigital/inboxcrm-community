import { useState, useEffect, useMemo, useRef } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Search,
  MessageSquare,
  DollarSign,
  Target,
  User,
  Plus,
  CheckSquare,
  X,
} from "lucide-react";
import { Conversation } from "@/hooks/useConversations";
import { ContactAvatar } from "@/components/ui/contact-avatar";
import { CreateConversationDialog } from "@/components/inbox/CreateConversationDialog";
import { ConversationContextMenu } from "@/components/inbox/ConversationContextMenu";
import { UnifiedFilters, ConversationFilter, ConversationSort } from "@/components/inbox/UnifiedFilters";
import { SlaThresholds } from "./SlaBadge";
import { ViewTabs } from "./ViewTabs";
import { SaveViewDialog } from "./SaveViewDialog";
import { Channel } from "@/hooks/useChannels";
import { Member } from "@/hooks/useMembers";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useVirtualizer } from "@tanstack/react-virtual";
// Fase 70-01: busca server-side full-text
import { ConversationListSearchResults } from "./ConversationListSearchResults";
import { ConversationTabs, filterByTab, type InboxTab } from "./ConversationTabs";
import { ConversationStateBadge } from "./ConversationStateBadge";

const FORMAT_CURRENCY = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const ROW_HEIGHT = 84;


function getStatusColor(status: string) {
  switch (status) {
    case "open":
      return "bg-success";
    case "assigned":
      return "bg-warning";
    case "pending":
      return "bg-info";
    case "resolved":
      return "bg-primary";
    case "snoozed":
      return "bg-muted-foreground";
    case "closed":
      return "bg-muted";
    default:
      return "bg-muted";
  }
}

function getStatusText(status: string) {
  switch (status) {
    case "open":
      return "Aberto";
    case "assigned":
      return "Atribuido";
    case "pending":
      return "Pendente";
    case "resolved":
      return "Resolvido";
    case "snoozed":
      return "Adiado";
    case "closed":
      return "Fechado";
    default:
      return status;
  }
}

function formatTime(dateString?: string) {
  if (!dateString) return '';
  
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / (1000 * 60));
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffMins < 60) return `${diffMins}min`;
  if (diffHours < 24) return `${diffHours}h`;
  if (diffDays === 1) return '1 dia';
  if (diffDays < 7) return `${diffDays} dias`;
  
  return date.toLocaleDateString('pt-BR', { 
    day: '2-digit', 
    month: '2-digit' 
  });
}

function formatCurrency(value?: number) {
  if (!value) return null;
  return FORMAT_CURRENCY.format(value);
}


interface ConversationListProps {
  conversations: Conversation[];
  selectedConversation?: Conversation;
  onSelectConversation: (conversation: Conversation) => void;
  searchTerm: string;
  onSearchChange: (term: string) => void;
  loading: boolean;
  currentUserId?: string;
  onConversationCreated?: () => void;
  onViewProfile: (conversation: Conversation) => void;
  onAssignConversation: (conversationId: string, assigneeId: string) => void;
  onUnassignConversation: (conversationId: string) => void;
  onCloseConversation: (conversationId: string) => void;
  onReopenConversation: (conversationId: string) => void;
  onDeleteConversation: (conversationId: string) => void;
  onMarkAsRead: (conversationId: string) => void;
  onMarkAsUnread: (conversationId: string) => void;
  filters: ConversationFilter;
  onFiltersChange: (filters: ConversationFilter) => void;
  sort: ConversationSort;
  onSortChange: (sort: ConversationSort) => void;
  channels: Channel[];
  members: Member[];
  conversationCounts?: {
    total: number;
    open: number;
    assigned: number;
    closed: number;
    unread: number;
    unassigned: number;
    myAssigned: number;
    waiting?: number;
  };
  slaThresholds?: SlaThresholds;
  // HOAA-30: abas controladas externamente
  activeTab?: InboxTab;
  onTabChange?: (tab: InboxTab) => void;
  orgHasAi?: boolean;
  // HOAA-30: selecao multipla (bulk assign)
  selectionMode?: boolean;
  selectedIds?: string[];
  onToggleSelect?: (id: string) => void;
  onToggleSelectionMode?: () => void;
  // Fase 70-03: paginação por cursor + aba Aguardando
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  waitingCount?: number;
  // Fase 70-03 GAP-FIX: lista paginada (keyset cursor) -- quando fornecida substitui
  // o full-load no render, preservando conversations (full-load) apenas para contagens
  // de abas e lookup de fallback do search.
  pagedConversations?: Conversation[];
}

export const ConversationList = function ConversationList({
  conversations,
  selectedConversation,
  onSelectConversation,
  searchTerm,
  onSearchChange,
  loading,
  currentUserId,
  onConversationCreated,
  onViewProfile,
  onAssignConversation,
  onUnassignConversation,
  onCloseConversation,
  onReopenConversation,
  onDeleteConversation,
  onMarkAsRead,
  onMarkAsUnread,
  filters,
  onFiltersChange,
  sort,
  onSortChange,
  channels,
  members,
  conversationCounts,
  activeTab: activeTabProp,
  onTabChange,
  orgHasAi = false,
  selectionMode = false,
  selectedIds = [],
  onToggleSelect,
  onToggleSelectionMode,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  waitingCount,
}: ConversationListProps) {
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [activeViewId, setActiveViewId] = useState<string | null>(null);
  // Fase 70-03: sentinela de IntersectionObserver para loadMore
  const loadMoreRef = useRef<HTMLDivElement>(null);
  // Ref para guard de debounce no triggerLoadMore (stale closure safe)
  const isFetchingNextRef = useRef(false);

  // Aba controlada externamente (HOAA-30). Fallback para 'mine' se nao fornecida.
  const activeTab = activeTabProp ?? 'mine';
  const setActiveTab = (tab: InboxTab) => {
    onTabChange?.(tab);
    localStorage.setItem('conversation-active-tab', tab);
  };

  // Fase 70-03: IntersectionObserver dispara loadMore quando sentinela fica visível.
  // CRÍTICO: usar root=parentRef.current (o container overflow-y-auto que rola)
  // e NÃO root=null (viewport). O sentinel vive DENTRO do container de scroll interno;
  // com root=null o browser calcula a interseção contra o viewport e o sentinel nunca
  // aparece como visível (getBoundingClientRect().top=-1022 quando a lista está no fim).
  //
  // Abordagem híbrida (garante funcionamento tanto no IntersectionObserver quanto como
  // fallback via scroll event listener):
  // 1. IntersectionObserver com root=parentRef.current + rootMargin='200px' (pré-carrega)
  // 2. Fallback via onScroll: se IO não disparar, o scroll event verifica manualmente
  //    se o sentinel está a <= threshold do bottom do container.
  // Manter isFetchingNextRef sincronizado com loadingMore (stale closure safe)
  useEffect(() => {
    isFetchingNextRef.current = loadingMore;
  }, [loadingMore]);

  useEffect(() => {
    // CRITTICO: loading=true significa que o DOM ainda mostra o skeleton
    // (ConversationList retorna early com o spinner) e os elementos
    // conversation-scroll-container + load-more-sentinel NÃO existem no DOM.
    // O efeito deve aguardar loading=false para configurar o IO.
    if (!hasMore || !onLoadMore || loading) return;

    // Fase 70-03 GAP-FIX: parentRef.current pode ser null se o React ainda
    // não comitou a ref (ex: render condicional). Usar querySelector como fallback.
    const scrollContainer = parentRef.current
      ?? document.querySelector<HTMLElement>('[data-testid="conversation-scroll-container"]');
    const sentinel = loadMoreRef.current
      ?? document.querySelector<HTMLDivElement>('[data-testid="load-more-sentinel"]');

    if (!scrollContainer || !sentinel) return;

    const triggerLoadMore = () => {
      if (isFetchingNextRef.current) return;
      isFetchingNextRef.current = true;
      onLoadMore();
    };

    // --- Verificação inicial: sentinel já está visível? ---
    // Com rootMargin=200px, o sentinel dentro do container quase sempre já está
    // intersecting quando hasMore fica true. Verificar proativamente.
    let rafId: number;
    const checkSentinelVisible = () => {
      const containerRect = scrollContainer.getBoundingClientRect();
      const sentinelRect = sentinel.getBoundingClientRect();
      const isAlreadyVisible =
        sentinelRect.bottom > containerRect.top - 200 &&
        sentinelRect.top < containerRect.bottom + 200;
      if (isAlreadyVisible) {
        triggerLoadMore();
      }
    };
    rafId = requestAnimationFrame(() => {
      rafId = requestAnimationFrame(checkSentinelVisible);
    });

    // --- IntersectionObserver (primary) ---
    // root=scrollContainer: cálculo de interseção contra o container de scroll interno.
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          triggerLoadMore();
        }
      },
      { root: scrollContainer, rootMargin: '200px', threshold: 0 }
    );
    observer.observe(sentinel);

    // --- Scroll fallback (secondary) ---
    const onScroll = () => {
      const { scrollTop, clientHeight, scrollHeight } = scrollContainer;
      if (scrollHeight - scrollTop - clientHeight <= 300) {
        triggerLoadMore();
      }
    };
    scrollContainer.addEventListener('scroll', onScroll, { passive: true });

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
      scrollContainer.removeEventListener('scroll', onScroll);
    };
  }, [hasMore, loading, onLoadMore]);

  const debouncedSearch = useDebouncedValue(searchTerm, 200);

  const visibleConversations = useMemo(() => {
    // BUG-FIX realtime: usar SEMPRE `conversations` (ja mode-correto pela hook:
    // pagedConversations no modo paginado, filteredAndSorted no full-load).
    // Preferir `pagedConversations` aqui quebrava o realtime no modo NAO-paginado
    // (default): os handlers otimistas atualizam queryKey/`conversations`, nao
    // pageKey/`pagedConversations` -> conversa nova nao aparecia e deletada nao
    // sumia da lista ate refresh. `conversations` reflete os updates de realtime.
    const sourceList = conversations;

    // Usar filterByTab de ConversationTabs (HOAA-30)
    const tabFiltered = filterByTab(sourceList, activeTab, currentUserId);
    if (!debouncedSearch) return tabFiltered;
    const q = debouncedSearch.toLowerCase();
    return tabFiltered.filter(c =>
      (c.contacts_crmecoup?.name?.toLowerCase().includes(q)) ||
      (c.contacts_crmecoup?.email?.toLowerCase().includes(q)) ||
      (c.contacts_crmecoup?.phone?.toLowerCase().includes(q)) ||
      (c.last_message?.body?.toLowerCase().includes(q))
    );
  }, [conversations, activeTab, currentUserId, debouncedSearch]);

  const parentRef = useRef(null);

  const virtualizer = useVirtualizer({
    count: visibleConversations.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 5,
  });


  const renderConversationList = (emptyMessage: string) => {
    if (visibleConversations.length === 0) {
      return (
        <div className="flex flex-col items-center justify-center h-32 text-center p-4">
          <MessageSquare className="w-8 h-8 text-muted-foreground/60 mb-2" />
          <p className="text-xs text-muted-foreground font-mono">
            {searchTerm ? '// nenhuma conversa encontrada' : `// ${emptyMessage.toLowerCase()}`}
          </p>
        </div>
      );
    }

    return (
      <div ref={parentRef} data-testid="conversation-scroll-container" tabIndex={0} role="region" aria-label="Lista de conversas" className="w-full h-full overflow-y-auto flex flex-col">
        <div
          style={{
            height: `${virtualizer.getTotalSize()}px`,
            width: '100%',
            position: 'relative',
          }}
        >
          {virtualizer.getVirtualItems().map((virtualItem) => {
            const conversation = visibleConversations[virtualItem.index];
            const isSelected = selectedConversation?.id === conversation.id;

            return (
              <div
                key={virtualItem.key}
                data-index={virtualItem.index}
                ref={virtualizer.measureElement}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  transform: `translateY(${virtualItem.start}px)`,
                }}
              >
                <ConversationContextMenu
                  conversation={conversation}
                  currentUserId={currentUserId}
                  onViewProfile={() => onViewProfile(conversation)}
                  onAssignConversation={(assigneeId) => onAssignConversation(conversation.id, assigneeId)}
                  onUnassignConversation={() => onUnassignConversation(conversation.id)}
                  onCloseConversation={() => onCloseConversation(conversation.id)}
                  onReopenConversation={() => onReopenConversation(conversation.id)}
                  onDeleteConversation={() => onDeleteConversation(conversation.id)}
                  onMarkAsRead={() => onMarkAsRead(conversation.id)}
                  onMarkAsUnread={() => onMarkAsUnread(conversation.id)}
                >
                  <div
                    onClick={() => {
                      if (selectionMode && onToggleSelect) {
                        onToggleSelect(conversation.id);
                      } else {
                        onSelectConversation(conversation);
                      }
                    }}
                    className={`relative p-4 cursor-pointer border-b border-border/60 transition-colors duration-150 min-w-0 ${
                      isSelected
                        ? 'bg-accent/60 border-l-2 border-l-primary'
                        : 'border-l-2 border-l-transparent hover:bg-accent/40 hover:border-l-primary/40'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      {/* Checkbox visivel apenas no modo selecao */}
                      {selectionMode && (
                        <div className="flex-shrink-0 pt-0.5">
                          <Checkbox
                            checked={selectedIds.includes(conversation.id)}
                            onCheckedChange={() => onToggleSelect?.(conversation.id)}
                            onClick={(e) => e.stopPropagation()}
                            aria-label={`Selecionar conversa de ${conversation.contacts_crmecoup?.name || conversation.contact_id.slice(0, 8)}`}
                          />
                        </div>
                      )}
                      <div className="flex-shrink-0">
                        <ContactAvatar
                          contactId={conversation.contacts_crmecoup?.id}
                          contactName={conversation.contacts_crmecoup?.name}
                          contactPhone={conversation.contacts_crmecoup?.phone}
                          contactEmail={conversation.contacts_crmecoup?.email}
                          contactInstagramId={conversation.contacts_crmecoup?.instagram_id}
                          channelId={conversation.channel_id ?? undefined}
                          cachedAvatarUrl={conversation.contacts_crmecoup?.avatar_url}
                          cachedPreviewUrl={conversation.contacts_crmecoup?.avatar_preview_url}
                          avatarCachedAt={conversation.contacts_crmecoup?.avatar_cached_at}
                          channelProvider={conversation.channels_crmecoup?.provider}
                          size="lg"
                        />
                      </div>
                        
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between mb-1">
                          <div className="flex items-center gap-2 flex-1 min-w-0">
                            {/* Fase 70-02: badge numérico de não-lidas (per-user), layout normal */}
                            {((conversation.unread_count ?? 0) > 0 || conversation.is_read === false) && (
                              (conversation.unread_count ?? 0) > 0 ? (
                                <Badge
                                  variant="default"
                                  className="h-4 min-w-4 px-1 text-[10px] font-bold leading-none flex-shrink-0 bg-primary text-primary-foreground"
                                  aria-label={`${conversation.unread_count} mensagens não lidas`}
                                  data-testid="unread-badge"
                                >
                                  {(conversation.unread_count ?? 0) > 99 ? '99+' : conversation.unread_count}
                                </Badge>
                              ) : (
                                <span
                                  className="h-2 w-2 flex-shrink-0 rounded-full bg-primary"
                                  aria-label="Mensagem não lida"
                                />
                              )
                            )}
                            <span className={`truncate text-sm tracking-tight ${((conversation.unread_count ?? 0) > 0 || conversation.is_read === false) ? 'font-semibold text-foreground' : 'font-medium text-foreground/90'}`}>
                              {conversation.contacts_crmecoup?.name ||
                               conversation.contacts_crmecoup?.email ||
                               conversation.contacts_crmecoup?.phone ||
                               `Contato ${conversation.contact_id.slice(0, 8)}`}
                            </span>
                            {conversation.assignee_id && (
                              <span
                                className={`badge-uppercase text-[9px] ${
                                  conversation.assignee_id === currentUserId
                                    ? 'bg-primary/15 text-primary-accessible'
                                    : 'bg-muted text-muted-foreground'
                                }`}
                              >
                                {conversation.assignee_id === currentUserId ? "minha" : "atribuida"}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 flex-shrink-0">
                            <ConversationStateBadge conversation={conversation} orgHasAi={orgHasAi} size="sm" />
                            <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                              {formatTime(conversation.last_message?.created_at || conversation.updated_at)}
                            </span>
                          </div>
                        </div>

                        {(conversation.deal || conversation.assignee) && (
                          <div className="flex items-center gap-2 flex-wrap mb-1">
                            {conversation.deal?.stage_name && (
                              <div className="flex items-center gap-1">
                                <Target className="w-2.5 h-2.5 text-info" />
                                <span className="text-[11px] text-muted-foreground">
                                  {conversation.deal.stage_name}
                                </span>
                              </div>
                            )}
                            {conversation.deal?.value && (
                              <div className="flex items-center gap-1">
                                <DollarSign className="w-2.5 h-2.5 text-success" />
                                <span className="text-[11px] font-mono tabular-nums text-success">
                                  {formatCurrency(conversation.deal.value)}
                                </span>
                              </div>
                            )}
                            {conversation.assignee && (
                              <div className="flex items-center gap-1">
                                <User className="w-2.5 h-2.5 text-muted-foreground" />
                                <span className="text-[11px] text-muted-foreground">
                                  {conversation.assignee.nome}
                                </span>
                              </div>
                            )}
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-2">
                          <p className={`text-xs truncate flex-1 ${!conversation.is_read ? 'text-foreground/80 font-medium' : 'text-muted-foreground'}`}>
                            {/^\[template:[a-z0-9_]+\]$/.test(conversation.last_message?.body || '')
                              ? '📋 Modelo oficial enviado'
                              : conversation.last_message?.body || 'Nova conversa'}
                          </p>
                          <div className="flex items-center gap-1 flex-shrink-0">
                            <span className={`h-1.5 w-1.5 rounded-full ${getStatusColor(conversation.status)}`} />
                            <span className="text-[10px] text-muted-foreground tracking-wide">
                              {getStatusText(conversation.status).toLowerCase()}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </ConversationContextMenu>
              </div>
            );
          })}
        </div>
        {/* Fase 70-03: sentinela para IntersectionObserver (dispara loadMore ao rolar) */}
        {hasMore && (
          <div ref={loadMoreRef} data-testid="load-more-sentinel" className="flex items-center justify-center py-3 text-xs text-muted-foreground">
            {loadingMore ? (
              <span className="animate-pulse">carregando mais...</span>
            ) : (
              <span className="opacity-50">rolar para carregar mais</span>
            )}
          </div>
        )}
      </div>
    );
  };

  if (loading) {
    return (
      <Card className="h-full">
        <CardContent className="p-4">
          <div className="flex items-center justify-center h-32">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="h-full flex flex-col w-full max-w-full">
      <CardHeader className="pb-3 flex-shrink-0">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <CardTitle className="text-base font-semibold tracking-tight">conversas</CardTitle>
            <span className="font-mono text-[10px] tabular-nums text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
              {conversationCounts?.total || 0}
            </span>
            {/* Modo selecao ativo: contador + cancelar */}
            {selectionMode && (
              <span className="text-xs text-muted-foreground">
                {selectedIds.length} selecionada{selectedIds.length !== 1 ? 's' : ''}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            {/* Botao Selecionar — apenas quando onToggleSelectionMode fornecido (admin/owner) */}
            {onToggleSelectionMode && (
              <Button
                size="sm"
                variant={selectionMode ? "default" : "ghost"}
                onClick={onToggleSelectionMode}
                className="h-8 px-2 text-xs"
                title={selectionMode ? "Cancelar selecao" : "Selecionar conversas"}
                aria-label={selectionMode ? "Cancelar selecao" : "Selecionar conversas"}
              >
                {selectionMode ? <X className="w-4 h-4" /> : <CheckSquare className="w-4 h-4" />}
              </Button>
            )}
            <Button
              size="sm"
              onClick={() => setCreateDialogOpen(true)}
              className="h-8 w-8 p-0"
              title="Iniciar nova conversa"
              aria-label="Iniciar nova conversa"
            >
              <Plus className="w-4 h-4" />
            </Button>
          </div>
        </div>

        <div className="mb-3">
          <ConversationTabs
            conversations={conversations}
            currentUserId={currentUserId}
            activeTab={activeTab}
            onChange={setActiveTab}
            waitingCount={waitingCount}
          />
        </div>

        <ViewTabs
          activeViewId={activeViewId}
          onSelectView={(view) => {
            setActiveViewId(view?.id || null);
            if (view) {
              onFiltersChange(view.filters as unknown as ConversationFilter);
            }
          }}
          onFiltersChange={onFiltersChange}
          onSortChange={onSortChange}
        />

        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              placeholder="Buscar conversas..."
              value={searchTerm}
              onChange={(e) => onSearchChange(e.target.value)}
              className="pl-9 h-9 text-sm"
            />
          </div>
          <SaveViewDialog currentFilters={filters} currentSort={sort} />
          <UnifiedFilters
            filters={filters}
            onFiltersChange={onFiltersChange}
            sort={sort}
            onSortChange={onSortChange}
            channels={channels}
            members={members}
            currentUserId={currentUserId}
            conversationCounts={conversationCounts}
          />
        </div>
      </CardHeader>

      <CardContent className="flex-1 p-0 flex flex-col overflow-hidden w-full">
        {/* Fase 70-01: busca server-side quando query >= 3 chars */}
        {debouncedSearch.trim().length >= 3 ? (
          <div className="flex-1 overflow-y-auto">
            <ConversationListSearchResults
              query={debouncedSearch.trim()}
              onSelectResult={(conversationId) => {
                // Tentar encontrar no cache local primeiro
                const cachedConv = conversations.find((c) => c.id === conversationId);
                if (cachedConv) {
                  onSelectConversation(cachedConv);
                } else {
                  // Fallback: navegar via URL param (Inbox.tsx trata ?conversation=<id>)
                  const url = new URL(window.location.href);
                  url.searchParams.set('conversation', conversationId);
                  window.history.pushState({}, '', url.toString());
                  window.dispatchEvent(new PopStateEvent('popstate'));
                }
              }}
            />
          </div>
        ) : (
          renderConversationList(
            activeTab === 'mine'
              ? 'nenhuma conversa atribuída a você'
              : activeTab === 'queue'
              ? 'nenhuma conversa na fila'
              : 'nenhuma conversa ainda'
          )
        )}
      </CardContent>

      <CreateConversationDialog
        open={createDialogOpen}
        onOpenChange={setCreateDialogOpen}
        onConversationCreated={onConversationCreated}
      />
    </Card>
  );
};
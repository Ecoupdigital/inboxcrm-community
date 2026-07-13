import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { useToast } from "@/hooks/use-toast";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Conversation } from "@/hooks/useConversations";
import { Message } from "@/hooks/useMessages";
import { Upload } from "lucide-react";
import { CustomerProfile } from "./CustomerProfile";
import { ChatHeader } from "./ChatHeader";
import { HandoverBanner } from "./HandoverBanner";
import { ChatInput, ChatInputHandle } from "./ChatInput";
import type { TemplateMediaPick } from "./TemplatePicker";
import { MessageList, MessageListHandle } from "./MessageList";
import { ConversationSearch } from "./ConversationSearch";
import { ImageLightbox, LightboxImage } from "./ImageLightbox";

interface ChatAreaProps {
  conversation: Conversation;
  messages: Message[];
  loading: boolean;
  loadingMore?: boolean;
  hasMore?: boolean;
  onLoadMore?: () => void;
  onSendMessage: (body: string, file?: File, options?: { replyToId?: string; private?: boolean }) => void;
  onSendTemplateMedia?: (pick: TemplateMediaPick) => void;
  onReactMessage?: (message: Message, emoji?: string) => void;
  onForwardMessage?: (message: Message) => void;
  onEditMessage?: (message: Message) => void;
  onDeleteMessageForAll?: (message: Message) => void;
  onDeleteMessageLocal?: (message: Message) => void;
  onAssignConversation: (assigneeId: string) => void;
  onUnassignConversation: () => void;
  onCloseConversation: () => void;
  onReopenConversation: () => void;
  onDeleteConversation: () => void;
  onSnooze?: (until: string) => void;
  onUpdateStatus?: (status: string) => void;
  currentUserId?: string;
  forceShowProfile?: boolean;
  onProfileToggle?: (isOpen: boolean) => void;
  onRegisterSearchToggle?: (toggle: () => void) => void;
  slaThresholds?: { warningMinutes: number; breachMinutes: number };
  orgHasAi?: boolean;
  outsideWindow?: boolean;
  onSelectTemplate?: () => void;
  onBack?: () => void;
}

export function ChatArea({
  conversation,
  messages,
  loading,
  loadingMore = false,
  hasMore = false,
  onLoadMore,
  onSendMessage,
  onSendTemplateMedia,
  onReactMessage,
  onForwardMessage,
  onEditMessage,
  onDeleteMessageForAll,
  onDeleteMessageLocal,
  onAssignConversation,
  onUnassignConversation,
  onCloseConversation,
  onReopenConversation,
  onDeleteConversation,
  onSnooze,
  onUpdateStatus,
  currentUserId,
  forceShowProfile = false,
  onProfileToggle,
  onRegisterSearchToggle,
  slaThresholds,
  orgHasAi = false,
  outsideWindow = false,
  onSelectTemplate,
  onBack,
}: ChatAreaProps) {
  const [showCustomerProfile, setShowCustomerProfile] = useState(false);
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);

  // Fase 90.5: já mandamos template depois da última mensagem do lead?
  // (template não reabre a janela; evita o time reenviar achando que falhou)
  const templatePendingReply = useMemo(() => {
    if (!outsideWindow) return false;
    const lastIn = conversation?.last_inbound_message_at
      ? new Date(conversation.last_inbound_message_at).getTime()
      : 0;
    return messages.some(
      (m) =>
        m.direction === 'out' &&
        (m.metadata_json as Record<string, unknown> | null | undefined)?.template_used &&
        new Date(m.created_at).getTime() > lastIn
    );
  }, [outsideWindow, conversation?.last_inbound_message_at, messages]);
  const messageListRef = useRef<MessageListHandle>(null);
  const chatInputRef = useRef<ChatInputHandle>(null);
  const [isDragging, setIsDragging] = useState(false);
  const dragCounterRef = useRef(0);
  const { toast } = useToast();

  // In-conversation search state
  const [showSearch, setShowSearch] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);

  // Lightbox state
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);

  // Compute list of images in the conversation for lightbox navigation
  const conversationImages = useMemo<LightboxImage[]>(() => {
    return messages
      .filter((m) => {
        if (!m.media_url) return false;
        const mt = (m.media_type || '').toLowerCase();
        if (mt.includes('image') || mt === 'sticker') return true;
        const ext = m.media_url.split('?')[0].split('.').pop()?.toLowerCase();
        return ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg'].includes(ext || '');
      })
      .map((m) => ({ url: m.media_url!, messageId: m.id }));
  }, [messages]);

  const handleImageClick = useCallback((messageId: string) => {
    const idx = conversationImages.findIndex((img) => img.messageId === messageId);
    if (idx >= 0) {
      setLightboxIndex(idx);
      setLightboxOpen(true);
    }
  }, [conversationImages]);

  const handleLightboxClose = useCallback(() => setLightboxOpen(false), []);

  const handleScrollToMessageNotFound = useCallback(() => {
    toast({
      title: "Mensagem não encontrada",
      description: "A mensagem original não está carregada nesta conversa.",
      variant: "default",
    });
  }, [toast]);

  // Stable callbacks for sub-components (prevent memo-breaking re-renders)
  const handleToggleProfile = useCallback(() => {
    setShowCustomerProfile(prev => {
      const newState = !prev;
      onProfileToggle?.(newState);
      return newState;
    });
  }, [onProfileToggle]);

  const handleReply = useCallback((m: Message) => setReplyingTo(m), []);
  const handleCancelReply = useCallback(() => setReplyingTo(null), []);
  const handleScrollToBottom = useCallback(() => messageListRef.current?.scrollToBottom(), []);

  // Search: compute match indices into messages array
  const searchMatches = useMemo(() => {
    if (!searchTerm || searchTerm.length < 2) return [];
    const term = searchTerm.toLowerCase();
    const matchIndices: number[] = [];
    messages.forEach((msg, idx) => {
      if (msg.body && msg.body.toLowerCase().includes(term)) {
        matchIndices.push(idx);
      }
    });
    return matchIndices;
  }, [messages, searchTerm]);

  const handleSearch = useCallback((term: string) => {
    setSearchTerm(term);
    setActiveMatchIndex(0);
  }, []);

  const handleSearchClose = useCallback(() => {
    setShowSearch(false);
    setSearchTerm('');
    setActiveMatchIndex(0);
  }, []);

  const handleSearchPrev = useCallback(() => {
    setActiveMatchIndex((prev) => (prev > 0 ? prev - 1 : searchMatches.length - 1));
  }, [searchMatches.length]);

  const handleSearchNext = useCallback(() => {
    setActiveMatchIndex((prev) => (prev < searchMatches.length - 1 ? prev + 1 : 0));
  }, [searchMatches.length]);

  const handleToggleSearch = useCallback(() => {
    setShowSearch((prev) => {
      if (prev) {
        setSearchTerm('');
        setActiveMatchIndex(0);
      }
      return !prev;
    });
  }, []);

  // Register search toggle callback for parent (keyboard shortcuts)
  useEffect(() => {
    onRegisterSearchToggle?.(handleToggleSearch);
  }, [onRegisterSearchToggle, handleToggleSearch]);

  // Reset search on conversation change
  useEffect(() => {
    setShowSearch(false);
    setSearchTerm('');
    setActiveMatchIndex(0);
  }, [conversation.id]);

  // Drag & drop handlers
  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current++;
    if (e.dataTransfer.types.includes('Files')) {
      setIsDragging(true);
    }
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current--;
    if (dragCounterRef.current === 0) {
      setIsDragging(false);
    }
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    dragCounterRef.current = 0;

    const files = e.dataTransfer.files;
    if (!files || files.length === 0) return;

    // Accept only 1 file (first one)
    const file = files[0];
    chatInputRef.current?.setFileFromDrop(file);
  }, []);

  // Calculate unread count: consecutive incoming non-read messages from the end
  const unreadCount = useMemo(() => {
    if (!messages || messages.length === 0) return 0;
    let count = 0;
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.direction === 'in' && m.status !== 'read') {
        count++;
      } else if (m.direction === 'in' && m.status === 'read') {
        break;
      }
      // Outgoing messages don't interrupt the count
    }
    return count;
  }, [messages]);

  // Respond to forceShowProfile
  useEffect(() => {
    if (forceShowProfile && !showCustomerProfile) {
      setShowCustomerProfile(true);
      onProfileToggle?.(true);
    }
  }, [forceShowProfile, showCustomerProfile, onProfileToggle]);

  return (
    <div className="h-full flex">
      {/* Chat Area Principal */}
      <Card
        className={`shadow-soft flex flex-col transition-all duration-300 ${showCustomerProfile ? 'w-full lg:w-2/3' : 'w-full'} relative`}
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
      >
        {/* Drag & drop overlay */}
        {isDragging && (
          <div className="absolute inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm border-2 border-dashed border-primary rounded-lg">
            <div className="flex flex-col items-center gap-2 text-primary">
              <Upload className="w-10 h-10 animate-bounce" />
              <p className="text-sm font-medium">solte o arquivo aqui</p>
            </div>
          </div>
        )}

        <ChatHeader
          conversation={conversation}
          currentUserId={currentUserId}
          showCustomerProfile={showCustomerProfile}
          onToggleProfile={handleToggleProfile}
          onAssignConversation={onAssignConversation}
          onUnassignConversation={onUnassignConversation}
          onCloseConversation={onCloseConversation}
          onReopenConversation={onReopenConversation}
          onDeleteConversation={onDeleteConversation}
          onToggleSearch={handleToggleSearch}
          showSearch={showSearch}
          onSnooze={onSnooze}
          onUpdateStatus={onUpdateStatus}
          slaThresholds={slaThresholds}
          orgHasAi={orgHasAi}
          onBack={onBack}
        />

        {/* Banner de handover: aparece quando IA passou para humano e humano ainda nao respondeu */}
        <HandoverBanner conversation={conversation} />

        {/* In-conversation search bar */}
        {showSearch && (
          <ConversationSearch
            onSearch={handleSearch}
            onClose={handleSearchClose}
            onPrev={handleSearchPrev}
            onNext={handleSearchNext}
            activeMatch={searchMatches.length > 0 ? activeMatchIndex + 1 : 0}
            totalMatches={searchMatches.length}
          />
        )}

        {/* Messages — extracted to MessageList */}
        <MessageList
          ref={messageListRef}
          messages={messages}
          conversation={conversation}
          currentUserId={currentUserId}
          loading={loading}
          loadingMore={loadingMore}
          hasMore={hasMore}
          onLoadMore={onLoadMore}
          onReply={handleReply}
          onReact={onReactMessage}
          onForward={onForwardMessage}
          onEdit={onEditMessage}
          onDeleteForAll={onDeleteMessageForAll}
          onDeleteLocal={onDeleteMessageLocal}
          onScrollToMessageNotFound={handleScrollToMessageNotFound}
          unreadCount={unreadCount}
          searchTerm={searchTerm}
          searchMatchMessageIds={searchMatches.map(idx => messages[idx]?.id).filter(Boolean)}
          activeSearchMessageId={searchMatches.length > 0 ? messages[searchMatches[activeMatchIndex]]?.id : undefined}
          onImageClick={handleImageClick}
        />

        {/* Banner janela 24h WhatsApp Cloud/Gupshup.
            Fase 90.5: template enviado NÃO reabre a janela — só a resposta do
            cliente reabre. Quando já existe template enviado após a última
            mensagem do lead, o banner explica que é espera, não ação. */}
        {outsideWindow && (
          <div className="bg-yellow-50 border-t border-yellow-200 p-3 text-sm text-yellow-900 flex items-center justify-between gap-3 dark:bg-yellow-950/30 dark:border-yellow-800 dark:text-yellow-200">
            <span>
              {templatePendingReply
                ? 'Template enviado. A janela de 24h só reabre quando o cliente responder — até lá, apenas templates ou notas internas.'
                : 'Janela 24h da Meta expirada. Use um template aprovado para reativar a conversa.'}
            </span>
            <Button size="sm" variant="outline" onClick={onSelectTemplate} className="shrink-0">
              Selecionar template
            </Button>
          </div>
        )}

        {/* Message Input — extracted to ChatInput */}
        <ChatInput
          ref={chatInputRef}
          conversationId={conversation.id}
          conversationStatus={conversation.status}
          currentUserId={currentUserId}
          contactId={conversation.contact_id}
          contactName={conversation.contacts_crmecoup?.name}
          contactData={{
            name: conversation.contacts_crmecoup?.name,
            phone: conversation.contacts_crmecoup?.phone,
            email: conversation.contacts_crmecoup?.email,
          }}
          assigneeId={conversation.assignee_id ?? undefined}
          replyingTo={replyingTo}
          onCancelReply={handleCancelReply}
          onSendMessage={onSendMessage}
          onSendTemplateMedia={onSendTemplateMedia}
          onScrollToBottom={handleScrollToBottom}
          onReopenConversation={onReopenConversation}
          blockFreeSend={outsideWindow}
          onSelectTemplate={onSelectTemplate}
        />
      </Card>

      {/* Image Lightbox */}
      <ImageLightbox
        images={conversationImages}
        initialIndex={lightboxIndex}
        open={lightboxOpen}
        onClose={handleLightboxClose}
      />

      {/* Sidebar do Perfil do Cliente */}
      {showCustomerProfile && (
        <div className="hidden lg:block lg:w-1/3 border-l border-border bg-background">
          <CustomerProfile
            contactId={conversation.contact_id}
            open={true}
            onOpenChange={() => {}}
            sidebarMode={true}
            conversation={conversation}
            onAssignConversation={onAssignConversation}
            onUnassignConversation={onUnassignConversation}
          />
        </div>
      )}
    </div>
  );
}

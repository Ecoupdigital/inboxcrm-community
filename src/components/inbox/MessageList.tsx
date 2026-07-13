import React, { useState, useRef, useEffect, useCallback, useMemo, useImperativeHandle } from "react";
import { CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  MessageSquare,
  ChevronDown,
  Loader2,
} from "lucide-react";
import { isSameDay } from "date-fns";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Conversation } from "@/hooks/useConversations";
import { Message } from "@/hooks/useMessages";
import { TypingIndicator } from "./TypingIndicator";
import { DateSeparator } from "./DateSeparator";
import { useTypingPresence } from "@/hooks/useTypingPresence";
import { MessageBubble } from "./MessageBubble";
import { ActivityMessage } from "./ActivityMessage";

export interface MessageListHandle {
  scrollToBottom: () => void;
  scrollToMessage: (messageId: string) => void;
}

interface MessageListProps {
  messages: Message[];
  conversation: Conversation;
  currentUserId?: string;
  loading: boolean;
  loadingMore?: boolean;
  hasMore?: boolean;
  onLoadMore?: () => void;
  onReply: (m: Message) => void;
  onReact?: (m: Message, emoji?: string) => void;
  onForward?: (m: Message) => void;
  onEdit?: (m: Message) => void;
  onDeleteForAll?: (m: Message) => void;
  onDeleteLocal?: (m: Message) => void;
  onScrollToMessageNotFound?: () => void;
  unreadCount?: number;
  searchTerm?: string;
  searchMatchMessageIds?: string[];
  activeSearchMessageId?: string;
  onImageClick?: (messageId: string) => void;
}

export const MessageList = React.memo(
  React.forwardRef<MessageListHandle, MessageListProps>(
    function MessageList(
      {
        messages,
        conversation,
        currentUserId,
        loading,
        loadingMore = false,
        hasMore = false,
        onLoadMore,
        onReply,
        onReact,
        onForward,
        onEdit,
        onDeleteForAll,
        onDeleteLocal,
        onScrollToMessageNotFound,
        unreadCount,
        searchTerm,
        activeSearchMessageId,
        onImageClick,
      },
      ref
    ) {
      const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
      const scrollButtonRef = useRef<HTMLDivElement>(null);
      const messagesContainerRef = useRef<HTMLDivElement>(null);
      const isNearBottomRef = useRef(true);
      const prevMessagesLenRef = useRef(0);
      const isInitialLoadRef = useRef(true);

      // Typing presence — internalized for TypingIndicator display
      const {
        typingUsers,
        isAnyoneTyping,
        isContactTyping,
        contactPresenceState,
      } = useTypingPresence({
        conversationId: conversation?.id,
        currentUserId,
        currentUserName: currentUserId === conversation?.assignee_id ? "Voce" : "Atendente",
      });

      // O(1) lookup for quoted messages
      const messagesById = useMemo(() => {
        const map = new Map<string, Message>();
        messages.forEach((m) => map.set(m.id, m));
        return map;
      }, [messages]);

      // Pre-process messages into virtualizable items (messages + date separators + unread divider)
      type VirtualItem =
        | { type: 'message'; message: Message; isGrouped: boolean }
        | { type: 'separator'; date: Date }
        | { type: 'unread-divider'; count: number };

      // Unread divider state: auto-dismiss after 5s, reset on conversation change
      const [showUnreadDivider, setShowUnreadDivider] = useState(true);

      useEffect(() => {
        setShowUnreadDivider(true);
      }, [conversation?.id]);

      useEffect(() => {
        if (unreadCount && unreadCount > 0 && showUnreadDivider) {
          const timer = setTimeout(() => setShowUnreadDivider(false), 5000);
          return () => clearTimeout(timer);
        }
      }, [unreadCount, showUnreadDivider]);

      const virtualItems = useMemo<VirtualItem[]>(() => {
        const items: VirtualItem[] = [];

        // Calculate unread divider position: count unreadCount incoming msgs from end
        let unreadDividerInserted = false;
        let unreadInsertBeforeIndex = -1;

        if (unreadCount && unreadCount > 0 && showUnreadDivider) {
          let incomingCount = 0;
          for (let i = messages.length - 1; i >= 0; i--) {
            if (messages[i].direction === 'in') {
              incomingCount++;
              if (incomingCount === unreadCount) {
                unreadInsertBeforeIndex = i;
                break;
              }
            }
          }
        }

        messages.forEach((message, index) => {
          const currentDate = new Date(message.created_at);
          const prevDate = index > 0 ? new Date(messages[index - 1].created_at) : null;
          const showDateSeparator = !prevDate || !isSameDay(currentDate, prevDate);

          if (showDateSeparator) {
            items.push({ type: 'separator', date: currentDate });
          }

          // Insert unread divider before first unread message
          if (!unreadDividerInserted && index === unreadInsertBeforeIndex) {
            items.push({ type: 'unread-divider', count: unreadCount! });
            unreadDividerInserted = true;
          }

          const prevMsg = index > 0 ? messages[index - 1] : null;
          const isGrouped = prevMsg
            && prevMsg.direction === message.direction
            && !showDateSeparator
            && (currentDate.getTime() - new Date(prevMsg.created_at).getTime()) < 2 * 60 * 1000;

          items.push({ type: 'message', message, isGrouped: !!isGrouped });
        });
        return items;
      }, [messages, unreadCount, showUnreadDivider]);

      // Virtualizer with dynamic height measurement
      const virtualizer = useVirtualizer({
        count: virtualItems.length,
        getScrollElement: () => messagesContainerRef.current,
        estimateSize: (index) => {
          const item = virtualItems[index];
          if (!item) return 60;
          if (item.type === 'separator') return 40;
          if (item.type === 'unread-divider') return 32;
          const msg = item.message;
          let height = 60; // base text message
          if (msg.media_url) {
            const mediaType = (msg.media_type || '').toLowerCase();
            if (mediaType.includes('image') || mediaType.includes('video')) height = 280;
            else if (mediaType.includes('audio') || mediaType === 'ptt') height = 80;
            else height = 80; // document
          }
          if (msg.reply_to_id) height += 60; // quoted
          if (msg.reactions && msg.reactions.length > 0) height += 30; // reactions
          return height;
        },
        overscan: 5,
        measureElement: (el) => {
          return el ? el.getBoundingClientRect().height : 0;
        },
      });

      // Helper to show/hide scroll button via DOM (no re-render)
      const setScrollButtonVisible = useCallback((visible: boolean) => {
        if (scrollButtonRef.current) {
          scrollButtonRef.current.style.display = visible ? 'flex' : 'none';
        }
      }, []);

      const scrollToBottom = useCallback(() => {
        if (virtualItems.length > 0) {
          virtualizer.scrollToIndex(virtualItems.length - 1, { align: 'end' });
        }
        setScrollButtonVisible(false);
        isNearBottomRef.current = true;
      }, [virtualItems.length, virtualizer, setScrollButtonVisible]);

      const scrollToBottomSmooth = useCallback(() => {
        if (virtualItems.length > 0) {
          virtualizer.scrollToIndex(virtualItems.length - 1, { align: 'end', behavior: 'smooth' });
        }
        setScrollButtonVisible(false);
        isNearBottomRef.current = true;
      }, [virtualItems.length, virtualizer, setScrollButtonVisible]);

      const scrollToMessage = useCallback((messageId: string) => {
        // Encontrar o index no virtualItems
        const targetIndex = virtualItems.findIndex(
          (item) => item.type === 'message' && item.message.id === messageId
        );

        if (targetIndex === -1) {
          // Mensagem nao carregada (paginacao anterior)
          onScrollToMessageNotFound?.();
          return;
        }

        virtualizer.scrollToIndex(targetIndex, { align: 'center', behavior: 'smooth' });

        // Flash highlight: setar id, limpar apos 1.5s
        setHighlightedMessageId(messageId);
        setTimeout(() => setHighlightedMessageId(null), 1500);
      }, [virtualItems, virtualizer, onScrollToMessageNotFound]);

      // Expose scrollToBottom and scrollToMessage to parent via ref
      useImperativeHandle(ref, () => ({
        scrollToBottom,
        scrollToMessage,
      }), [scrollToBottom, scrollToMessage]);

      // Smart scroll: check position + trigger load more
      const handleScroll = useCallback(() => {
        const container = messagesContainerRef.current;
        if (!container) return;

        const { scrollTop, scrollHeight, clientHeight } = container;
        const isNearBottom = scrollHeight - scrollTop - clientHeight < 100;
        isNearBottomRef.current = isNearBottom;
        setScrollButtonVisible(!isNearBottom && messages.length > 0);

        // Cursor-based load more: trigger when near top
        if (scrollTop < 80 && hasMore && !loadingMore && onLoadMore) {
          onLoadMore();
        }
      }, [messages.length, hasMore, loadingMore, onLoadMore, setScrollButtonVisible]);

      // Scroll to bottom on initial load (or to unread divider if present)
      useEffect(() => {
        if (!loading && messages.length > 0 && isInitialLoadRef.current) {
          isInitialLoadRef.current = false;
          requestAnimationFrame(() => {
            if (unreadCount && unreadCount > 0) {
              const dividerIndex = virtualItems.findIndex(item => item.type === 'unread-divider');
              if (dividerIndex !== -1) {
                virtualizer.scrollToIndex(dividerIndex, { align: 'start' });
                return;
              }
            }
            scrollToBottom();
          });
        }
      }, [loading, messages.length, scrollToBottom, unreadCount, virtualItems, virtualizer]);

      // Reset virtualizer and scroll when conversation changes
      useEffect(() => {
        isInitialLoadRef.current = true;
        prevMessagesLenRef.current = 0;
        setScrollButtonVisible(false);
        isNearBottomRef.current = true;
      }, [conversation?.id, setScrollButtonVisible]);

      // Auto-scroll only when near bottom and new messages arrive
      useEffect(() => {
        if (messages.length > prevMessagesLenRef.current && isNearBottomRef.current) {
          requestAnimationFrame(() => scrollToBottom());
        }
        prevMessagesLenRef.current = messages.length;
      }, [messages.length, scrollToBottom]);

      // Scroll position preservation after loading older messages (prepend)
      const prevVirtualItemsCountRef = useRef(virtualItems.length);
      const wasLoadingMoreRef = useRef(false);

      useEffect(() => {
        if (loadingMore) {
          // Mark that we are loading more — capture current state
          wasLoadingMoreRef.current = true;
          prevVirtualItemsCountRef.current = virtualItems.length;
        }
      }, [loadingMore, virtualItems.length]);

      useEffect(() => {
        // Detect prepend: items count grew while we were loading more
        const prevCount = prevVirtualItemsCountRef.current;
        const currentCount = virtualItems.length;
        if (wasLoadingMoreRef.current && !loadingMore && currentCount > prevCount) {
          const addedCount = currentCount - prevCount;
          wasLoadingMoreRef.current = false;
          prevVirtualItemsCountRef.current = currentCount;
          // Scroll to the item that was previously at the top to preserve position
          requestAnimationFrame(() => {
            virtualizer.scrollToIndex(addedCount, { align: 'start' });
          });
        } else if (!loadingMore) {
          prevVirtualItemsCountRef.current = currentCount;
        }
      }, [loadingMore, virtualItems.length, virtualizer]);

      // Search: scroll to active match
      useEffect(() => {
        if (!activeSearchMessageId) return;
        const vIdx = virtualItems.findIndex(
          (item) => item.type === 'message' && item.message.id === activeSearchMessageId
        );
        if (vIdx >= 0) {
          virtualizer.scrollToIndex(vIdx, { align: 'center', behavior: 'smooth' });
        }
      }, [activeSearchMessageId, virtualItems, virtualizer]);

      return (
        <CardContent
          ref={messagesContainerRef}
          data-testid="messages-scroll-container"
          tabIndex={0}
          role="region"
          aria-label="Mensagens da conversa"
          className="flex-1 p-4 overflow-y-auto"
          onScroll={handleScroll}
        >
          {loading && messages.length === 0 ? (
            <div className="flex items-center justify-center h-32">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
            </div>
          ) : messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-32 text-center">
              <MessageSquare className="w-8 h-8 text-muted-foreground/60 mb-2" />
              <p className="text-xs font-mono text-muted-foreground">
                // nenhuma mensagem ainda — comece a conversa
              </p>
            </div>
          ) : (
            <div
              style={{
                height: `${virtualizer.getTotalSize()}px`,
                width: '100%',
                position: 'relative',
              }}
            >
              {/* Load more indicator / button — positioned above virtual items */}
              {loadingMore ? (
                <div className="absolute top-0 left-0 right-0 flex items-center justify-center py-3 z-10">
                  <Loader2 className="w-4 h-4 animate-spin text-primary" />
                  <span className="ml-2 text-[11px] font-mono text-muted-foreground">// carregando mensagens anteriores...</span>
                </div>
              ) : hasMore && onLoadMore ? (
                <div className="absolute top-0 left-0 right-0 flex items-center justify-center py-2 z-10">
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-xs h-7"
                    data-testid="load-more-messages"
                    onClick={onLoadMore}
                  >
                    Carregar mensagens anteriores
                  </Button>
                </div>
              ) : null}

              {virtualizer.getVirtualItems().map((virtualRow) => {
                const item = virtualItems[virtualRow.index];
                if (!item) return null;

                return (
                  <div
                    key={virtualRow.key}
                    data-index={virtualRow.index}
                    ref={virtualizer.measureElement}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                  >
                    {item.type === 'unread-divider' ? (
                      <div className="flex items-center gap-3 py-1 px-4 select-none">
                        <div className="flex-1 h-px bg-primary/30" />
                        <span className="text-[11px] font-mono text-primary/70 whitespace-nowrap">
                          {item.count} {item.count === 1 ? 'mensagem não lida' : 'mensagens não lidas'}
                        </span>
                        <div className="flex-1 h-px bg-primary/30" />
                      </div>
                    ) : item.type === 'separator' ? (
                      <DateSeparator date={item.date} />
                    ) : item.type === 'message' && item.message.message_type === 'activity' ? (
                      <ActivityMessage message={item.message} />
                    ) : (
                      <MessageBubble
                        message={item.message}
                        isGrouped={item.isGrouped}
                        conversation={conversation}
                        currentUserId={currentUserId}
                        quotedMessage={item.message.reply_to_id ? messagesById.get(item.message.reply_to_id) : null}
                        isHighlighted={highlightedMessageId === item.message.id}
                        onScrollToMessage={scrollToMessage}
                        onReply={onReply}
                        onReact={onReact}
                        onForward={onForward}
                        onEdit={onEdit}
                        onDeleteForAll={onDeleteForAll}
                        onDeleteLocal={onDeleteLocal}
                        searchTerm={searchTerm}
                        isActiveSearchMatch={item.message.id === activeSearchMessageId}
                        onImageClick={onImageClick}
                      />
                    )}
                  </div>
                );
              })}

              {/* Typing indicator — positioned after last virtual item */}
              {isAnyoneTyping && (
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${virtualizer.getTotalSize()}px)`,
                  }}
                >
                  <TypingIndicator
                    contactName={
                      isContactTyping
                        ? `${conversation.contacts_crmecoup?.name || 'Contato'}${contactPresenceState === 'recording' ? ' (gravando audio)' : ''}`
                        : typingUsers[0]?.user_name || conversation.contacts_crmecoup?.name
                    }
                    isVisible={isAnyoneTyping}
                  />
                </div>
              )}
            </div>
          )}

          {/* Scroll to bottom button — uses ref for display toggle (no re-render) */}
          <div
            ref={scrollButtonRef}
            className="sticky bottom-2 flex justify-center z-10 pointer-events-none"
            style={{ display: 'none' }}
          >
            <Button
              size="sm"
              onClick={scrollToBottomSmooth}
              className="rounded-full shadow-glow bg-card border border-primary/40 text-primary hover:bg-primary hover:text-primary-foreground pointer-events-auto gap-1 transition-all"
              title="Ir para a ultima mensagem"
              aria-label="Ir para a ultima mensagem"
            >
              <ChevronDown className="w-4 h-4" />
            </Button>
          </div>
        </CardContent>
      );
    }
  )
);

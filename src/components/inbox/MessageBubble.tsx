import { AudioTranscribeButton } from './AudioTranscribeButton';
import React from "react";
import { FileText, Download, ExternalLink, Lock, XCircle, Bot } from "lucide-react";
import { Message } from "@/hooks/useMessages";
import { Conversation } from "@/hooks/useConversations";
import { ContactAvatar } from "@/components/ui/contact-avatar";
import { MessageContextMenu } from "./MessageContextMenu";
import { QuotedMessage } from "./QuotedMessage";
import { MessageReactionsBar } from "./MessageReactionsBar";
import { MessageStatusIndicator } from "./MessageStatusIndicator";
import AudioPlayer from "./AudioPlayer";
import { VCardPreview } from "./VCardPreview";
import { LocationPreview } from "./LocationPreview";
import { CloudTemplateMessagePreview } from "./CloudTemplateMessagePreview";
import { LinkPreviewCard } from './LinkPreviewCard';
import { useSignedMediaUrl } from '@/hooks/useSignedMediaUrl';

interface MessageBubbleProps {
  message: Message;
  isGrouped: boolean;
  conversation: Conversation;
  currentUserId?: string;
  quotedMessage?: Message | null;
  isHighlighted?: boolean;
  onScrollToMessage?: (messageId: string) => void;
  onReply: (m: Message) => void;
  onReact?: (m: Message, emoji?: string) => void;
  onForward?: (m: Message) => void;
  onEdit?: (m: Message) => void;
  onDeleteForAll?: (m: Message) => void;
  onDeleteLocal?: (m: Message) => void;
  searchTerm?: string;
  isActiveSearchMatch?: boolean;
  onImageClick?: (messageId: string) => void;
}

const getMediaTypeFromUrl = (url: string) => {
  const clean = url.split('?')[0];
  const extension = clean.split('.').pop()?.toLowerCase();
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg'].includes(extension || '')) {
    return 'image';
  } else if (['mp4', 'avi', 'mov', 'wmv', 'mkv', 'webm', 'm4v'].includes(extension || '')) {
    return 'video';
  } else if (['mp3', 'wav', 'ogg', 'oga', 'aac', 'm4a', 'opus', 'flac'].includes(extension || '')) {
    return 'audio';
  } else {
    return 'document';
  }
};

const resolveMediaType = (message: Message): 'image' | 'video' | 'audio' | 'document' => {
  const raw = message.media_type;
  if (raw) {
    const lower = raw.toLowerCase();
    if (lower.includes('image') || lower === 'sticker') return 'image';
    if (lower.includes('video')) return 'video';
    if (lower.includes('audio') || lower === 'ptt' || lower === 'myaudio' || lower === 'voice') return 'audio';
    if (lower.includes('document') || lower === 'file') return 'document';
  }
  if (message.media_url) {
    return getMediaTypeFromUrl(message.media_url);
  }
  return 'document';
};

const isAIMessage = (message: Message) => {
  if (message.direction !== 'out') return false;
  // Marcador canônico: automação/IA grava metadata_json.automation_sent = true.
  if (message.metadata_json?.automation_sent === true) return true;
  // Fallback legado: mensagens antigas traziam 🤖 no início do corpo.
  return !!message.body?.startsWith('\u{1F916} ');
};

const isPrivateNote = (message: Message) => !!message.private;

const formatTime = (dateString: string) => {
  return new Date(dateString).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit'
  });
};

// Render WhatsApp-style formatting: *bold*, _italic_, ~strikethrough~, ```monospace```
const renderFormattedText = (text: string) => {
  if (!text) return text;

  const parts: (string | JSX.Element)[] = [];
  let key = 0;

  const patterns = [
    { regex: /```(.*?)```/gs, render: (match: string) => <code key={key++} className="bg-background/20 px-1 rounded text-xs font-mono">{match}</code> },
    { regex: /\*([^*]+)\*/g, render: (match: string) => <strong key={key++}>{match}</strong> },
    { regex: /_([^_]+)_/g, render: (match: string) => <em key={key++}>{match}</em> },
    { regex: /~([^~]+)~/g, render: (match: string) => <s key={key++}>{match}</s> },
  ];

  const result = text;
  const elements: { start: number; end: number; element: JSX.Element }[] = [];

  for (const { regex, render } of patterns) {
    let match;
    const r = new RegExp(regex.source, regex.flags);
    while ((match = r.exec(result)) !== null) {
      elements.push({
        start: match.index,
        end: match.index + match[0].length,
        element: render(match[1]),
      });
    }
  }

  if (elements.length === 0) return text;

  elements.sort((a, b) => a.start - b.start);
  const nonOverlapping: typeof elements = [];
  let lastEnd = 0;
  for (const el of elements) {
    if (el.start >= lastEnd) {
      nonOverlapping.push(el);
      lastEnd = el.end;
    }
  }

  let pos = 0;
  for (const el of nonOverlapping) {
    if (el.start > pos) {
      parts.push(result.slice(pos, el.start));
    }
    parts.push(el.element);
    pos = el.end;
  }
  if (pos < result.length) {
    parts.push(result.slice(pos));
  }

  return <>{parts}</>;
};

function renderMessageContent(message: Message, conversation: Conversation, quotedMessage?: Message | null, onScrollToMessage?: (messageId: string) => void, options?: { searchTerm?: string; onImageClick?: (messageId: string) => void; signedMediaUrl?: string }) {
  if (message.deleted_at) {
    return (
      <p className="text-sm italic opacity-60">
        {"\u{1F6AB}"} Mensagem apagada
      </p>
    );
  }

  const displayBody = message.body?.startsWith('\u{1F916} ')
    ? message.body.replace(/^\u{1F916} /u, '')
    : message.body;

  const quotedBlock = message.reply_to_id ? (
    <QuotedMessage
      quoted={quotedMessage ?? null}
      isOwnBubble={message.direction === 'out'}
      senderName={conversation.contacts_crmecoup?.name}
      onScrollToMessage={onScrollToMessage}
    />
  ) : null;

  // Template WhatsApp Cloud: messages.body guarda só o marcador `[template:nome]`; o texto
  // real é renderizado pela Meta no envio. Reconstruímos o conteúdo pelo nome pra não exibir
  // o marcador cru no inbox. Só outbound (templates são sempre enviados por nós).
  const templateMatch = message.direction === 'out'
    ? message.body?.match(/^\[template:([a-z0-9_]+)\]$/)
    : null;
  if (templateMatch) {
    return (
      <>
        {quotedBlock}
        <CloudTemplateMessagePreview templateName={templateMatch[1]} />
      </>
    );
  }

  // === Fase 10: Rich message types (antes de media_url) ===

  // vCard preview
  const isVCard = message.media_type === 'vcard'
    || message.media_type === 'contact'
    || (message.body && message.body.includes('BEGIN:VCARD'));

  if (isVCard && message.body) {
    return (
      <>
        {quotedBlock}
        <VCardPreview body={message.body} isOwnBubble={message.direction === 'out'} />
      </>
    );
  }

  // Location preview
  const isLocation = message.media_type === 'location'
    || (message.body && /^-?\d+\.?\d*\s*,\s*-?\d+\.?\d*$/.test(message.body.trim()))
    || (message.body && message.body.includes('maps.google.com'));

  if (isLocation && message.body) {
    return (
      <>
        {quotedBlock}
        <LocationPreview body={message.body} isOwnBubble={message.direction === 'out'} />
      </>
    );
  }

  if (message.media_url) {
    const mediaType = resolveMediaType(message);
    // Fase 83-01: usa o signed URL resolvido (via edge) quando disponível; enquanto
    // resolve / em fallback, usa o media_url legado (público ainda funciona pré-flip).
    const mediaSrc = options?.signedMediaUrl ?? message.media_url;

    return (
      <div className="space-y-2">
        {quotedBlock}
        <div className="rounded-lg overflow-hidden bg-background/10">
          {mediaType === 'image' && (
            <img
              src={mediaSrc}
              alt="Imagem enviada"
              loading="lazy"
              decoding="async"
              width={320}
              height={240}
              className="max-w-full h-auto max-h-64 object-cover cursor-pointer bg-muted"
              onClick={() => options?.onImageClick?.(message.id)}
            />
          )}
          {mediaType === 'video' && (
            <video
              controls
              className="max-w-full h-auto max-h-64"
              preload="metadata"
            >
              <source src={mediaSrc} />
              Seu navegador n&atilde;o suporta o elemento de v&iacute;deo.
            </video>
          )}
          {mediaType === 'audio' && message.media_url && (
            <>
              <AudioPlayer
                src={mediaSrc}
                variant={message.direction === 'out' ? 'sent' : 'received'}
              />
              {/* Fase 76-06: transcrever áudio sob demanda */}
              <AudioTranscribeButton audioUrl={mediaSrc} />
            </>
          )}
          {mediaType === 'document' && (() => {
            const url = mediaSrc || '';
            // Nome/extensão derivam do media_url original (o signed URL tem o mesmo path + query).
            const cleanUrl = (message.media_url || '').split('?')[0];
            const isPdf = cleanUrl.toLowerCase().endsWith('.pdf');
            const fileName = decodeURIComponent(cleanUrl.split('/').pop() || 'Documento');

            if (isPdf) {
              return (
                <div className="space-y-2">
                  <div className="rounded-md overflow-hidden border border-border/40 bg-background/10">
                    <iframe
                      src={`${url}#toolbar=0&navpanes=0`}
                      title={fileName}
                      className="w-full bg-white"
                      style={{ height: 240 }}
                      loading="lazy"
                    />
                  </div>
                  <div className="flex items-center gap-2 px-1">
                    <FileText className="w-4 h-4 text-destructive/80 flex-shrink-0" />
                    <span className="text-xs font-mono truncate flex-1 text-muted-foreground">{fileName}</span>
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-muted-foreground hover:text-primary transition-colors"
                      title="Abrir em nova aba"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <a
                      href={url}
                      download={fileName}
                      className="text-muted-foreground hover:text-primary transition-colors"
                      title="Baixar"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              );
            }

            return (
              <div className="p-3 flex items-center gap-3">
                <FileText className="w-8 h-8" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{fileName}</p>
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-primary hover:underline"
                  >
                    Clique para abrir
                  </a>
                </div>
              </div>
            );
          })()}
        </div>

        {displayBody
          && displayBody !== `Arquivo: ${message.media_url.split('/').pop()}`
          && !/^(\u{1F4CE} M\u00eddia|\u{1F3B5} \u00c1udio|\u{1F4F7} Imagem|\u{1F3A5} V\u00eddeo|\u{1F4C4} Documento)(\s*\(carregando\.\.\.\))?$/u.test(displayBody.trim()) && (
          <p className="text-sm">{displayBody}</p>
        )}
        {message.link_preview && Array.isArray(message.link_preview) && message.link_preview.length > 0 && (
          <LinkPreviewCard
            previews={message.link_preview}
            isOwnMessage={message.direction === 'out'}
          />
        )}
      </div>
    );
  }

  return (
    <>
      {quotedBlock}
      <p className="text-sm whitespace-pre-wrap">
        {options?.searchTerm && options.searchTerm.length >= 2
          ? highlightSearchTerm(displayBody || '', options.searchTerm)
          : renderFormattedText(displayBody || '')}
      </p>
      {message.link_preview && Array.isArray(message.link_preview) && message.link_preview.length > 0 && (
        <LinkPreviewCard
          previews={message.link_preview}
          isOwnMessage={message.direction === 'out'}
        />
      )}
    </>
  );
}

function highlightSearchTerm(text: string, term: string): React.ReactNode {
  if (!term || term.length < 2) return text;
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(regex);
  return (
    <>
      {parts.map((part, i) =>
        regex.test(part) ? (
          <mark key={i} className="bg-yellow-300/60 text-inherit rounded-sm px-0.5">{part}</mark>
        ) : (
          part
        )
      )}
    </>
  );
}

export const MessageBubble = React.memo(function MessageBubble({
  message,
  isGrouped,
  conversation,
  currentUserId,
  quotedMessage,
  isHighlighted,
  onScrollToMessage,
  onReply,
  onReact,
  onForward,
  onEdit,
  onDeleteForAll,
  onDeleteLocal,
  searchTerm,
  isActiveSearchMatch,
  onImageClick,
}: MessageBubbleProps) {
  // Fase 83-01: resolve signed URL da mídia (server-side, org-escopado). No-op p/ mensagens sem mídia.
  const { url: signedMediaUrl } = useSignedMediaUrl(message);
  return (
    <div
      className={`flex gap-2 ${message.direction === 'out' ? 'justify-end' : 'justify-start'} ${isGrouped ? 'pt-0.5' : 'pt-2'}`}
    >
      {/* Avatar for incoming messages -- hidden when grouped */}
      {message.direction === 'in' && (
        isGrouped ? (
          <div className="w-8 flex-shrink-0" />
        ) : (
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
            size="sm"
            className="flex-shrink-0 mt-1"
          />
        )
      )}

      <MessageContextMenu
        message={message}
        isCloudChannel={conversation?.channels_crmecoup?.type === 'whatsapp_cloud'}
        isGupshupChannel={conversation?.channels_crmecoup?.type === 'whatsapp_gupshup'}
        onReply={onReply}
        onReact={(m) => onReact?.(m)}
        onForward={(m) => onForward?.(m)}
        onEdit={(m) => onEdit?.(m)}
        onDeleteForAll={(m) => onDeleteForAll?.(m)}
        onDeleteLocal={(m) => onDeleteLocal?.(m)}
      >
        <div
          className={`max-w-[70%] rounded-md p-3 cursor-context-menu transition-colors duration-[1500ms] ${
            isActiveSearchMatch ? 'ring-2 ring-yellow-400/80' : ''
          } ${
            isHighlighted ? 'ring-2 ring-primary/40 bg-primary/10' : ''
          } ${
            message.status === 'failed' && message.direction === 'out'
              ? 'bg-destructive/15 text-foreground border-2 border-destructive'
              : isPrivateNote(message)
                ? 'bg-amber-100 dark:bg-amber-900/30 text-amber-900 dark:text-amber-100 border border-amber-300/60'
                : message.direction === 'out'
                  ? isAIMessage(message)
                    ? 'bg-primary/80 text-primary-foreground border border-primary/40'
                    : 'bg-primary text-primary-foreground'
                  : 'bg-muted text-foreground border border-border/40'
          }`}
        >
          {isPrivateNote(message) && (
            <div className="flex items-center gap-1 mb-1">
              <Lock className="w-3 h-3 text-amber-600 dark:text-amber-400" />
              <span className="text-[10px] font-medium text-amber-600 dark:text-amber-400">nota interna</span>
            </div>
          )}
          {isAIMessage(message) && !isPrivateNote(message) && (
            <div className="inline-flex items-center gap-1 mb-1.5 px-1.5 py-0.5 rounded-full bg-background/25 backdrop-blur-sm">
              <Bot className="w-3 h-3" aria-hidden />
              <span className="text-[10px] font-semibold uppercase tracking-wide">IA</span>
            </div>
          )}
          {renderMessageContent(message, conversation, quotedMessage, onScrollToMessage, { searchTerm, onImageClick, signedMediaUrl })}

          {/* Fase 5: Badges Encaminhada + Editada */}
          {!message.deleted_at && (message.is_forwarded || message.edited_at) && (
            <div className="mt-1 flex items-center gap-2 text-[10px] opacity-70">
              {message.is_forwarded && (
                <span className="flex items-center gap-0.5 italic">
                  {"\u2197"} Encaminhada
                </span>
              )}
              {message.edited_at && <span className="italic">Editada</span>}
            </div>
          )}

          {message.status === 'failed' && message.direction === 'out' && (() => {
            // Surfacear o motivo REAL da falha. Meta Cloud grava em error_json.meta_errors[]
            // (ex: 131042 "currency not configured"); envio legado grava error_json.error (string).
            const ej = (message as { error_json?: Record<string, unknown> }).error_json;
            const metaErr = (ej?.meta_errors as Array<Record<string, unknown>> | undefined)?.[0];
            const details = (metaErr?.error_data as { details?: string } | undefined)?.details;
            const reason =
              details ||
              (metaErr?.message as string | undefined) ||
              (metaErr?.title as string | undefined) ||
              (ej?.error as string | undefined) ||
              null;
            const href = (metaErr?.href as string | undefined) || null;
            return (
              <div className="mt-2 flex items-start gap-1.5 text-[11px] text-destructive">
                <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span className="leading-tight">
                  Falha no envio.
                  {reason && <span className="opacity-80"> {reason}</span>}
                  {href && (
                    <>
                      {' '}
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline font-medium"
                      >
                        Resolver na Meta
                      </a>
                    </>
                  )}
                </span>
              </div>
            );
          })()}

          <div className="flex items-center justify-end gap-1 mt-1">
            <span className="text-[10px] font-mono tabular-nums opacity-60">
              {formatTime(message.created_at)}
            </span>
            {message.direction === 'out' && (
              <MessageStatusIndicator
                status={message.status}
                isAI={isAIMessage(message)}
              />
            )}
          </div>

          {/* Fase 5: Barra de reacoes agregada */}
          {!message.deleted_at && message.reactions && message.reactions.length > 0 && (
            <MessageReactionsBar
              message={message}
              currentUserId={currentUserId}
              onToggleReaction={(m, emoji) => onReact?.(m, emoji)}
            />
          )}
        </div>
      </MessageContextMenu>

      {/* Avatar for outgoing messages -- hidden when grouped */}
      {message.direction === 'out' && (
        isGrouped ? (
          <div className="w-8 flex-shrink-0" />
        ) : isAIMessage(message) ? (
          // Fase 39-05: avatar dedicado pra mensagens da IA
          <div
            className="w-8 h-8 rounded-full bg-primary/20 text-primary-accessible border border-primary/30 flex items-center justify-center flex-shrink-0 mt-1"
            title="Mensagem enviada pela IA"
            aria-label="Mensagem enviada pela IA"
          >
            <Bot className="w-4 h-4" />
          </div>
        ) : (
          <ContactAvatar
            contactName={currentUserId === conversation.assignee_id ? "Voc\u00ea" : "Atendente"}
            size="sm"
            className="flex-shrink-0 mt-1"
          />
        )
      )}
    </div>
  );
}, (prev, next) => {
  return prev.message.id === next.message.id
    && prev.message.edited_at === next.message.edited_at
    && prev.message.deleted_at === next.message.deleted_at
    && prev.message.reactions === next.message.reactions
    && prev.message.status === next.message.status
    && prev.message.private === next.message.private
    && prev.isGrouped === next.isGrouped
    && prev.isHighlighted === next.isHighlighted
    && prev.quotedMessage?.id === next.quotedMessage?.id
    && prev.searchTerm === next.searchTerm
    && prev.isActiveSearchMatch === next.isActiveSearchMatch
    && prev.onImageClick === next.onImageClick
    && prev.message.link_preview === next.message.link_preview;
});

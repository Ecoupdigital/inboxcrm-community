import { Message } from '@/hooks/useMessages';

interface QuotedMessageProps {
  quoted: Message | undefined | null;
  isOwnBubble: boolean;
  senderName?: string;
  onScrollToMessage?: (messageId: string) => void;
}

function getSnippet(message: Message): string {
  if (message.media_type === 'image') return '📷 Foto';
  if (message.media_type === 'video') return '🎥 Video';
  if (message.media_type === 'audio') return '🎵 Audio';
  if (message.media_type === 'document') return '📄 Documento';
  const body = message.body || '';
  return body.length > 80 ? body.slice(0, 80) + '...' : body;
}

export function QuotedMessage({ quoted, isOwnBubble, senderName, onScrollToMessage }: QuotedMessageProps) {
  if (!quoted) {
    return (
      <div
        className={`mb-1.5 rounded border-l-2 border-primary-foreground/40 bg-background/15 px-2 py-1 text-[11px] italic opacity-70`}
      >
        Mensagem original indisponivel
      </div>
    );
  }
  const quotedIsOwn = quoted.direction === 'out';
  const displayName = quotedIsOwn ? 'Voce' : senderName || 'Contato';

  // On own bubble (primary bg), use lighter primary-foreground border; on received bubble, use primary
  const borderColor = isOwnBubble ? 'border-primary-foreground/70' : 'border-primary';
  const bgColor = isOwnBubble ? 'bg-background/15' : 'bg-background/60';

  return (
    <div
      className={`mb-1.5 rounded border-l-2 ${borderColor} ${bgColor} px-2 py-1 ${onScrollToMessage ? 'cursor-pointer hover:brightness-110 transition-all' : ''}`}
      onClick={() => {
        if (quoted && onScrollToMessage) {
          onScrollToMessage(quoted.id);
        }
      }}
      role={onScrollToMessage ? "button" : undefined}
      title={onScrollToMessage ? "Ir para mensagem original" : undefined}
    >
      <p className="text-[11px] font-semibold tracking-tight">{displayName.toLowerCase()}</p>
      <p className="truncate text-xs opacity-80">{getSnippet(quoted)}</p>
    </div>
  );
}

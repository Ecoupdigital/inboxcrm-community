import { useMemo } from 'react';
import { Message } from '@/hooks/useMessages';

interface MessageReactionsBarProps {
  message: Message;
  currentUserId?: string;
  onToggleReaction: (message: Message, emoji: string) => void;
}

export function MessageReactionsBar({
  message,
  currentUserId,
  onToggleReaction,
}: MessageReactionsBarProps) {
  const grouped = useMemo(() => {
    const reactions = message.reactions || [];
    const map = new Map<string, { count: number; reactedByMe: boolean }>();
    for (const r of reactions) {
      const curr = map.get(r.emoji) || { count: 0, reactedByMe: false };
      curr.count += 1;
      if (currentUserId && r.sender_id === currentUserId) {
        curr.reactedByMe = true;
      }
      map.set(r.emoji, curr);
    }
    return Array.from(map.entries()).map(([emoji, info]) => ({ emoji, ...info }));
  }, [message.reactions, currentUserId]);

  if (grouped.length === 0) return null;

  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {grouped.map(({ emoji, count, reactedByMe }) => (
        <button
          key={emoji}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            // Se ja reagi com esse emoji, toggle remove (envia "" ao backend).
            // Se nao, adiciona/substitui.
            onToggleReaction(message, reactedByMe ? '' : emoji);
          }}
          className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition-colors ${
            reactedByMe
              ? 'border-primary bg-primary/10 text-primary-accessible'
              : 'border-border bg-background text-foreground hover:bg-accent'
          }`}
          aria-label={`Reação ${emoji}, ${count} pessoa${count === 1 ? '' : 's'}${
            reactedByMe ? ', incluindo você' : ''
          }`}
        >
          <span>{emoji}</span>
          {count > 1 && <span className="text-[10px] font-medium">{count}</span>}
        </button>
      ))}
    </div>
  );
}

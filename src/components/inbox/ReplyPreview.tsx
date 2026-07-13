import { X, Reply } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Message } from '@/hooks/useMessages';

interface ReplyPreviewProps {
  replyingTo: Message;
  senderName?: string;
  onCancel: () => void;
}

function getSnippet(message: Message): string {
  if (message.media_type === 'image') return '📷 Foto';
  if (message.media_type === 'video') return '🎥 Video';
  if (message.media_type === 'audio') return '🎵 Audio';
  if (message.media_type === 'document') return '📄 Documento';
  const body = message.body || '';
  return body.length > 80 ? body.slice(0, 80) + '...' : body;
}

export function ReplyPreview({ replyingTo, senderName, onCancel }: ReplyPreviewProps) {
  const isOwn = replyingTo.direction === 'out';
  const displayName = isOwn ? 'Voce' : senderName || 'Contato';

  return (
    <div
      className="mb-3 flex items-start gap-2 rounded-md border border-border/60 bg-muted/60 p-3"
      role="status"
      aria-label="Respondendo a mensagem"
    >
      <div className="flex-shrink-0 pt-0.5 text-primary">
        <Reply className="h-4 w-4" aria-hidden="true" />
      </div>
      <div className="flex-1 overflow-hidden border-l-2 border-primary pl-3">
        <p className="text-[11px] font-semibold text-primary tracking-tight">{displayName.toLowerCase()}</p>
        <p className="truncate text-sm text-muted-foreground">{getSnippet(replyingTo)}</p>
      </div>
      <Button
        variant="ghost"
        size="sm"
        onClick={onCancel}
        className="h-7 w-7 flex-shrink-0 p-0 text-muted-foreground hover:text-destructive"
        aria-label="Cancelar resposta"
        title="Cancelar resposta"
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
}

import { ReactNode } from 'react';
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
} from '@/components/ui/context-menu';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { Reply, Smile, Forward, Copy, Pencil, Trash2, EyeOff } from 'lucide-react';
import { Message } from '@/hooks/useMessages';

const EDIT_WINDOW_MS = 15 * 60 * 1000;

interface MessageContextMenuProps {
  message: Message;
  children: ReactNode;
  isCloudChannel?: boolean; // WCIP-32-03: limitacoes Meta Cloud API
  isGupshupChannel?: boolean; // Fase 51-07: Gupshup BSP herda mesmas limitacoes Meta oficiais
  onReply: (message: Message) => void;
  onReact: (message: Message) => void;
  onForward: (message: Message) => void;
  onEdit: (message: Message) => void;
  onDeleteForAll: (message: Message) => void;
  onDeleteLocal: (message: Message) => void;
}

export function MessageContextMenu({
  message,
  children,
  isCloudChannel = false,
  isGupshupChannel = false,
  onReply,
  onReact,
  onForward,
  onEdit,
  onDeleteForAll,
  onDeleteLocal,
}: MessageContextMenuProps) {
  const isOwn = message.direction === 'out';
  const ageMs = Date.now() - new Date(message.created_at).getTime();
  // Canais oficiais Meta BSP (Cloud API direta + Gupshup BSP) compartilham
  // as mesmas restricoes: nao suportam edit/delete-for-all/forward por mensagem.
  const isOfficialChannel = isCloudChannel || isGupshupChannel;
  const canEdit = isOwn && ageMs < EDIT_WINDOW_MS && !message.media_url && !isOfficialChannel;
  const canDeleteForAll = isOwn && !isOfficialChannel;
  const canForward = !isOfficialChannel;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.body || '');
    } catch {
      // Clipboard may be blocked (insecure context, no user gesture); silent fallback
    }
  };

  const cloudLimitLabel = 'Nao suportado pelo WhatsApp oficial (limitacao Meta)';

  const renderDisabledWithTooltip = (label: string, icon: ReactNode, key: string) => (
    <TooltipProvider key={key} delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          {/* span wrapper porque ContextMenuItem disabled nao dispara hover events sozinho */}
          <span className="block">
            <ContextMenuItem disabled className="text-muted-foreground opacity-60 cursor-not-allowed">
              {icon}
              {label}
            </ContextMenuItem>
          </span>
        </TooltipTrigger>
        <TooltipContent side="left" className="max-w-xs text-xs">
          {cloudLimitLabel}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-56">
        <ContextMenuItem onClick={() => onReply(message)}>
          <Reply className="mr-2 h-4 w-4" />
          Responder
        </ContextMenuItem>
        <ContextMenuItem onClick={() => onReact(message)}>
          <Smile className="mr-2 h-4 w-4" />
          Reagir
        </ContextMenuItem>
        {canForward ? (
          <ContextMenuItem onClick={() => onForward(message)}>
            <Forward className="mr-2 h-4 w-4" />
            Encaminhar
          </ContextMenuItem>
        ) : (
          renderDisabledWithTooltip('Encaminhar', <Forward className="mr-2 h-4 w-4" />, 'forward-disabled')
        )}
        <ContextMenuSeparator />
        <ContextMenuItem onClick={handleCopy}>
          <Copy className="mr-2 h-4 w-4" />
          Copiar texto
        </ContextMenuItem>
        {canEdit ? (
          <ContextMenuItem onClick={() => onEdit(message)}>
            <Pencil className="mr-2 h-4 w-4" />
            Editar
          </ContextMenuItem>
        ) : isOwn && isOfficialChannel ? (
          renderDisabledWithTooltip('Editar', <Pencil className="mr-2 h-4 w-4" />, 'edit-disabled')
        ) : null}
        <ContextMenuSeparator />
        {canDeleteForAll ? (
          <ContextMenuItem
            onClick={() => onDeleteForAll(message)}
            className="text-destructive focus:text-destructive"
          >
            <Trash2 className="mr-2 h-4 w-4" />
            Apagar para todos
          </ContextMenuItem>
        ) : isOwn && isOfficialChannel ? (
          renderDisabledWithTooltip('Apagar para todos', <Trash2 className="mr-2 h-4 w-4" />, 'delete-all-disabled')
        ) : null}
        <ContextMenuItem onClick={() => onDeleteLocal(message)}>
          <EyeOff className="mr-2 h-4 w-4" />
          Apagar so para mim
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

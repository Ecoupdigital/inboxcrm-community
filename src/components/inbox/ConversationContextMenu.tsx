import { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import { 
  User, 
  UserCheck, 
  UserX, 
  CheckCircle, 
  XCircle, 
  Trash2,
  Eye,
  EyeOff
} from "lucide-react";
import { Conversation } from "@/hooks/useConversations";

interface ConversationContextMenuProps {
  children: React.ReactNode;
  conversation: Conversation;
  currentUserId?: string;
  onViewProfile: () => void;
  onAssignConversation: (assigneeId: string) => void;
  onUnassignConversation: () => void;
  onCloseConversation: () => void;
  onReopenConversation: () => void;
  onDeleteConversation: () => void;
  onMarkAsUnread: () => void;
  onMarkAsRead: () => void;
}

export function ConversationContextMenu({
  children,
  conversation,
  currentUserId,
  onViewProfile,
  onAssignConversation,
  onUnassignConversation,
  onCloseConversation,
  onReopenConversation,
  onDeleteConversation,
  onMarkAsUnread,
  onMarkAsRead
}: ConversationContextMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState({ x: 0, y: 0 });
  const menuRef = useRef<HTMLDivElement>(null);

  const handleAssignToMe = () => {
    if (currentUserId) {
      onAssignConversation(currentUserId);
    }
    setIsOpen(false);
  };

  // Usar is_read do banco de dados
  const isUnread = !conversation.is_read;

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    // Clamp to viewport so the menu never overflows or creates scrollbars
    const menuWidth = 224; // w-56 = 14rem = 224px
    const menuHeight = 300; // approximate max height
    const x = Math.min(e.clientX, window.innerWidth - menuWidth - 8);
    const y = Math.min(e.clientY, window.innerHeight - menuHeight - 8);

    setMenuPosition({ x: Math.max(4, x), y: Math.max(4, y) });
    setIsOpen(true);
  };

  const handleCloseMenu = () => {
    setIsOpen(false);
  };

  // Fechar menu ao clicar fora
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('scroll', handleCloseMenu);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('scroll', handleCloseMenu);
    };
  }, [isOpen]);

  return (
    <>
      <div onContextMenu={handleContextMenu}>
        {children}
      </div>
      
      {isOpen && createPortal(
        <div
          ref={menuRef}
          className="fixed z-50 min-w-[8rem] overflow-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-md animate-in fade-in-0 zoom-in-95"
          style={{
            left: menuPosition.x,
            top: menuPosition.y,
          }}
        >
          <div className="w-56">
            <div
              className="flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none transition-colors hover:bg-accent hover:text-accent-foreground"
              onClick={() => { onViewProfile(); setIsOpen(false); }}
            >
              <User className="mr-2 h-4 w-4" />
              Ver Perfil do Cliente
            </div>

            <div className="h-px bg-muted my-1" />

            {conversation.status === 'open' && !conversation.assignee_id && (
              <div
                className="flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none transition-colors hover:bg-accent hover:text-accent-foreground"
                onClick={handleAssignToMe}
              >
                <UserCheck className="mr-2 h-4 w-4" />
                Atribuir a Mim
              </div>
            )}

            {conversation.assignee_id && (
              <div
                className="flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none transition-colors hover:bg-accent hover:text-accent-foreground"
                onClick={() => { onUnassignConversation(); setIsOpen(false); }}
              >
                <UserX className="mr-2 h-4 w-4" />
                Desatribuir
              </div>
            )}

            <div className="h-px bg-muted my-1" />

            {conversation.status !== 'closed' && (
              <div
                className="flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none transition-colors hover:bg-accent hover:text-accent-foreground"
                onClick={() => { onCloseConversation(); setIsOpen(false); }}
              >
                <XCircle className="mr-2 h-4 w-4" />
                Concluir Conversa
              </div>
            )}

            {conversation.status === 'closed' && (
              <div
                className="flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none transition-colors hover:bg-accent hover:text-accent-foreground"
                onClick={() => { onReopenConversation(); setIsOpen(false); }}
              >
                <CheckCircle className="mr-2 h-4 w-4" />
                Reabrir Conversa
              </div>
            )}

            <div className="h-px bg-muted my-1" />

            {isUnread ? (
              <div
                className="flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none transition-colors hover:bg-accent hover:text-accent-foreground"
                onClick={() => { onMarkAsRead(); setIsOpen(false); }}
              >
                <Eye className="mr-2 h-4 w-4" />
                Marcar como Lida
              </div>
            ) : (
              <div
                className="flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none transition-colors hover:bg-accent hover:text-accent-foreground"
                onClick={() => { onMarkAsUnread(); setIsOpen(false); }}
              >
                <EyeOff className="mr-2 h-4 w-4" />
                Marcar como Não Lida
              </div>
            )}

            <div className="h-px bg-muted my-1" />

            <div
              className="flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none transition-colors hover:bg-accent hover:text-accent-foreground text-destructive focus:text-destructive"
              onClick={() => { onDeleteConversation(); setIsOpen(false); }}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              Excluir Conversa
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
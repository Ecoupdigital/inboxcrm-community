import React from "react";
import { CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Phone,
  MoreVertical,
  UserCheck,
  UserX,
  CheckCircle,
  XCircle,
  User,
  Trash2,
  Contact,
  Search,
  Clock,
  AlertCircle,
  ArrowLeft,
} from "lucide-react";
import { Conversation } from "@/hooks/useConversations";
import { ContactAvatar } from "@/components/ui/contact-avatar";
import { MacroExecutor } from "./MacroExecutor";
import { SnoozePicker } from "./SnoozePicker";
import { SlaBadge, SlaThresholds } from "./SlaBadge";
import { ConversationActionButtons } from "./ConversationActionButtons";

interface ChatHeaderProps {
  conversation: Conversation;
  currentUserId?: string;
  showCustomerProfile: boolean;
  onToggleProfile: () => void;
  onAssignConversation: (assigneeId: string) => void;
  onUnassignConversation: () => void;
  onCloseConversation: () => void;
  onReopenConversation: () => void;
  onDeleteConversation: () => void;
  onToggleSearch?: () => void;
  showSearch?: boolean;
  onUpdateStatus?: (status: string) => void;
  onSendQuickMessage?: (body: string) => void;
  onSnooze?: (until: string) => void;
  slaThresholds?: SlaThresholds;
  orgHasAi?: boolean;
  onBack?: () => void;
}

const getStatusIcon = (status: string) => {
  switch (status) {
    case "open":
      return <CheckCircle className="w-4 h-4 text-success" />;
    case "assigned":
      return <UserCheck className="w-4 h-4 text-warning" />;
    case "pending":
      return <AlertCircle className="w-4 h-4 text-info" />;
    case "resolved":
      return <CheckCircle className="w-4 h-4 text-primary" />;
    case "snoozed":
      return <Clock className="w-4 h-4 text-muted-foreground" />;
    case "closed":
      return <XCircle className="w-4 h-4 text-muted-foreground" />;
    default:
      return null;
  }
};

const getStatusText = (status: string) => {
  switch (status) {
    case "open":
      return "Aberto";
    case "assigned":
      return "Atribu\u00eddo";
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
};

export const ChatHeader = React.memo(function ChatHeader({
  conversation,
  currentUserId,
  showCustomerProfile,
  onToggleProfile,
  onAssignConversation,
  onUnassignConversation,
  onCloseConversation,
  onReopenConversation,
  onDeleteConversation,
  onToggleSearch,
  showSearch,
  onUpdateStatus,
  onSendQuickMessage,
  onSnooze,
  slaThresholds,
  orgHasAi = false,
  onBack,
}: ChatHeaderProps) {
  const contactId = conversation.contact_id;
  const contactName = conversation.contacts_crmecoup?.name ?? null;
  return (
    <>
    <CardHeader className="pb-3 border-b border-border">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {onBack && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onBack}
              className="h-9 w-9 p-0 -ml-2 flex-shrink-0"
              aria-label="Voltar para a lista de conversas"
              title="Voltar"
            >
              <ArrowLeft className="w-5 h-5" />
            </Button>
          )}
          {/* Avatar do contato */}
          <ContactAvatar
            key={`chat-avatar-${conversation.id}-${conversation.contacts_crmecoup?.id}`}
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

          <div className="flex-1 min-w-0">
            <CardTitle className="text-lg flex items-center gap-2 min-w-0">
              <button
                onClick={onToggleProfile}
                className="hover:text-primary transition-colors cursor-pointer text-left truncate max-w-full"
              >
                {conversation.contacts_crmecoup?.name ||
                 conversation.contacts_crmecoup?.email ||
                 `Contato ${conversation.contact_id.slice(0, 8)}`}
              </button>
              {getStatusIcon(conversation.status)}
            </CardTitle>
            <CardDescription className="flex items-center gap-2 flex-wrap">
              {conversation.channel_id
                ? `Via ${conversation.channels_crmecoup?.provider === 'Meta Business' ? 'Instagram' : conversation.channels_crmecoup?.provider || 'Desconhecido'} \u2022 `
                : <span className="text-muted-foreground/60">Canal removido &bull; </span>
              }{getStatusText(conversation.status)}
              <SlaBadge waitingSince={conversation.waiting_since} thresholds={slaThresholds} />
              {conversation.assignee_id && (
                <>
                  <span>{"\u2022"}</span>
                  <span className="inline-flex items-center gap-1">
                    <User className="w-3 h-3" />
                    {conversation.assignee_id === currentUserId ? "Voc\u00ea" : `Usu\u00e1rio ${conversation.assignee_id.slice(0, 8)}`}
                  </span>
                </>
              )}
            </CardDescription>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          {/* HOAA-30: Botões de atribuição (Pegar / Atribuir / Devolver pra IA / Remover) */}
          <ConversationActionButtons conversation={conversation} orgHasAi={orgHasAi} />
          <Button
            variant={showSearch ? "default" : "outline"}
            size="sm"
            onClick={onToggleSearch}
            title="buscar na conversa (Ctrl+F)"
            aria-label="buscar na conversa"
            aria-pressed={showSearch}
          >
            <Search className="w-4 h-4" />
          </Button>
          {conversation.contacts_crmecoup?.phone && (
            <Button
              variant="outline"
              size="sm"
              aria-label="Ligar para contato"
              title="Ligar para contato"
            >
              <Phone className="w-4 h-4" />
            </Button>
          )}
          <Button
            variant={showCustomerProfile ? "default" : "outline"}
            size="sm"
            onClick={onToggleProfile}
            title="Ver perfil do cliente"
            aria-label="Ver perfil do cliente"
            aria-pressed={showCustomerProfile}
          >
            <Contact className="w-4 h-4" />
          </Button>
          {onSnooze && (conversation.status as string) !== 'closed' && (conversation.status as string) !== 'snoozed' && (
            <SnoozePicker onSnooze={onSnooze} disabled={(conversation.status as string) === 'closed'} />
          )}
          <MacroExecutor
            conversation={conversation}
            currentUserId={currentUserId}
            onAssign={(id) => onAssignConversation(id)}
            onUpdateStatus={onUpdateStatus || (() => {})}
            onSendMessage={onSendQuickMessage || (() => {})}
            onSnooze={onSnooze || (() => {})}
          />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                aria-label="Mais opcoes"
                title="Mais opcoes"
              >
                <MoreVertical className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {conversation.status === 'open' && !conversation.assignee_id && (
                <DropdownMenuItem onClick={() => onAssignConversation(currentUserId || '')}>
                  <UserCheck className="mr-2 h-4 w-4" />
                  Atribuir a mim
                </DropdownMenuItem>
              )}
              {conversation.assignee_id && (
                <DropdownMenuItem onClick={onUnassignConversation}>
                  <UserX className="mr-2 h-4 w-4" />
                  Desatribuir
                </DropdownMenuItem>
              )}
              {conversation.status !== 'closed' && (
                <DropdownMenuItem onClick={onCloseConversation}>
                  <XCircle className="mr-2 h-4 w-4" />
                  Fechar Conversa
                </DropdownMenuItem>
              )}
              {conversation.status === 'closed' && (
                <DropdownMenuItem onClick={onReopenConversation}>
                  <CheckCircle className="mr-2 h-4 w-4" />
                  Reabrir Conversa
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                onClick={onDeleteConversation}
                className="text-destructive focus:text-destructive"
              >
                <Trash2 className="mr-2 h-4 w-4" />
                Excluir Conversa
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </CardHeader>
    </>
  );
});

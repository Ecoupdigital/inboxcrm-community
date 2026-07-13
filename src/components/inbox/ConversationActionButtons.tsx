import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { UserPlus, Bot, UserMinus, Hand, Pause, Play } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import { useConversationAssignment } from '@/hooks/useConversationAssignment';
import { usePermissions } from '@/hooks/usePermissions';
import { useAttendanceSettings } from '@/hooks/useAttendanceSettings';
import { useAuth } from '@/contexts/AuthContext';
import { Conversation } from '@/hooks/useConversations';

interface ConversationActionButtonsProps {
  conversation: Conversation;
  orgHasAi: boolean;
}

export function ConversationActionButtons({ conversation, orgHasAi }: ConversationActionButtonsProps) {
  const { user } = useAuth();
  const { isAdmin } = usePermissions();
  const isManagerOrAdmin = isAdmin; // owner/admin podem gerenciar qualquer conversa
  const { takeConversation, assignTo, returnToAi, pauseAi, unassign, isLoading } = useConversationAssignment();
  const { attendants } = useAttendanceSettings();
  const { toast } = useToast();
  const [showReturnDialog, setShowReturnDialog] = useState(false);

  const isMine = conversation.assignee_id === user?.id;
  const isUnassigned = !conversation.assignee_id;

  const handleTake = async () => {
    try {
      await takeConversation(conversation.id);
      toast({ title: 'Conversa atribuida a voce' });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erro desconhecido';
      toast({ title: 'Erro ao pegar conversa', description: msg, variant: 'destructive' });
    }
  };

  const handleAssign = async (userId: string) => {
    try {
      await assignTo({ conversationId: conversation.id, userId });
      toast({ title: 'Conversa atribuida' });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erro desconhecido';
      toast({ title: 'Erro ao atribuir', description: msg, variant: 'destructive' });
    }
  };

  const handleReturnToAi = async () => {
    try {
      await returnToAi(conversation.id);
      toast({ title: 'Conversa devolvida para a IA' });
      setShowReturnDialog(false);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erro desconhecido';
      toast({ title: 'Erro ao devolver para IA', description: msg, variant: 'destructive' });
    }
  };

  // Fase 39-04: Pausar IA explícito
  const handlePauseAi = async () => {
    try {
      await pauseAi(conversation.id);
      toast({ title: 'IA pausada nesta conversa' });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erro desconhecido';
      toast({ title: 'Erro ao pausar IA', description: msg, variant: 'destructive' });
    }
  };

  // Fase 39-04: Retomar IA (mesmo que devolver pra IA, mas com label diferente)
  const handleResumeAi = async () => {
    try {
      await returnToAi(conversation.id);
      toast({ title: 'IA retomada nesta conversa' });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erro desconhecido';
      toast({ title: 'Erro ao retomar IA', description: msg, variant: 'destructive' });
    }
  };

  const handleUnassign = async () => {
    try {
      await unassign(conversation.id);
      toast({ title: 'Atribuição removida' });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erro desconhecido';
      toast({ title: 'Erro ao remover atribuição', description: msg, variant: 'destructive' });
    }
  };

  const activeAttendants = attendants.filter((a) => a.is_attendant);

  return (
    <div className="flex items-center gap-2">
      {/* "Pegar conversa" — visivel quando nao atribuida */}
      {isUnassigned && (
        <Button size="sm" onClick={handleTake} disabled={isLoading}>
          <Hand className="h-4 w-4 mr-1" />
          Pegar conversa
        </Button>
      )}

      {/* "Atribuir a..." — apenas admin/owner, dropdown de atendentes */}
      {isManagerOrAdmin && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="outline" disabled={isLoading}>
              <UserPlus className="h-4 w-4 mr-1" />
              Atribuir a...
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {activeAttendants.length === 0 ? (
              <DropdownMenuItem disabled>Nenhum atendente cadastrado</DropdownMenuItem>
            ) : (
              activeAttendants.map((a) => (
                <DropdownMenuItem key={a.user_id} onClick={() => handleAssign(a.user_id)}>
                  {a.user_name}
                  <span className="text-xs text-muted-foreground ml-2">
                    ({a.current_load}/{a.max_concurrent_chats})
                  </span>
                </DropdownMenuItem>
              ))
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {/* Fase 39-04: "Pausar IA" — visivel quando IA ativa nesta conversa */}
      {orgHasAi && conversation.is_ai_enabled === true && (isMine || isUnassigned || isManagerOrAdmin) && (
        <Button size="sm" variant="outline" onClick={handlePauseAi} disabled={isLoading}>
          <Pause className="h-4 w-4 mr-1" />
          Pausar IA
        </Button>
      )}

      {/* Fase 39-04: "Retomar IA" — visivel quando IA pausada nesta conversa */}
      {orgHasAi && conversation.is_ai_enabled === false && (isMine || isManagerOrAdmin) && (
        <Button size="sm" variant="outline" onClick={handleResumeAi} disabled={isLoading}>
          <Play className="h-4 w-4 mr-1" />
          Retomar IA
        </Button>
      )}

      {/* "Devolver pra IA" — visivel quando atribuida E org tem IA, com modal de confirmacao */}
      {!isUnassigned && (isMine || isManagerOrAdmin) && orgHasAi && (
        <AlertDialog open={showReturnDialog} onOpenChange={setShowReturnDialog}>
          <AlertDialogTrigger asChild>
            <Button size="sm" variant="outline" disabled={isLoading}>
              <Bot className="h-4 w-4 mr-1" />
              Devolver pra IA
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Devolver para a IA?</AlertDialogTitle>
              <AlertDialogDescription>
                A IA voltara a responder esta conversa automaticamente. Voce pode reassumir a qualquer momento.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction onClick={handleReturnToAi} disabled={isLoading}>
                Devolver
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}

      {/* "Remover atribuição" — visível quando atribuída */}
      {!isUnassigned && (isMine || isManagerOrAdmin) && (
        <Button size="sm" variant="outline" onClick={handleUnassign} disabled={isLoading}>
          <UserMinus className="h-4 w-4 mr-1" />
          Remover atribuição
        </Button>
      )}
    </div>
  );
}

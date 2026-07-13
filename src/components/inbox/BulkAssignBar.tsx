import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Users, X, CheckCheck, BookOpen, XCircle, Tag, Trash2 } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import { useConversationAssignment } from '@/hooks/useConversationAssignment';
import { useAttendanceSettings } from '@/hooks/useAttendanceSettings';
import { useTagsQuery } from '@/hooks/useTags';

interface BulkAssignBarProps {
  selectedIds: string[];
  onClear: () => void;
  onBulkClose?: (ids: string[]) => Promise<void>;
  onBulkMarkRead?: (ids: string[]) => Promise<void>;
  onBulkMarkUnread?: (ids: string[]) => Promise<void>;
  onBulkAddTag?: (ids: string[], tagId: string) => Promise<void>;
  onBulkDelete?: (ids: string[]) => void;
}

/** Alias para nao quebrar imports antigos */
export { BulkAssignBar as BulkActionsBar };

export function BulkAssignBar({
  selectedIds,
  onClear,
  onBulkClose,
  onBulkMarkRead,
  onBulkMarkUnread,
  onBulkAddTag,
  onBulkDelete,
}: BulkAssignBarProps) {
  const { bulkAssign, isLoading } = useConversationAssignment();
  const { attendants } = useAttendanceSettings();
  const { toast } = useToast();
  const { data: tags = [] } = useTagsQuery();

  if (selectedIds.length === 0) return null;

  const n = selectedIds.length;
  const label = `${n} conversa${n > 1 ? 's' : ''}`;

  const handleBulkAssign = async (userId: string) => {
    try {
      await bulkAssign({ conversationIds: selectedIds, userId });
      toast({ title: `${label} atribuida${n > 1 ? 's' : ''}` });
      onClear();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erro desconhecido';
      toast({ title: 'Erro ao atribuir em massa', description: msg, variant: 'destructive' });
    }
  };

  const handleClose = async () => {
    try {
      await onBulkClose?.(selectedIds);
      toast({ title: `${label} fechada${n > 1 ? 's' : ''}` });
      onClear();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erro desconhecido';
      toast({ title: 'Erro ao fechar em massa', description: msg, variant: 'destructive' });
    }
  };

  const handleMarkRead = async () => {
    try {
      await onBulkMarkRead?.(selectedIds);
      toast({ title: `${label} marcada${n > 1 ? 's' : ''} como lida${n > 1 ? 's' : ''}` });
      onClear();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erro desconhecido';
      toast({ title: 'Erro ao marcar como lida', description: msg, variant: 'destructive' });
    }
  };

  const handleMarkUnread = async () => {
    try {
      await onBulkMarkUnread?.(selectedIds);
      toast({ title: `${label} marcada${n > 1 ? 's' : ''} como nao lida${n > 1 ? 's' : ''}` });
      onClear();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erro desconhecido';
      toast({ title: 'Erro ao marcar como nao lida', description: msg, variant: 'destructive' });
    }
  };

  const handleAddTag = async (tagId: string) => {
    try {
      await onBulkAddTag?.(selectedIds, tagId);
      const tagName = tags.find((t) => t.id === tagId)?.name ?? '';
      toast({ title: `Tag "${tagName}" adicionada a ${label}` });
      onClear();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erro desconhecido';
      toast({ title: 'Erro ao adicionar tag', description: msg, variant: 'destructive' });
    }
  };

  const handleDelete = () => {
    onBulkDelete?.(selectedIds);
    onClear();
  };

  const activeAttendants = attendants.filter((a) => a.is_attendant);

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 bg-card border shadow-lg rounded-full px-4 py-2 flex items-center gap-2 z-50 flex-wrap justify-center max-w-[90vw]">
      <span className="text-sm font-medium whitespace-nowrap">
        {selectedIds.length} selecionada{selectedIds.length > 1 ? 's' : ''}
      </span>

      {/* Atribuir */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="outline" disabled={isLoading}>
            <Users className="h-4 w-4 mr-1" />
            Atribuir
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {activeAttendants.length === 0 ? (
            <DropdownMenuItem disabled>Nenhum atendente cadastrado</DropdownMenuItem>
          ) : (
            activeAttendants.map((a) => (
              <DropdownMenuItem key={a.user_id} onClick={() => handleBulkAssign(a.user_id)}>
                {a.user_name}
                <span className="text-xs text-muted-foreground ml-2">
                  ({a.current_load}/{a.max_concurrent_chats})
                </span>
              </DropdownMenuItem>
            ))
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Marcar lida */}
      {onBulkMarkRead && (
        <Button size="sm" variant="outline" onClick={handleMarkRead} title="Marcar como lida">
          <CheckCheck className="h-4 w-4 mr-1" />
          Lida
        </Button>
      )}

      {/* Marcar nao lida */}
      {onBulkMarkUnread && (
        <Button size="sm" variant="outline" onClick={handleMarkUnread} title="Marcar como nao lida">
          <BookOpen className="h-4 w-4 mr-1" />
          Nao lida
        </Button>
      )}

      {/* Fechar */}
      {onBulkClose && (
        <Button size="sm" variant="outline" onClick={handleClose} title="Fechar conversas">
          <XCircle className="h-4 w-4 mr-1" />
          Fechar
        </Button>
      )}

      {/* Adicionar tag */}
      {onBulkAddTag && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="outline">
              <Tag className="h-4 w-4 mr-1" />
              Tag
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {tags.length === 0 ? (
              <DropdownMenuItem disabled>Nenhuma tag cadastrada</DropdownMenuItem>
            ) : (
              tags.map((tag) => (
                <DropdownMenuItem key={tag.id} onClick={() => handleAddTag(tag.id)}>
                  <span
                    className="inline-block w-3 h-3 rounded-full mr-2 flex-shrink-0"
                    style={{ backgroundColor: tag.color }}
                  />
                  {tag.name}
                </DropdownMenuItem>
              ))
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {/* Excluir (destructive) */}
      {onBulkDelete && (
        <Button
          size="sm"
          variant="destructive"
          onClick={handleDelete}
          title="Excluir conversas (com desfazer)"
        >
          <Trash2 className="h-4 w-4 mr-1" />
          Excluir
        </Button>
      )}

      {/* Limpar selecao */}
      <Button size="sm" variant="ghost" onClick={onClear} aria-label="Cancelar selecao">
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
}

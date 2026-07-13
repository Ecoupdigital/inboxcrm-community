import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Zap, Loader2 } from 'lucide-react';
import { useMacros, Macro } from '@/hooks/useMacros';
import { Conversation } from '@/hooks/useConversations';
import { useToast } from '@/hooks/use-toast';

interface MacroExecutorProps {
  conversation: Conversation;
  currentUserId?: string;
  onAssign: (assigneeId: string) => void;
  onUpdateStatus: (status: string) => void;
  onSendMessage: (body: string) => void;
  onSnooze: (until: string) => void;
}

export function MacroExecutor({
  currentUserId,
  onAssign,
  onUpdateStatus,
  onSendMessage,
  onSnooze,
}: MacroExecutorProps) {
  const { macros } = useMacros();
  const [executingId, setExecutingId] = useState<string | null>(null);
  const { toast } = useToast();

  const executeMacro = async (macro: Macro) => {
    setExecutingId(macro.id);

    try {
      for (const action of macro.actions) {
        switch (action.type) {
          case 'assign':
            onAssign(action.params.assignee_id || currentUserId || '');
            break;
          case 'set_status':
            onUpdateStatus(action.params.status);
            break;
          case 'set_priority':
            onUpdateStatus(action.params.priority); // handled by parent
            break;
          case 'send_message':
            onSendMessage(action.params.body);
            break;
          case 'snooze':
            onSnooze(action.params.until || new Date(Date.now() + 60 * 60 * 1000).toISOString());
            break;
          default:
            break;
        }
        // Small delay between actions to avoid race conditions
        await new Promise((r) => setTimeout(r, 200));
      }
      toast({
        title: `macro "${macro.name}" executada`,
        description: `${macro.actions.length} ${macro.actions.length === 1 ? 'acao aplicada' : 'acoes aplicadas'}.`,
      });
    } catch (err) {
      toast({
        title: 'erro ao executar macro',
        description: String(err),
        variant: 'destructive',
      });
    } finally {
      setExecutingId(null);
    }
  };

  if (!macros || macros.length === 0) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          title="executar macro"
          aria-label="executar macro"
          disabled={!!executingId}
        >
          {executingId ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Zap className="w-4 h-4" />
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {macros.map((macro) => (
          <DropdownMenuItem
            key={macro.id}
            onClick={() => executeMacro(macro)}
            disabled={!!executingId}
            className="cursor-pointer"
          >
            <Zap className="mr-2 h-3.5 w-3.5 text-warning" />
            <span className="flex-1 truncate">{macro.name}</span>
            <span className="text-[10px] text-muted-foreground ml-2 font-mono">
              {macro.actions.length} {macro.actions.length === 1 ? 'acao' : 'acoes'}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

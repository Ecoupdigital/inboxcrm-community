import { Link } from 'react-router-dom';
import { Phone, Users, FileText, CheckCircle2, Calendar, Trash2, Briefcase, User } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { cn } from '@/lib/utils';
import {
  useCompleteActivity,
  useDeleteActivity,
  type ActivityRecordType,
  type OrgActivityRecord,
} from '@/hooks/useActivities';

const TYPE_ICONS: Record<ActivityRecordType, typeof Phone> = {
  call: Phone,
  meeting: Users,
  note: FileText,
  task: CheckCircle2,
};

const TYPE_LABELS: Record<ActivityRecordType, string> = {
  call: 'Ligação',
  meeting: 'Reunião',
  note: 'Nota',
  task: 'Tarefa',
};

const TYPE_COLORS: Record<ActivityRecordType, string> = {
  call: 'text-blue-500',
  meeting: 'text-purple-500',
  note: 'text-amber-500',
  task: 'text-green-500',
};

const STATUS_BADGE: Record<string, { label: string; className: string }> = {
  pending: { label: 'pendente', className: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300' },
  completed: { label: 'concluída', className: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300' },
  cancelled: { label: 'cancelada', className: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300' },
};

interface TaskRowProps {
  activity: OrgActivityRecord;
  /** Nome do responsável resolvido pela página (assignee_id -> membro da org). */
  assigneeName?: string | null;
}

export function TaskRow({ activity, assigneeName }: TaskRowProps) {
  const completeMutation = useCompleteActivity();
  const deleteMutation = useDeleteActivity();

  const Icon = TYPE_ICONS[activity.type] || FileText;
  const color = TYPE_COLORS[activity.type] || 'text-muted-foreground';
  const statusBadge = STATUS_BADGE[activity.status] ?? STATUS_BADGE.pending;
  const isCompleted = activity.status === 'completed';

  const isOverdue =
    !isCompleted && activity.status !== 'cancelled' && activity.due_at && new Date(activity.due_at) < new Date();
  const dueLabel = activity.due_at
    ? format(new Date(activity.due_at), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })
    : null;

  // Origem: negociação tem prioridade (herda o contato), depois contato puro.
  const dealTitle = activity.deal?.title;
  const contactName = activity.contact?.name;

  return (
    <Card variant="hud" className={cn('transition-colors hover:border-primary/40', isCompleted && 'opacity-60')}>
      <CardContent className="p-4">
        <div className="flex items-start gap-3">
          <Icon className={cn('h-5 w-5 mt-0.5 shrink-0', color)} />

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <span className={cn('text-sm font-medium text-foreground', isCompleted && 'line-through')}>
                {activity.title}
              </span>
              <Badge variant="outline" className="text-[10px] uppercase tracking-wide">
                {TYPE_LABELS[activity.type]}
              </Badge>
              <Badge variant="secondary" className={cn('text-[10px]', statusBadge.className)}>
                {statusBadge.label}
              </Badge>
              {isOverdue && (
                <Badge variant="secondary" className="text-[10px] bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300">
                  atrasada
                </Badge>
              )}
            </div>

            {activity.description && (
              <p className="text-xs text-muted-foreground mb-2 line-clamp-2">{activity.description}</p>
            )}

            <div className="flex items-center gap-4 flex-wrap text-[11px] text-muted-foreground font-mono">
              {dueLabel && (
                <span className={cn('flex items-center gap-1', isOverdue && 'text-destructive')}>
                  <Calendar className="h-3 w-3" />
                  {dueLabel}
                </span>
              )}

              {/* Origem da tarefa: negociação ou contato. */}
              {dealTitle ? (
                <span className="flex items-center gap-1">
                  <Briefcase className="h-3 w-3" />
                  {dealTitle}
                </span>
              ) : contactName && activity.contact_id ? (
                <Link
                  to={`/app/contacts/${activity.contact_id}`}
                  className="flex items-center gap-1 hover:text-primary hover:underline"
                >
                  <User className="h-3 w-3" />
                  {contactName}
                </Link>
              ) : (
                <span className="flex items-center gap-1 opacity-70">
                  <FileText className="h-3 w-3" />
                  avulsa
                </span>
              )}

              {assigneeName && (
                <span className="flex items-center gap-1">
                  <User className="h-3 w-3" />
                  {assigneeName}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {!isCompleted && activity.status !== 'cancelled' && (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => completeMutation.mutate(activity.id)}
                disabled={completeMutation.isPending}
                aria-label="marcar como concluída"
              >
                <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                concluir
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
              onClick={() =>
                deleteMutation.mutate({
                  id: activity.id,
                  contact_id: activity.contact_id,
                  deal_id: activity.deal_id,
                })
              }
              disabled={deleteMutation.isPending}
              aria-label="remover tarefa"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

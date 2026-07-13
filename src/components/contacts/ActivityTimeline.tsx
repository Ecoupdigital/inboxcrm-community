/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useMemo, useState } from 'react';
import { Phone, Users, FileText, CheckCircle2, Calendar, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { formatDistanceToNow } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import {
  useContactActivities,
  useDealActivities,
  useCompleteActivity,
  useDeleteActivity,
  type ActivityRecord,
  type ActivityRecordType,
} from '@/hooks/useActivities';
import { CreateActivityDialog } from '@/components/activities/CreateActivityDialog';
import { cn } from '@/lib/utils';

interface ActivityTimelineProps {
  contactId?: string;
  dealId?: string;
  /** Contato do deal (escopo negociação): puxa também as atividades soltas do
   * contato para o card do pipeline (espelho bidirecional, ECO-116). */
  dealContactId?: string;
  /** Quando true, esconde o botão de criar atividade */
  readOnly?: boolean;
  /** Limite de itens mostrados (padrão: todos) */
  maxItems?: number;
  /** ECO-162: render enxuto pro card do funil — só a próxima pendente numa linha
   * (ícone + título + status), tipo/datas no tooltip, contador "+N atividades"
   * com expandir, e nada quando não há pendente (concluídas ficam no histórico). */
  compact?: boolean;
  className?: string;
}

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

export function ActivityTimeline({
  contactId,
  dealId,
  dealContactId,
  readOnly = false,
  maxItems,
  compact = false,
  className,
}: ActivityTimelineProps) {
  if (contactId && dealId) {
    console.warn('[ActivityTimeline] contactId e dealId são mutuamente exclusivos. Usando contactId.');
  }

  const [showForm, setShowForm] = useState(false);

  const contactQuery = useContactActivities(contactId);
  const dealQuery = useDealActivities(dealId, dealContactId);
  const isContactScope = !!contactId;
  const query = isContactScope ? contactQuery : dealQuery;

  const completeMutation = useCompleteActivity();
  const deleteMutation = useDeleteActivity();

  const items = useMemo(() => {
    const list = query.data ?? [];
    return maxItems ? list.slice(0, maxItems) : list;
  }, [query.data, maxItems]);

  if (!contactId && !dealId) {
    return null;
  }

  // ECO-162: no card do funil, render enxuto (próxima pendente + contador).
  if (compact) {
    return (
      <CompactActivityList
        items={query.data}
        isLoading={query.isLoading}
        isError={query.isError}
        className={className}
      />
    );
  }

  return (
    <div className={cn('space-y-3', className)}>
      <div className="flex items-center justify-between">
        <div className="text-xs font-medium text-muted-foreground">
          atividades {items.length > 0 && <span className="font-mono tabular-nums">({items.length})</span>}
        </div>
        {!readOnly && (
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-xs"
            onClick={() => setShowForm(true)}
          >
            <Plus className="h-3 w-3 mr-1" />
            nova atividade
          </Button>
        )}
      </div>

      {query.isLoading ? (
        <div className="text-xs text-muted-foreground font-mono">// carregando atividades...</div>
      ) : query.isError ? (
        <div className="text-xs text-destructive font-mono">
          // erro: {(query.error as any)?.message ?? 'falha ao carregar'}
        </div>
      ) : items.length === 0 ? (
        <div className="text-xs text-muted-foreground font-mono py-2">
          // nenhuma atividade
        </div>
      ) : (
        <ol className="space-y-2">
          {items.map((activity) => (
            <ActivityTimelineItem
              key={activity.id}
              activity={activity}
              onComplete={() => completeMutation.mutate(activity.id)}
              onDelete={() =>
                deleteMutation.mutate({
                  id: activity.id,
                  contact_id: activity.contact_id,
                  deal_id: activity.deal_id,
                })
              }
              completing={completeMutation.isPending}
              deleting={deleteMutation.isPending}
              readOnly={readOnly}
            />
          ))}
        </ol>
      )}

      <CreateActivityDialog
        open={showForm}
        onOpenChange={setShowForm}
        contactId={contactId}
        dealId={dealId}
      />
    </div>
  );
}

// ECO-162: ordena pendentes por "mais urgente primeiro" — atrasadas/vencimento
// mais próximo no topo (due_at asc), sem vencimento vai pro fim; empate desempata
// pela mais recente. Mesma lógica do painel de Tarefas (useOrgActivities).
function sortByNextDue(a: ActivityRecord, b: ActivityRecord): number {
  if (a.due_at && b.due_at) {
    return new Date(a.due_at).getTime() - new Date(b.due_at).getTime();
  }
  if (a.due_at) return -1;
  if (b.due_at) return 1;
  return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
}

function CompactActivityList({
  items,
  isLoading,
  isError,
  className,
}: {
  items?: ActivityRecord[];
  isLoading: boolean;
  isError: boolean;
  className?: string;
}) {
  const [expanded, setExpanded] = useState(false);

  // Só pendentes no card; concluídas/canceladas ficam no histórico (aba Tarefas).
  const pending = useMemo(
    () => (items ?? []).filter((a) => a.status === 'pending').sort(sortByNextDue),
    [items],
  );

  // Sem pendente => nada no card (encolhe o card, mais negociações visíveis).
  if (isLoading || isError || pending.length === 0) {
    return null;
  }

  const visible = expanded ? pending : pending.slice(0, 1);
  const remaining = pending.length - 1;

  return (
    <div className={cn('mt-2 pt-2 border-t border-border/60 space-y-1', className)}>
      <TooltipProvider delayDuration={300}>
        <ol className="space-y-1">
          {visible.map((activity) => (
            <CompactActivityRow key={activity.id} activity={activity} />
          ))}
        </ol>
      </TooltipProvider>
      {remaining > 0 && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="text-[11px] font-mono text-muted-foreground hover:text-foreground transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
        >
          {expanded ? '− recolher' : `+${remaining} atividade${remaining > 1 ? 's' : ''}`}
        </button>
      )}
    </div>
  );
}

function CompactActivityRow({ activity }: { activity: ActivityRecord }) {
  const Icon = TYPE_ICONS[activity.type] || FileText;
  const color = TYPE_COLORS[activity.type] || 'text-muted-foreground';
  const isOverdue = !!activity.due_at && new Date(activity.due_at) < new Date();
  const dueLabel = activity.due_at
    ? formatDistanceToNow(new Date(activity.due_at), { addSuffix: true, locale: ptBR })
    : null;
  const createdLabel = formatDistanceToNow(new Date(activity.created_at), {
    addSuffix: true,
    locale: ptBR,
  });

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <li className="flex items-center gap-1.5 text-xs min-w-0 cursor-default">
          <Icon className={cn('h-3 w-3 shrink-0', color)} />
          <span className="truncate flex-1 text-foreground/90">{activity.title}</span>
          <span
            className={cn(
              'shrink-0 rounded px-1 text-[9px] uppercase tracking-wide font-medium',
              isOverdue
                ? 'bg-destructive/15 text-destructive'
                : 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300',
            )}
          >
            {isOverdue ? 'atrasada' : 'pendente'}
          </span>
        </li>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-xs text-xs">
        <div className="font-medium">
          {TYPE_LABELS[activity.type]}: {activity.title}
        </div>
        {dueLabel && (
          <div className={cn(isOverdue && 'text-destructive')}>
            {isOverdue ? 'venceu ' : 'vence '}
            {dueLabel}
          </div>
        )}
        <div className="text-muted-foreground">criada {createdLabel}</div>
      </TooltipContent>
    </Tooltip>
  );
}

function ActivityTimelineItem({
  activity,
  onComplete,
  onDelete,
  completing,
  deleting,
  readOnly,
}: {
  activity: ActivityRecord;
  onComplete: () => void;
  onDelete: () => void;
  completing: boolean;
  deleting: boolean;
  readOnly: boolean;
}) {
  const Icon = TYPE_ICONS[activity.type] || FileText;
  const color = TYPE_COLORS[activity.type] || 'text-muted-foreground';
  const statusBadge = STATUS_BADGE[activity.status] ?? STATUS_BADGE.pending;
  const isCompleted = activity.status === 'completed';

  const dueLabel = activity.due_at
    ? formatDistanceToNow(new Date(activity.due_at), { addSuffix: true, locale: ptBR })
    : null;
  const isOverdue =
    !isCompleted && activity.due_at && new Date(activity.due_at) < new Date();

  return (
    <li
      className={cn(
        'flex items-start gap-3 rounded-md border p-2 transition-colors',
        isCompleted && 'opacity-60',
        'hover:bg-muted/30'
      )}
    >
      <Icon className={cn('h-4 w-4 mt-0.5 shrink-0', color)} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span
            className={cn(
              'text-sm font-medium truncate',
              isCompleted && 'line-through'
            )}
          >
            {activity.title}
          </span>
          <Badge variant="outline" className="text-[10px] uppercase tracking-wide">
            {TYPE_LABELS[activity.type]}
          </Badge>
          <Badge variant="secondary" className={cn('text-[10px]', statusBadge.className)}>
            {statusBadge.label}
          </Badge>
        </div>
        {activity.description && (
          <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
            {activity.description}
          </p>
        )}
        <div className="flex items-center gap-3 mt-1 text-[11px] text-muted-foreground font-mono">
          {dueLabel && (
            <span className={cn('flex items-center gap-1', isOverdue && 'text-destructive')}>
              <Calendar className="h-3 w-3" />
              {isOverdue ? 'atrasada ' : ''}
              {dueLabel}
            </span>
          )}
          <span>
            criada {formatDistanceToNow(new Date(activity.created_at), { addSuffix: true, locale: ptBR })}
          </span>
        </div>
      </div>
      {!readOnly && (
        <div className="flex items-center gap-1 shrink-0">
          {!isCompleted && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={onComplete}
              disabled={completing}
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
            onClick={onDelete}
            disabled={deleting}
            aria-label="remover atividade"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}
    </li>
  );
}

import { useMemo, useState } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { TaskFilters } from '@/components/activities/TaskFilters';
import { TaskRow } from '@/components/activities/TaskRow';
import { CreateActivityDialog } from '@/components/activities/CreateActivityDialog';
import { useOrgActivities, type OrgActivityFilters } from '@/hooks/useActivities';
import { useMembers } from '@/hooks/useMembers';
import { Loader2, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';

export default function Tasks() {
  const [filters, setFilters] = useState<OrgActivityFilters>({});
  const [showCreate, setShowCreate] = useState(false);
  const { data, isLoading, error } = useOrgActivities(filters);
  const { members } = useMembers();

  // Mapa assignee_id -> nome do membro, pra exibir "por atendente" sem join no auth.users.
  const assigneeNames = useMemo(() => {
    const map = new Map<string, string>();
    members.forEach((m) => map.set(m.user_id, m.nome || m.email || m.user_id));
    return map;
  }, [members]);

  // Busca client-side (título, descrição, contato, negociação).
  const rows = useMemo(() => {
    const all = data ?? [];
    if (!filters.search) return all;
    const q = filters.search.toLowerCase();
    return all.filter(
      (a) =>
        a.title?.toLowerCase().includes(q) ||
        a.description?.toLowerCase().includes(q) ||
        a.contact?.name?.toLowerCase().includes(q) ||
        a.deal?.title?.toLowerCase().includes(q)
    );
  }, [data, filters.search]);

  const counts = useMemo(() => {
    const all = data ?? [];
    const now = Date.now();
    return {
      total: all.length,
      pending: all.filter((a) => a.status === 'pending').length,
      overdue: all.filter(
        (a) => a.status === 'pending' && a.due_at && new Date(a.due_at).getTime() < now
      ).length,
    };
  }, [data]);

  return (
    <AppLayout
      title="Tarefas"
      breadcrumbs={[
        { title: 'Gestao', href: '/app' },
        { title: 'Tarefas' },
      ]}
    >
      <div className="space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-[28px] leading-tight tracking-tight text-foreground">Tarefas</h1>
            <p className="text-sm text-muted-foreground tracking-tight">
              Todas as tarefas e atividades da sua organizacao num lugar so
            </p>
          </div>
          <Button onClick={() => setShowCreate(true)} className="shrink-0">
            <Plus className="w-4 h-4 mr-2" />
            Nova tarefa
          </Button>
        </div>

        <TaskFilters filters={filters} onFiltersChange={setFilters} members={members} />

        <CreateActivityDialog open={showCreate} onOpenChange={setShowCreate} selectableOrigin />

        {isLoading && (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
          </div>
        )}

        {error && (
          <Alert variant="destructive">
            <AlertDescription>
              {error instanceof Error ? error.message : 'Erro ao carregar tarefas'}
            </AlertDescription>
          </Alert>
        )}

        {!isLoading && !error && (
          <>
            <p className="text-[11px] text-muted-foreground font-mono tabular-nums uppercase tracking-[0.12em]">
              {counts.total} {counts.total === 1 ? 'tarefa' : 'tarefas'} · {counts.pending} pendentes · {counts.overdue} atrasadas
            </p>

            {rows.length === 0 ? (
              <div className="text-center py-12">
                <p className="text-muted-foreground font-mono text-sm">
                  {filters.search ||
                  (filters.status && filters.status !== 'all') ||
                  (filters.type && filters.type !== 'all') ||
                  (filters.assigneeId && filters.assigneeId !== 'all') ||
                  (filters.origin && filters.origin !== 'all') ||
                  filters.dueFrom ||
                  filters.dueTo
                    ? '// nenhuma tarefa encontrada com os filtros aplicados'
                    : '// nenhuma tarefa registrada ainda'}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {rows.map((activity) => (
                  <TaskRow
                    key={activity.id}
                    activity={activity}
                    assigneeName={activity.assignee_id ? assigneeNames.get(activity.assignee_id) : null}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </AppLayout>
  );
}

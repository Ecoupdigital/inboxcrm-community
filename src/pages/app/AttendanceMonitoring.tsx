import { useMemo } from 'react';
import { Navigate } from 'react-router-dom';
import { AlertTriangle, Loader2 } from 'lucide-react';
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAttendanceMetrics } from '@/hooks/useAttendanceMetrics';
import { useAttendantWorkload } from '@/hooks/useAttendantWorkload';
import { useConversations } from '@/hooks/useConversations';
import { usePermissions } from '@/hooks/usePermissions';
import { useMembers } from '@/hooks/useMembers';

const COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899'];

export default function AttendanceMonitoring() {
  const { isAdmin, loading: permissionsLoading } = usePermissions();
  const { data: metrics = [] } = useAttendanceMetrics(30);
  const { data: workload = [] } = useAttendantWorkload();
  const { allConversations: conversations = [] } = useConversations();
  const { members } = useMembers();

  // All hooks must be called before any conditional return (Rules of Hooks).
  // Build a lookup map for user names.
  const nameByUserId = useMemo(
    () => new Map(members.map((m) => [m.user_id, m.nome])),
    [members]
  );

  // today is the first record (ORDER BY metric_date DESC in SQL function)
  const today = metrics[0];

  const onlineAttendants = workload.filter((w) => w.is_available);
  const totalCapacity = onlineAttendants.reduce((s, w) => s + (w.max_concurrent_chats || 1), 0);
  const totalLoad = onlineAttendants.reduce((s, w) => s + w.current_load, 0);
  const utilizationPct = totalCapacity > 0 ? (totalLoad / totalCapacity) * 100 : 0;

  const oldestPending = useMemo(() => {
    const pending = conversations.filter(
      (c) =>
        !c.assignee_id &&
        c.is_ai_enabled === false &&
        c.handed_over_at != null
    );
    if (!pending.length) return null;
    const oldest = pending.reduce((a, b) =>
      new Date(a.handed_over_at!) < new Date(b.handed_over_at!) ? a : b
    );
    const minutes = Math.floor(
      (Date.now() - new Date(oldest.handed_over_at!).getTime()) / 60000
    );
    return { conv: oldest, minutes, count: pending.length };
  }, [conversations]);

  // Distribuicao de carga atual por atendente (pizza chart) - uses real names
  const distData = workload
    .filter((w) => w.current_load > 0)
    .map((w) => ({
      name: nameByUserId.get(w.user_id) ?? w.user_id.slice(0, 8),
      value: w.current_load,
    }));

  // Historico de handoffs por dia (area chart, ultimos 30d em ordem cronologica)
  const timelineData = metrics
    .slice()
    .reverse()
    .map((m) => ({
      date: m.metric_date,
      handoffs: m.conversations_with_handoff,
    }));

  const offlineCount = workload.filter((w) => !w.is_available).length;

  const showAlert =
    oldestPending != null && oldestPending.minutes > 10 && utilizationPct > 80;

  // Wait for permissions to load before deciding redirect.
  // AdminRoute in App.tsx already covers auth, but this guard prevents
  // a false redirect on the first render when loading=true and isAdmin=false.
  if (permissionsLoading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }
  // Defense in depth: AdminRoute (App.tsx) is the primary gate.
  if (!isAdmin) return <Navigate to="/app/dashboard" replace />;

  return (
    <div className="space-y-6 p-6">
      <h2 className="text-2xl font-bold">Monitoramento de Atendimento</h2>

      {showAlert && (
        <Card className="border-red-500 bg-red-50 dark:bg-red-950">
          <CardContent className="pt-6 flex items-start gap-3">
            <AlertTriangle className="h-6 w-6 text-red-600 flex-shrink-0 mt-0.5" />
            <div>
              <h3 className="font-bold text-red-900 dark:text-red-200">
                Atencao: situacao critica
              </h3>
              <p className="text-sm text-red-800 dark:text-red-300">
                {offlineCount} atendentes offline. Ha {oldestPending!.count} conversa(s)
                aguardando atendente ha {oldestPending!.minutes} min.
                Utilizacao atual dos online: {utilizationPct.toFixed(0)}%.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-normal text-muted-foreground">
              Conversas hoje
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{today?.total_conversations ?? 0}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-normal text-muted-foreground">
              Taxa de handoff
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {today?.handoff_rate != null ? `${today.handoff_rate.toFixed(1)}%` : '0%'}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-normal text-muted-foreground">
              Tempo medio ate humano
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {today?.avg_time_to_pickup_seconds != null
                ? `${Math.round(today.avg_time_to_pickup_seconds)}s`
                : '—'}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-normal text-muted-foreground">
              Atendentes online
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {onlineAttendants.length}
              <span className="text-sm text-muted-foreground"> / {workload.length}</span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Tabela realtime de atendentes */}
      <Card>
        <CardHeader>
          <CardTitle>Atendentes ao vivo</CardTitle>
        </CardHeader>
        <CardContent>
          {workload.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4 text-center">
              Nenhum atendente configurado ainda.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Atendente</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Carga atual</TableHead>
                  <TableHead>Conversas hoje</TableHead>
                  <TableHead>Tempo medio de resposta</TableHead>
                  <TableHead>Ultimo recebido</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {workload.map((w) => {
                  const displayName = nameByUserId.get(w.user_id) ?? w.user_id.slice(0, 8);
                  const avatarInitials = displayName.slice(0, 2).toUpperCase();
                  return (
                    <TableRow key={w.membership_id}>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Avatar className="h-7 w-7">
                            <AvatarFallback className="text-xs">
                              {avatarInitials}
                            </AvatarFallback>
                          </Avatar>
                          <span className="text-sm">{displayName}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge
                          className={
                            w.is_available
                              ? 'bg-green-500 hover:bg-green-500'
                              : 'bg-gray-400 hover:bg-gray-400'
                          }
                        >
                          {w.is_available ? 'Disponível' : 'Indisponível'}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {w.current_load}/{w.max_concurrent_chats || 1}
                      </TableCell>
                      <TableCell>{w.conversations_today}</TableCell>
                      <TableCell>
                        {w.avg_response_time_today_seconds != null
                          ? `${Math.round(w.avg_response_time_today_seconds)}s`
                          : '—'}
                      </TableCell>
                      <TableCell>
                        {w.last_assigned_at
                          ? new Date(w.last_assigned_at).toLocaleTimeString('pt-BR')
                          : '—'}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Graficos */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Distribuicao de carga atual</CardTitle>
          </CardHeader>
          <CardContent style={{ height: 260 }}>
            {distData.length === 0 ? (
              <div className="flex items-center justify-center h-full text-sm text-muted-foreground">
                Nenhuma conversa em atendimento.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={distData}
                    dataKey="value"
                    nameKey="name"
                    outerRadius={90}
                    label={({ name, value }) => `${name}: ${value}`}
                  >
                    {distData.map((_, i) => (
                      <Cell key={i} fill={COLORS[i % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Handoffs nos ultimos 30 dias</CardTitle>
          </CardHeader>
          <CardContent style={{ height: 260 }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={timelineData}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Area
                  type="monotone"
                  dataKey="handoffs"
                  stroke="#3b82f6"
                  fill="#3b82f6"
                  fillOpacity={0.3}
                  name="Handoffs"
                />
              </AreaChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

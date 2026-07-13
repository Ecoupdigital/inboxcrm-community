import { useState } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Loader2, Clock, TrendingUp, AlertTriangle, CheckCircle, MessageSquare, Shield } from 'lucide-react';
import { useSlaMetrics } from '@/hooks/useSlaMetrics';
import { useMembers } from '@/hooks/useMembers';
import { useChannels } from '@/hooks/useChannels';
import { format, subDays } from 'date-fns';

function formatMinutes(val: number | null | undefined): string {
  if (val === null || val === undefined || isNaN(val)) return '--';
  const mins = Math.round(val);
  if (isNaN(mins)) return '--';
  if (mins < 60) return `${mins}min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function pctBadge(val: number | null | undefined) {
  if (val === null || val === undefined || isNaN(val)) return <Badge variant="secondary">--</Badge>;
  const rounded = Math.round(val);
  if (isNaN(rounded)) return <Badge variant="secondary">0%</Badge>;
  if (rounded >= 90) return <Badge className="bg-emerald-500/20 text-emerald-400 border-emerald-500/30">{rounded}%</Badge>;
  if (rounded >= 70) return <Badge className="bg-yellow-500/20 text-yellow-400 border-yellow-500/30">{rounded}%</Badge>;
  return <Badge variant="destructive">{rounded}%</Badge>;
}

export default function SlaMetrics() {
  const today = format(new Date(), 'yyyy-MM-dd');
  const thirtyDaysAgo = format(subDays(new Date(), 30), 'yyyy-MM-dd');

  const [filters, setFilters] = useState({
    since: thirtyDaysAgo,
    until: today,
    assignee_id: '',
    channel_id: '',
  });

  const { data: metrics, isLoading, error, refetch } = useSlaMetrics({
    since: filters.since,
    until: filters.until,
    assignee_id: filters.assignee_id || undefined,
    channel_id: filters.channel_id || undefined,
  });

  const { members } = useMembers();
  const { channels } = useChannels();

  const breadcrumbs = [
    { title: 'Dashboard', href: '/app' },
    { title: 'Métricas SLA' },
  ];

  const kpis = [
    {
      label: 'conversas',
      value: metrics?.total_conversations?.toString() ?? '0',
      icon: MessageSquare,
      color: 'text-blue-400',
    },
    {
      label: '1a resposta avg',
      value: formatMinutes(metrics?.avg_first_response_minutes ?? null),
      icon: Clock,
      color: 'text-purple-400',
    },
    {
      label: '1a resposta p50',
      value: formatMinutes(metrics?.median_first_response_minutes ?? null),
      icon: Clock,
      color: 'text-indigo-400',
    },
    {
      label: '1a resposta p90',
      value: formatMinutes(metrics?.p90_first_response_minutes ?? null),
      icon: TrendingUp,
      color: 'text-cyan-400',
    },
    {
      label: 'resolução avg',
      value: formatMinutes(metrics?.avg_resolution_minutes ?? null),
      icon: CheckCircle,
      color: 'text-emerald-400',
    },
    {
      label: 'sla 1a resposta',
      value: metrics?.sla_first_response_met_pct,
      icon: Shield,
      color: 'text-green-400',
      isBadge: true,
    },
    {
      label: 'sla resolução',
      value: metrics?.sla_resolution_met_pct,
      icon: Shield,
      color: 'text-teal-400',
      isBadge: true,
    },
    {
      label: 'violações agora',
      value: metrics?.conversations_breached_now?.toString() ?? '0',
      icon: AlertTriangle,
      color: (metrics?.conversations_breached_now ?? 0) > 0 ? 'text-destructive' : 'text-muted-foreground',
      highlight: (metrics?.conversations_breached_now ?? 0) > 0,
    },
  ];

  return (
    <AppLayout breadcrumbs={breadcrumbs}>
      <div className="space-y-6">
        {/* Header */}
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Métricas SLA</h1>
          <p className="text-sm text-muted-foreground font-mono">// Tempo de resposta e resolução das conversas</p>
        </div>

        {/* Fase 68-03 GESTAO-18: banner quando SLA está desabilitado */}
        {metrics?.disabled && (
          <Alert>
            <Shield className="h-4 w-4" />
            <AlertDescription>
              SLA desabilitado nas configurações. Ative em <strong>Configurações &gt; SLA</strong> para começar a coletar métricas.
            </AlertDescription>
          </Alert>
        )}

        {/* Filters */}
        <div className="flex flex-wrap items-end gap-4">
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">De</Label>
            <Input
              type="date"
              aria-label="Data inicial do período"
              value={filters.since}
              onChange={(e) => setFilters(prev => ({ ...prev, since: e.target.value }))}
              className="w-40 h-9 text-sm"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Até</Label>
            <Input
              type="date"
              aria-label="Data final do período"
              value={filters.until}
              onChange={(e) => setFilters(prev => ({ ...prev, until: e.target.value }))}
              className="w-40 h-9 text-sm"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Atendente</Label>
            <Select
              value={filters.assignee_id}
              onValueChange={(v) => setFilters(prev => ({ ...prev, assignee_id: v === 'all' ? '' : v }))}
            >
              <SelectTrigger className="w-44 h-9 text-sm">
                <SelectValue placeholder="Todos" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos</SelectItem>
                {members.map((m) => (
                  <SelectItem key={m.user_id} value={m.user_id}>
                    {m.nome || m.email}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Canal</Label>
            <Select
              value={filters.channel_id}
              onValueChange={(v) => setFilters(prev => ({ ...prev, channel_id: v === 'all' ? '' : v }))}
            >
              <SelectTrigger className="w-44 h-9 text-sm">
                <SelectValue placeholder="Todos" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos</SelectItem>
                {channels.map((ch) => (
                  <SelectItem key={ch.id} value={ch.id}>
                    {ch.type} ({ch.provider})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Error state: honest error with retry, no silent zeros */}
        {error && (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription className="flex items-center justify-between gap-4">
              <span>Falha ao carregar as métricas de SLA: {(error as Error).message}</span>
              <Button variant="outline" size="sm" onClick={() => refetch()}>Tentar novamente</Button>
            </AlertDescription>
          </Alert>
        )}

        {/* KPI Grid: only render when there is no error */}
        {isLoading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : !isLoading && !error && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {kpis.map((kpi) => (
              <Card key={kpi.label} className={kpi.highlight ? 'border-destructive/50' : ''}>
                <CardContent className="p-5">
                  <div className="flex items-center gap-2 mb-3">
                    <kpi.icon className={`h-4 w-4 ${kpi.color}`} />
                    <span className="text-xs text-muted-foreground font-medium">{kpi.label}</span>
                  </div>
                  {kpi.isBadge ? (
                    <div className="text-xl">{pctBadge(kpi.value as number | null)}</div>
                  ) : (
                    <p className={`text-2xl font-semibold font-mono tabular-nums ${kpi.highlight ? 'text-destructive animate-pulse' : ''}`}>
                      {kpi.value}
                    </p>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {/* Info footer: only show when no error */}
        {!error && (
          <p className="text-xs text-muted-foreground">
            aguardando agora: {metrics?.conversations_waiting_now ?? 0} conversas
            {' • '}
            periodo: {filters.since} a {filters.until}
          </p>
        )}
      </div>
    </AppLayout>
  );
}

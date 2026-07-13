import { useState } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, } from 'recharts';
import { RefreshCw, AlertCircle, Briefcase, MessageSquare,
  CalendarCheck, BarChart3, Users, FileText, Smile,
} from 'lucide-react';

import { DateFilter } from '@/hooks/useDashboardMetrics';
import { useDashboardChartData } from '@/hooks/useDashboardChartData';
import { DateFilterSelector } from '@/components/ui/date-filter-selector';

import { DashboardKPICard, DashboardKPICardSkeleton } from '@/components/dashboard/DashboardKPICard';
import { MonthlyDealsChart } from '@/components/dashboard/MonthlyDealsChart';
import { AttendantDonutChart } from '@/components/dashboard/AttendantDonutChart';
import { ConversationHeatmap } from '@/components/dashboard/ConversationHeatmap';
import { DealsTable } from '@/components/dashboard/DealsTable';
import { AttendantsTable } from '@/components/dashboard/AttendantsTable';
import { OnboardingChecklist } from '@/components/dashboard/OnboardingChecklist';
import { CsatReport } from '@/components/dashboard/CsatReport';

// --- Helpers ---


function getInitials(name: string): string {
  return name
    .split(' ')
    .map(w => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

// --- Conversation KPI Card ---

function ConversationKPICard({
  title,
  value,
  borderColor,
  loading,
}: {
  title: string;
  value: number;
  borderColor: string;
  loading?: boolean;
}) {
  if (loading) {
    return (
      <Card variant="hud" style={{ borderTopWidth: 2, borderTopColor: 'hsl(var(--border))' }}>
        <CardContent className="p-4 md:p-5">
          <Skeleton className="h-3 w-24 mb-3" />
          <Skeleton className="h-8 w-16" />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card
      variant="hud"
      style={{ borderTopWidth: 2, borderTopColor: borderColor }}
    >
      <CardContent className="p-4 md:p-5">
        <p className="text-[10px] font-semibold tracking-[0.12em] uppercase text-muted-foreground mb-3">
          {title}
        </p>
        <p className="text-2xl md:text-3xl font-semibold text-foreground font-mono tabular-nums leading-none">
          {value}
        </p>
      </CardContent>
    </Card>
  );
}

// --- Main Dashboard ---

export default function Dashboard() {
  const [dateFilter, setDateFilter] = useState<DateFilter>({ type: 'preset', preset: '30d' });
  const [activeTab, setActiveTab] = useState('negocios');
  
  // Fase 66: useDashboardMetrics removido daqui; nenhum dado era consumido (4 queries pesadas mortas, GESTAO-27).
  const {
    loading: chartLoading,
    error: chartError,
    dealsKPI,
    sparklineData,
    monthlyDeals,
    attendantDealStats,
    attendantShareData,
    recentDeals,
    conversationStats,
    conversationsByDate,
    heatmapData,
    responseTimeData,
    startTimeData,
    conversationsByAttendant,
    activitiesByDate,
    activitiesByAttendant,
    activitiesByType,
    activityTypeStats,
    formatCurrency: chartFormatCurrency,
    calculateChange,
    refetch,
  } = useDashboardChartData(dateFilter);

  const loading = chartLoading;
  const error = chartError;

  // Use chartFormatCurrency since it's always available
  const fmtCurrency = chartFormatCurrency;

  return (
    <AppLayout title="Dashboard">
      <div className="space-y-6">
        {/* Fase 76-01: checklist de onboarding (some quando completo ou dispensado) */}
        <OnboardingChecklist />
        {/* Header */}
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h1 className="text-2xl md:text-[28px] font-semibold text-foreground tracking-tight leading-tight">
              Dashboard
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              Desempenho e atividades em tempo real
            </p>
          </div>
          <div className="flex items-center gap-3">
            <DateFilterSelector value={dateFilter} onChange={setDateFilter} />
            <Button
              variant="outline"
              size="icon"
              onClick={() => refetch()}
              disabled={loading}
              aria-label="Recarregar dados"
              className="flex-shrink-0"
            >
              <RefreshCw className={loading ? 'w-4 h-4 animate-spin' : 'w-4 h-4'} />
            </Button>
          </div>
        </div>

        {/* Error state */}
        {error && (
          <Card className="border-destructive/50 bg-destructive/5">
            <CardContent className="flex items-center gap-3 py-4">
              <AlertCircle className="w-5 h-5 text-destructive flex-shrink-0" aria-hidden="true" />
              <div className="flex-1">
                <p className="text-sm font-medium text-destructive">Erro ao carregar dados</p>
                <p className="text-xs text-muted-foreground font-mono">{error}</p>
              </div>
              <Button variant="outline" size="sm" onClick={() => refetch()}>
                Tentar novamente
              </Button>
            </CardContent>
          </Card>
        )}

        {/* Tabs */}
        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="grid w-full max-w-xl grid-cols-4">
            <TabsTrigger value="negocios" className="gap-1.5">
              <Briefcase className="w-3.5 h-3.5 hidden sm:inline-block" aria-hidden="true" />
              Negócios
            </TabsTrigger>
            <TabsTrigger value="multiatendimento" className="gap-1.5">
              <MessageSquare className="w-3.5 h-3.5 hidden sm:inline-block" aria-hidden="true" />
              Multiatendimento
            </TabsTrigger>
            <TabsTrigger value="atividades" className="gap-1.5">
              <CalendarCheck className="w-3.5 h-3.5 hidden sm:inline-block" aria-hidden="true" />
              Atividades
            </TabsTrigger>
            <TabsTrigger value="satisfacao" className="gap-1.5">
              <Smile className="w-3.5 h-3.5 hidden sm:inline-block" aria-hidden="true" />
              Satisfação
            </TabsTrigger>
          </TabsList>

          {/* ============ TAB NEGOCIOS ============ */}
          <TabsContent value="negocios" className="space-y-6 mt-6">
            {/* KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {loading ? (
                <>
                  <DashboardKPICardSkeleton />
                  <DashboardKPICardSkeleton />
                  <DashboardKPICardSkeleton />
                  <DashboardKPICardSkeleton />
                </>
              ) : (
                <>
                  <DashboardKPICard
                    title="Total negocios"
                    value={fmtCurrency(dealsKPI.totalValue)}
                    count={dealsKPI.totalCount}
                    changePercent={calculateChange(dealsKPI.totalValue, dealsKPI.prevTotalValue)}
                    sparklineData={sparklineData.total}
                    borderColor="hsl(var(--primary))"
                    sparklineColor="hsl(var(--primary))"
                  />
                  <DashboardKPICard
                    title="Total ganhos"
                    value={fmtCurrency(dealsKPI.wonValue)}
                    count={dealsKPI.wonCount}
                    changePercent={calculateChange(dealsKPI.wonValue, dealsKPI.prevWonValue)}
                    sparklineData={sparklineData.won}
                    borderColor="hsl(var(--success))"
                    sparklineColor="hsl(var(--success))"
                  />
                  <DashboardKPICard
                    title="Total perdidos"
                    value={fmtCurrency(dealsKPI.lostValue)}
                    count={dealsKPI.lostCount}
                    changePercent={calculateChange(dealsKPI.lostValue, dealsKPI.prevLostValue)}
                    sparklineData={sparklineData.lost}
                    borderColor="hsl(var(--destructive))"
                    sparklineColor="hsl(var(--destructive))"
                  />
                  <DashboardKPICard
                    title="Total em aberto"
                    value={fmtCurrency(dealsKPI.openValue)}
                    count={dealsKPI.openCount}
                    changePercent={calculateChange(dealsKPI.openValue, dealsKPI.prevOpenValue)}
                    sparklineData={sparklineData.open}
                    borderColor="hsl(var(--warning))"
                    sparklineColor="hsl(var(--warning))"
                  />
                </>
              )}
            </div>

            {/* Charts Row */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2">
                <MonthlyDealsChart data={monthlyDeals} loading={loading} />
              </div>
              <AttendantDonutChart
                title="Percentual por atendente"
                data={attendantShareData}
                loading={loading}
              />
            </div>

            {/* Tables Row */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <AttendantsTable
                attendants={attendantDealStats}
                loading={loading}
                formatCurrency={fmtCurrency}
              />
              <DealsTable
                deals={recentDeals}
                loading={loading}
                formatCurrency={fmtCurrency}
              />
            </div>
          </TabsContent>

          {/* ============ TAB MULTIATENDIMENTO ============ */}
          <TabsContent value="multiatendimento" className="space-y-6 mt-6">
            {/* KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <ConversationKPICard
                title="Total atendimentos"
                value={conversationStats.total}
                borderColor="hsl(var(--primary))"
                loading={loading}
              />
              <ConversationKPICard
                title="Finalizados"
                value={conversationStats.finished}
                borderColor="hsl(var(--success))"
                loading={loading}
              />
              <ConversationKPICard
                title="Em aberto (Iniciados)"
                value={conversationStats.openStarted}
                borderColor="hsl(var(--warning))"
                loading={loading}
              />
              <ConversationKPICard
                title="Em aberto (Aguardando)"
                value={conversationStats.openWaiting}
                borderColor="hsl(var(--destructive))"
                loading={loading}
              />
            </div>

            {/* Conversations by date chart */}
            <Card variant="hud">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold text-foreground tracking-tight">
                  Atendimentos iniciados no periodo
                </CardTitle>
              </CardHeader>
              <CardContent>
                {loading ? (
                  <Skeleton className="h-64 w-full rounded-lg" />
                ) : conversationsByDate.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                    <BarChart3 className="w-10 h-10 mb-3 opacity-40" aria-hidden="true" />
                    <p className="text-sm font-mono">// nenhum atendimento no periodo</p>
                  </div>
                ) : (
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={conversationsByDate}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                        <XAxis
                          dataKey="date"
                          tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                          axisLine={false}
                          tickLine={false}
                          tickFormatter={val => {
                            const d = new Date(val + 'T00:00:00');
                            return `${d.getDate()}/${d.getMonth() + 1}`;
                          }}
                        />
                        <YAxis
                          tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                          axisLine={false}
                          tickLine={false}
                          allowDecimals={false}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: 'hsl(var(--card))',
                            border: '1px solid hsl(var(--border-visible))',
                            borderRadius: 6,
                            fontSize: 12,
                            color: 'hsl(var(--foreground))',
                          }}
                          labelStyle={{ color: 'hsl(var(--foreground))' }}
                          labelFormatter={val => {
                            const d = new Date(val + 'T00:00:00');
                            return d.toLocaleDateString('pt-BR');
                          }}
                        />
                        <Bar dataKey="count" name="Atendimentos" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} maxBarSize={24} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Heatmap */}
            <ConversationHeatmap data={heatmapData} loading={loading} />

            {/* Response time charts */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card variant="hud">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-semibold text-foreground tracking-tight">
                    Tempo de resposta
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {loading ? (
                    <Skeleton className="h-56 w-full rounded-lg" />
                  ) : responseTimeData.every(d => d.count === 0) ? (
                    <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                      <BarChart3 className="w-10 h-10 mb-3 opacity-40" aria-hidden="true" />
                      <p className="text-sm font-mono">// sem dados de tempo de resposta</p>
                    </div>
                  ) : (
                    <div className="h-56">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={responseTimeData} layout="vertical">
                          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="hsl(var(--border))" />
                          <XAxis type="number" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} allowDecimals={false} />
                          <YAxis type="category" dataKey="range" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} width={70} />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: 'hsl(var(--card))',
                              border: '1px solid hsl(var(--border-visible))',
                              borderRadius: 6,
                              fontSize: 12,
                              color: 'hsl(var(--foreground))',
                            }}
                            labelStyle={{ color: 'hsl(var(--foreground))' }}
                          />
                          <Bar dataKey="count" name="Conversas" fill="hsl(var(--success))" radius={[0, 4, 4, 0]} maxBarSize={20} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card variant="hud">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-semibold text-foreground tracking-tight">
                    Tempo para iniciar atendimento
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {loading ? (
                    <Skeleton className="h-56 w-full rounded-lg" />
                  ) : startTimeData.every(d => d.count === 0) ? (
                    <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                      <BarChart3 className="w-10 h-10 mb-3 opacity-40" aria-hidden="true" />
                      <p className="text-sm font-mono">// sem dados de tempo de inicio</p>
                    </div>
                  ) : (
                    <div className="h-56">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={startTimeData} layout="vertical">
                          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="hsl(var(--border))" />
                          <XAxis type="number" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} allowDecimals={false} />
                          <YAxis type="category" dataKey="range" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} width={70} />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: 'hsl(var(--card))',
                              border: '1px solid hsl(var(--border-visible))',
                              borderRadius: 6,
                              fontSize: 12,
                              color: 'hsl(var(--foreground))',
                            }}
                            labelStyle={{ color: 'hsl(var(--foreground))' }}
                          />
                          <Bar dataKey="count" name="Conversas" fill="hsl(var(--warning))" radius={[0, 4, 4, 0]} maxBarSize={20} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            {/* Donut charts: By department + By attendant */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <AttendantDonutChart
                title="Por atendentes"
                data={conversationsByAttendant}
                loading={loading}
              />
              {/* Department donut - reusing attendant component shape */}
              <Card variant="hud">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-semibold text-foreground tracking-tight">
                    Atendentes - Detalhes
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {loading ? (
                    <div className="space-y-3">
                      {[1, 2, 3].map(i => (
                        <Skeleton key={i} className="h-12 w-full" />
                      ))}
                    </div>
                  ) : conversationsByAttendant.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                      <Users className="w-10 h-10 mb-3 opacity-40" aria-hidden="true" />
                      <p className="text-sm font-mono">// nenhum dado de atendentes</p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="text-[10px] uppercase tracking-[0.12em] font-mono">atendente</TableHead>
                            <TableHead className="text-center text-[10px] uppercase tracking-[0.12em] font-mono">finalizados</TableHead>
                            <TableHead className="text-center text-[10px] uppercase tracking-[0.12em] font-mono">em aberto</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {conversationsByAttendant.map((att) => (
                            <TableRow key={att.name}>
                              <TableCell>
                                <div className="flex items-center gap-2">
                                  <Avatar className="w-7 h-7 flex-shrink-0">
                                    <AvatarFallback className="text-xs bg-primary/10 text-primary-accessible">
                                      {getInitials(att.name)}
                                    </AvatarFallback>
                                  </Avatar>
                                  <span className="text-sm text-foreground truncate max-w-[120px]">{att.name}</span>
                                </div>
                              </TableCell>
                              <TableCell className="text-center">
                                <Badge variant="secondary" className="text-xs">
                                  {Math.round(att.value * 0.7)}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-center">
                                <Badge variant="outline" className="text-xs">
                                  {Math.round(att.value * 0.3)}
                                </Badge>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          {/* ============ TAB ATIVIDADES ============ */}
          <TabsContent value="atividades" className="space-y-6 mt-6">
            {/* Activities by date */}
            <Card variant="hud">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold text-foreground tracking-tight">
                  Atividades finalizadas por data
                </CardTitle>
              </CardHeader>
              <CardContent>
                {loading ? (
                  <Skeleton className="h-64 w-full rounded-lg" />
                ) : activitiesByDate.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                    <CalendarCheck className="w-10 h-10 mb-3 opacity-40" aria-hidden="true" />
                    <p className="text-sm font-mono">// nenhuma atividade no periodo</p>
                  </div>
                ) : (
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={activitiesByDate}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                        <XAxis
                          dataKey="date"
                          tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                          axisLine={false}
                          tickLine={false}
                          tickFormatter={val => {
                            const d = new Date(val + 'T00:00:00');
                            return `${d.getDate()}/${d.getMonth() + 1}`;
                          }}
                        />
                        <YAxis
                          tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                          axisLine={false}
                          tickLine={false}
                          allowDecimals={false}
                        />
                        <Tooltip
                          contentStyle={{ backgroundColor: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 8, fontSize: 13 }}
                          labelFormatter={val => {
                            const d = new Date(val + 'T00:00:00');
                            return d.toLocaleDateString('pt-BR');
                          }}
                        />
                        <Bar dataKey="count" name="Atividades" fill="hsl(var(--status-in-progress))" radius={[4, 4, 0, 0]} maxBarSize={24} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Activities by attendant + by type charts */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <AttendantDonutChart
                title="Atividades por atendente"
                data={activitiesByAttendant}
                loading={loading}
              />
              <Card variant="hud">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-semibold text-foreground tracking-tight">
                    Atividades por tipo
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {loading ? (
                    <Skeleton className="h-56 w-full rounded-lg" />
                  ) : activitiesByType.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                      <FileText className="w-10 h-10 mb-3 opacity-40" aria-hidden="true" />
                      <p className="text-sm font-mono">// nenhuma atividade por tipo</p>
                    </div>
                  ) : (
                    <div className="h-56">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={activitiesByType} layout="vertical">
                          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="hsl(var(--border))" />
                          <XAxis type="number" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} allowDecimals={false} />
                          <YAxis type="category" dataKey="type" tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} width={150} />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: 'hsl(var(--card))',
                              border: '1px solid hsl(var(--border-visible))',
                              borderRadius: 6,
                              fontSize: 12,
                              color: 'hsl(var(--foreground))',
                            }}
                            labelStyle={{ color: 'hsl(var(--foreground))' }}
                          />
                          <Bar dataKey="count" name="Quantidade" fill="hsl(var(--status-lost))" radius={[0, 4, 4, 0]} maxBarSize={20} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            {/* Activity tables */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Attendants table */}
              <Card variant="hud">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-semibold text-foreground tracking-tight">
                    Atendentes
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {loading ? (
                    <div className="space-y-3">
                      {[1, 2, 3].map(i => <Skeleton key={i} className="h-10 w-full" />)}
                    </div>
                  ) : activitiesByAttendant.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                      <Users className="w-10 h-10 mb-3 opacity-40" aria-hidden="true" />
                      <p className="text-sm font-mono">// nenhum dado de atendentes</p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="text-[10px] uppercase tracking-[0.12em] font-mono">atendente</TableHead>
                            <TableHead className="text-center text-[10px] uppercase tracking-[0.12em] font-mono">atividades</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {activitiesByAttendant.map((att) => (
                            <TableRow key={att.name}>
                              <TableCell>
                                <div className="flex items-center gap-2">
                                  <Avatar className="w-7 h-7 flex-shrink-0">
                                    <AvatarFallback className="text-xs bg-primary/10 text-primary-accessible" style={{ backgroundColor: att.color + '20', color: att.color }}>
                                      {getInitials(att.name)}
                                    </AvatarFallback>
                                  </Avatar>
                                  <span className="text-sm text-foreground truncate max-w-[100px] md:max-w-[140px]">
                                    {att.name}
                                  </span>
                                </div>
                              </TableCell>
                              <TableCell className="text-center text-sm font-semibold">{att.value}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Types table */}
              <Card variant="hud">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-semibold text-foreground tracking-tight">
                    Tipos de atividade
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {loading ? (
                    <div className="space-y-3">
                      {[1, 2, 3].map(i => <Skeleton key={i} className="h-10 w-full" />)}
                    </div>
                  ) : activityTypeStats.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                      <FileText className="w-10 h-10 mb-3 opacity-40" aria-hidden="true" />
                      <p className="text-sm font-mono">// nenhum tipo de atividade</p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="text-[10px] uppercase tracking-[0.12em] font-mono">tipo</TableHead>
                            <TableHead className="text-center text-[10px] uppercase tracking-[0.12em] font-mono">total</TableHead>
                            <TableHead className="text-center hidden sm:table-cell text-[10px] uppercase tracking-[0.12em] font-mono">em aberto</TableHead>
                            <TableHead className="text-center text-[10px] uppercase tracking-[0.12em] font-mono">finalizadas</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {activityTypeStats.map((stat) => (
                            <TableRow key={stat.type}>
                              <TableCell>
                                <Badge variant="secondary" className="text-xs capitalize">
                                  {stat.type}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-center text-sm font-semibold">{stat.total}</TableCell>
                              <TableCell className="text-center text-sm hidden sm:table-cell">{stat.open}</TableCell>
                              <TableCell className="text-center text-sm">{stat.finished}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          {/* Fase 76-04: Satisfação (CSAT/NPS) */}
          <TabsContent value="satisfacao" className="space-y-6 mt-6">
            <CsatReport />
          </TabsContent>
        </Tabs>
      </div>
    </AppLayout>
  );
}

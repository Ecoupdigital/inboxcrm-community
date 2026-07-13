/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useMemo } from 'react';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  CheckCircle,
  XCircle,
  Clock,
  AlertCircle,
  Eye,
  Loader2,
  RefreshCw,
  PlayCircle,
  Search,
  Filter,
  Calendar,
  TrendingUp,
} from 'lucide-react';
import { useAutomationExecutions } from '@/hooks/useAutomationExecutions';
import { Separator } from '@/components/ui/separator';
import { CodeBlock } from '@/components/ui/code-block';
import { TerminalCard } from '@/components/ui/terminal-card';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';

interface AutomationExecutionLogsProps {
  automationId: string;
}

type StatusFilter = 'all' | 'completed' | 'failed' | 'running' | 'pending' | 'cancelled';
type DateFilter = 'all' | 'today' | 'week' | 'month' | 'custom';

export function AutomationExecutionLogs({ automationId }: AutomationExecutionLogsProps) {
  const { executions, loading, getExecutionDetails, refetch } = useAutomationExecutions(automationId);
  const [selectedExecution, setSelectedExecution] = useState<any>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [dateFilter, setDateFilter] = useState<DateFilter>('all');
  const [viewMode, setViewMode] = useState<'table' | 'timeline'>('table');
  const [hideSimulations, setHideSimulations] = useState(true);
  const [rerunning, setRerunning] = useState(false);
  const { toast } = useToast();

  const handleViewDetails = async (executionId: string) => {
    setLoadingDetails(true);
    const details = await getExecutionDetails(executionId);
    setSelectedExecution(details);
    setDetailsOpen(true);
    setLoadingDetails(false);
  };

  // Fase 74-03: re-rodar a partir do nó que falhou, SEMPRE em modo simulate
  // (proteção REGRA DE OURO — re-run real fica fora de escopo: risco de disparo).
  const handleRerunFromNode = async (nodeExec: { node_id: string }) => {
    const exec = selectedExecution?.execution;
    if (!exec) return;
    setRerunning(true);
    try {
      const { data, error } = await supabase.functions.invoke('automation-executor', {
        body: {
          automation_id: automationId,
          org_id: exec.org_id,
          simulate: true,
          trigger_data: exec.trigger_data,
          context: exec.context_data,
          resume_from_node_id: nodeExec.node_id,
        },
      });
      if (error || data?.error) throw new Error(error?.message || data?.error);
      toast({
        title: 'Re-execução simulada concluída',
        description: 'Rodou a partir do nó em modo simulação (nenhuma ação real disparada).',
      });
      await refetch();
    } catch (e: unknown) {
      toast({ title: 'Falha ao re-rodar', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setRerunning(false);
    }
  };

  // Filtrar execuções
  const filteredExecutions = useMemo(() => {
    return executions.filter((execution) => {
      // Filtro de busca
      const matchesSearch =
        searchQuery === '' ||
        execution.id.toLowerCase().includes(searchQuery.toLowerCase()) ||
        execution.error_message?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        JSON.stringify(execution.trigger_data || {}).toLowerCase().includes(searchQuery.toLowerCase());

      // Filtro de status
      const matchesStatus = statusFilter === 'all' || execution.status === statusFilter;

      // Fase 74-03: ocultar simulações por padrão (visão de produção)
      const matchesSimulation = !hideSimulations || !execution.is_simulation;

      // Filtro de data
      const matchesDate = (() => {
        if (dateFilter === 'all') return true;
        
        const started = new Date(execution.started_at);
        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const weekAgo = new Date(today);
        weekAgo.setDate(weekAgo.getDate() - 7);
        const monthAgo = new Date(today);
        monthAgo.setMonth(monthAgo.getMonth() - 1);

        switch (dateFilter) {
          case 'today':
            return started >= today;
          case 'week':
            return started >= weekAgo;
          case 'month':
            return started >= monthAgo;
          default:
            return true;
        }
      })();

      return matchesSearch && matchesStatus && matchesDate && matchesSimulation;
    });
  }, [executions, searchQuery, statusFilter, dateFilter, hideSimulations]);

  // Estatísticas
  const stats = useMemo(() => {
    const total = filteredExecutions.length;
    const completed = filteredExecutions.filter(e => e.status === 'completed').length;
    const failed = filteredExecutions.filter(e => e.status === 'failed').length;
    const running = filteredExecutions.filter(e => e.status === 'running').length;
    const successRate = total > 0 ? Math.round((completed / total) * 100) : 0;

    return { total, completed, failed, running, successRate };
  }, [filteredExecutions]);

  const getStatusBadge = (status: string) => {
    const variants = {
      completed: { variant: 'default' as const, icon: CheckCircle, label: 'Concluída', color: 'text-green-600' },
      failed: { variant: 'destructive' as const, icon: XCircle, label: 'Falhou', color: 'text-red-600' },
      running: { variant: 'secondary' as const, icon: Loader2, label: 'Executando', color: 'text-blue-600' },
      pending: { variant: 'outline' as const, icon: Clock, label: 'Pendente', color: 'text-yellow-600' },
      cancelled: { variant: 'outline' as const, icon: AlertCircle, label: 'Cancelada', color: 'text-gray-600' },
    };

    const config = variants[status as keyof typeof variants] || variants.pending;
    const Icon = config.icon;

    return (
      <Badge variant={config.variant} className="flex items-center gap-1 w-fit">
        <Icon className={`h-3 w-3 ${status === 'running' ? 'animate-spin' : ''}`} />
        {config.label}
      </Badge>
    );
  };

  const formatDuration = (started: string, completed?: string) => {
    if (!completed) return '-';
    const start = new Date(started);
    const end = new Date(completed);
    const duration = end.getTime() - start.getTime();

    if (duration < 1000) return `${duration}ms`;
    if (duration < 60000) return `${(duration / 1000).toFixed(1)}s`;
    return `${(duration / 60000).toFixed(1)}min`;
  };

  const renderTimelineView = () => {
    return (
      <div className="space-y-4">
        {filteredExecutions.map((execution, index) => {
          const isLast = index === filteredExecutions.length - 1;
          return (
            <div key={execution.id} className="flex gap-4">
              {/* Timeline line */}
              <div className="flex flex-col items-center">
                <div className={`w-3 h-3 rounded-full border-2 ${
                  execution.status === 'completed' ? 'bg-green-500 border-green-600' :
                  execution.status === 'failed' ? 'bg-red-500 border-red-600' :
                  execution.status === 'running' ? 'bg-blue-500 border-blue-600 animate-pulse' :
                  'bg-yellow-500 border-yellow-600'
                }`} />
                {!isLast && (
                  <div className={`w-0.5 flex-1 ${
                    execution.status === 'completed' ? 'bg-green-200' :
                    execution.status === 'failed' ? 'bg-red-200' :
                    'bg-gray-200'
                  }`} style={{ minHeight: '40px' }} />
                )}
              </div>

              {/* Content */}
              <div className="flex-1 pb-4">
                <Card className="hover:shadow-md transition-shadow">
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        {getStatusBadge(execution.status)}
                        <span className="text-sm text-muted-foreground">
                          {format(new Date(execution.started_at), "dd/MM/yyyy 'às' HH:mm:ss", { locale: ptBR })}
                        </span>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleViewDetails(execution.id)}
                      >
                        <Eye className="h-4 w-4 mr-2" />
                        Detalhes
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="grid grid-cols-4 gap-4 text-sm">
                      <div>
                        <span className="text-muted-foreground">Nós:</span>
                        <div className="flex gap-2 mt-1">
                          <span className="text-green-600 font-medium">✓ {execution.completed_nodes}</span>
                          {execution.failed_nodes > 0 && (
                            <span className="text-red-600 font-medium">✗ {execution.failed_nodes}</span>
                          )}
                          {execution.skipped_nodes > 0 && (
                            <span className="text-yellow-600 font-medium">⊘ {execution.skipped_nodes}</span>
                          )}
                        </div>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Duração:</span>
                        <div className="font-mono mt-1">
                          {formatDuration(execution.started_at, execution.completed_at)}
                        </div>
                      </div>
                      <div className="col-span-2">
                        {execution.error_message && (
                          <div className="text-sm text-red-600 truncate" title={execution.error_message}>
                            <strong>Erro:</strong> {execution.error_message}
                          </div>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (executions.length === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center justify-center py-12">
          <PlayCircle className="h-12 w-12 text-muted-foreground mb-4" />
          <p className="text-muted-foreground text-center font-mono text-sm">
            // nenhuma execução registrada ainda
            <br />
            &gt; ative a automação para começar a processar eventos
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between mb-4">
            <CardTitle className="text-lg">Histórico de Execuções</CardTitle>
            <Button variant="outline" size="sm" onClick={refetch}>
              <RefreshCw className="h-4 w-4 mr-2" />
              Atualizar
            </Button>
          </div>

          {/* Estatísticas */}
          <div className="grid grid-cols-5 gap-4 mb-4">
            <Card>
              <CardContent className="pt-4">
                <div className="text-2xl font-semibold">{stats.total}</div>
                <div className="text-xs text-muted-foreground">Total</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-4">
                <div className="text-2xl font-semibold text-green-600">{stats.completed}</div>
                <div className="text-xs text-muted-foreground">Concluídas</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-4">
                <div className="text-2xl font-semibold text-red-600">{stats.failed}</div>
                <div className="text-xs text-muted-foreground">Falharam</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-4">
                <div className="text-2xl font-semibold text-blue-600">{stats.running}</div>
                <div className="text-xs text-muted-foreground">Executando</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-4">
                <div className="text-2xl font-semibold flex items-center gap-1">
                  <TrendingUp className="h-5 w-5" />
                  {stats.successRate}%
                </div>
                <div className="text-xs text-muted-foreground">Taxa de Sucesso</div>
              </CardContent>
            </Card>
          </div>

          {/* Filtros */}
          <div className="flex items-center gap-4 mb-4">
            {/* Busca */}
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Buscar execuções..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9"
              />
            </div>

            {/* Filtro de Status */}
            <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as StatusFilter)}>
              <SelectTrigger className="w-[150px]">
                <Filter className="h-4 w-4 mr-2" />
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos</SelectItem>
                <SelectItem value="completed">Concluídas</SelectItem>
                <SelectItem value="failed">Falharam</SelectItem>
                <SelectItem value="running">Executando</SelectItem>
                <SelectItem value="pending">Pendentes</SelectItem>
                <SelectItem value="cancelled">Canceladas</SelectItem>
              </SelectContent>
            </Select>

            {/* Filtro de Data */}
            <Select value={dateFilter} onValueChange={(value) => setDateFilter(value as DateFilter)}>
              <SelectTrigger className="w-[150px]">
                <Calendar className="h-4 w-4 mr-2" />
                <SelectValue placeholder="Período" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todo período</SelectItem>
                <SelectItem value="today">Hoje</SelectItem>
                <SelectItem value="week">Última semana</SelectItem>
                <SelectItem value="month">Último mês</SelectItem>
              </SelectContent>
            </Select>

            {/* Fase 74-03: alternar visibilidade das simulações (dry-run) */}
            <Button
              variant={hideSimulations ? 'ghost' : 'default'}
              size="sm"
              className="h-9"
              onClick={() => setHideSimulations((v) => !v)}
              title="Mostrar/ocultar execuções de simulação (dry-run)"
            >
              <PlayCircle className="h-4 w-4 mr-2" />
              {hideSimulations ? 'Mostrar simulações' : 'Ocultando reais'}
            </Button>

            {/* Modo de visualização */}
            <div className="flex gap-1 border rounded-md">
              <Button
                variant={viewMode === 'table' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setViewMode('table')}
                className="h-9"
              >
                Tabela
              </Button>
              <Button
                variant={viewMode === 'timeline' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setViewMode('timeline')}
                className="h-9"
              >
                Timeline
              </Button>
            </div>

            {/* Contador */}
            <div className="text-sm text-muted-foreground">
              {filteredExecutions.length} de {executions.length}
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {filteredExecutions.length === 0 ? (
            <div className="text-center py-12">
              <p className="text-muted-foreground font-mono text-sm">// nenhuma execução encontrada com os filtros aplicados</p>
            </div>
          ) : viewMode === 'table' ? (
            <ScrollArea className="h-[500px]">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Data/Hora</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Nós</TableHead>
                    <TableHead>Duração</TableHead>
                    <TableHead>Erro</TableHead>
                    <TableHead className="text-right">Ações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredExecutions.map((execution) => (
                    <TableRow key={execution.id}>
                      <TableCell className="font-mono text-sm">
                        {format(new Date(execution.started_at), "dd/MM/yyyy 'às' HH:mm:ss", { locale: ptBR })}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          {getStatusBadge(execution.status)}
                          {execution.is_simulation && (
                            <Badge variant="outline" className="text-xs">Simulação</Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col text-sm">
                          <span className="text-green-600">✓ {execution.completed_nodes}</span>
                          {execution.failed_nodes > 0 && (
                            <span className="text-red-600">✗ {execution.failed_nodes}</span>
                          )}
                          {execution.skipped_nodes > 0 && (
                            <span className="text-yellow-600">⊘ {execution.skipped_nodes}</span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="font-mono text-sm">
                        {formatDuration(execution.started_at, execution.completed_at)}
                      </TableCell>
                      <TableCell className="max-w-[200px]">
                        {execution.error_message && (
                          <span className="text-sm text-red-600 truncate block" title={execution.error_message}>
                            {execution.error_message}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleViewDetails(execution.id)}
                        >
                          <Eye className="h-4 w-4 mr-2" />
                          Detalhes
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ScrollArea>
          ) : (
            <ScrollArea className="h-[500px]">
              {renderTimelineView()}
            </ScrollArea>
          )}
        </CardContent>
      </Card>

      {/* Dialog de Detalhes */}
      <Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
        <DialogContent className="sm:max-w-4xl max-h-[80vh]">
          <DialogHeader>
            <DialogTitle>Detalhes da Execução</DialogTitle>
            <DialogDescription>
              {selectedExecution && format(
                new Date(selectedExecution.execution.started_at),
                "dd/MM/yyyy 'às' HH:mm:ss",
                { locale: ptBR }
              )}
            </DialogDescription>
          </DialogHeader>

          {loadingDetails ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          ) : selectedExecution ? (
            <ScrollArea className="h-[600px] pr-4">
              {/* Resumo */}
              <div className="grid grid-cols-4 gap-4 mb-6">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm text-muted-foreground">Status</CardTitle>
                  </CardHeader>
                  <CardContent>
                    {getStatusBadge(selectedExecution.execution.status)}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm text-muted-foreground">Completados</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <span className="text-2xl font-semibold text-green-600">
                      {selectedExecution.execution.completed_nodes}
                    </span>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm text-muted-foreground">Falharam</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <span className="text-2xl font-semibold text-red-600">
                      {selectedExecution.execution.failed_nodes}
                    </span>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm text-muted-foreground">Duração</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <span className="text-2xl font-semibold">
                      {formatDuration(
                        selectedExecution.execution.started_at,
                        selectedExecution.execution.completed_at
                      )}
                    </span>
                  </CardContent>
                </Card>
              </div>

              {/* Trigger Data */}
              {selectedExecution.execution.trigger_data && (
                <div className="mb-4">
                  <h3 className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground mb-2">
                    dados do trigger
                  </h3>
                  <TerminalCard title="trigger_data.json" padded={false}>
                    <CodeBlock
                      code={JSON.stringify(selectedExecution.execution.trigger_data, null, 2)}
                      language="json"
                      className="border-0 rounded-none"
                      maxHeight={260}
                    />
                  </TerminalCard>
                </div>
              )}

              {/* Node Executions */}
              <h3 className="text-sm font-semibold mb-2">Execução dos Nós</h3>
              <div className="space-y-2">
                {selectedExecution.nodeExecutions.map((nodeExec: any, index: number) => (
                  <Card key={nodeExec.id}>
                    <CardHeader className="pb-2">
                      <div className="flex items-center justify-between">
                        <CardTitle className="text-sm">
                          Nó #{index + 1} ·{' '}
                          {nodeExec.node_label ||
                            nodeExec.node_subtype ||
                            (nodeExec.node_id ? nodeExec.node_id.substring(0, 8) : 'nó removido')}
                        </CardTitle>
                        {getStatusBadge(nodeExec.status)}
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      {nodeExec.duration_ms && (
                        <div className="text-xs text-muted-foreground">
                          Duração: {nodeExec.duration_ms}ms
                        </div>
                      )}

                      {nodeExec.error_message && (
                        <div className="p-2 bg-red-50 border border-red-200 rounded text-xs text-red-800">
                          <strong>Erro:</strong> {nodeExec.error_message}
                        </div>
                      )}

                      {nodeExec.status === 'failed' && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={rerunning}
                          onClick={() => handleRerunFromNode(nodeExec)}
                        >
                          {rerunning ? (
                            <Loader2 className="h-3.5 w-3.5 mr-2 animate-spin" />
                          ) : (
                            <RefreshCw className="h-3.5 w-3.5 mr-2" />
                          )}
                          Re-rodar a partir daqui (simulação)
                        </Button>
                      )}

                      {nodeExec.output_data && (
                        <details className="text-xs">
                          <summary className="cursor-pointer text-muted-foreground hover:text-foreground font-mono">
                            {`// ver output`}
                          </summary>
                          <div className="mt-2">
                            <CodeBlock
                              code={JSON.stringify(nodeExec.output_data, null, 2)}
                              language="json"
                              copy={false}
                              maxHeight={240}
                            />
                          </div>
                        </details>
                      )}
                    </CardContent>
                  </Card>
                ))}
              </div>

              {/* Error Message */}
              {selectedExecution.execution.error_message && (
                <>
                  <Separator className="my-4" />
                  <div className="p-4 bg-red-50 border border-red-200 rounded">
                    <h3 className="text-sm font-semibold text-red-800 mb-2">Erro Geral</h3>
                    <p className="text-sm text-red-700">{selectedExecution.execution.error_message}</p>
                  </div>
                </>
              )}
            </ScrollArea>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

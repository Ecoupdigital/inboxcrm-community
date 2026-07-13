import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  ResponsiveContainer,
} from 'recharts';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { TrendingUp, AlertTriangle, CheckCircle2, Activity } from 'lucide-react';
import { useAutomationMetrics } from '@/hooks/useAutomationMetrics';

interface AutomationMetricsPanelProps {
  automationId: string;
  executionCount?: number;
  successCount?: number;
  failureCount?: number;
  onSelectNode?: (nodeId: string) => void;
}

/**
 * Fase 74-03: painel de métricas — série temporal (execuções/sucessos/falhas por dia)
 * + cards resumo all-time + top 5 erros por nó.
 */
export function AutomationMetricsPanel({
  automationId,
  executionCount,
  successCount,
  failureCount,
  onSelectNode,
}: AutomationMetricsPanelProps) {
  const { daily, topErrors, loading } = useAutomationMetrics(automationId);

  const fmtDay = (d: string) => {
    try {
      const dt = new Date(d);
      return `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`;
    } catch {
      return d;
    }
  };

  return (
    <div className="space-y-4">
      {/* Cards resumo all-time */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Card>
          <CardContent className="pt-4 flex items-center gap-3">
            <Activity className="h-5 w-5 text-info" />
            <div>
              <div className="text-2xl font-bold tabular-nums">{executionCount ?? '—'}</div>
              <div className="text-xs text-muted-foreground">Execuções totais</div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4 flex items-center gap-3">
            <CheckCircle2 className="h-5 w-5 text-success" />
            <div>
              <div className="text-2xl font-bold tabular-nums">{successCount ?? '—'}</div>
              <div className="text-xs text-muted-foreground">Sucessos</div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4 flex items-center gap-3">
            <AlertTriangle className="h-5 w-5 text-destructive" />
            <div>
              <div className="text-2xl font-bold tabular-nums">{failureCount ?? '—'}</div>
              <div className="text-xs text-muted-foreground">Falhas</div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Série temporal */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center gap-2">
            <TrendingUp className="h-4 w-4" /> Execuções por dia (30 dias, sem simulações)
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Skeleton className="h-[220px] w-full" />
          ) : daily.length === 0 ? (
            <div className="h-[220px] flex items-center justify-center text-sm text-muted-foreground">
              Sem execuções reais no período.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={220}>
              <AreaChart data={daily} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                <XAxis dataKey="day" tickFormatter={fmtDay} fontSize={11} />
                <YAxis allowDecimals={false} fontSize={11} />
                <Tooltip labelFormatter={(l) => fmtDay(String(l))} />
                <Legend />
                <Area type="monotone" dataKey="total" name="Total" stroke="#6366f1" fill="#6366f1" fillOpacity={0.15} />
                <Area type="monotone" dataKey="completed" name="Sucesso" stroke="#16a34a" fill="#16a34a" fillOpacity={0.15} />
                <Area type="monotone" dataKey="failed" name="Falha" stroke="#dc2626" fill="#dc2626" fillOpacity={0.15} />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      {/* Top erros por nó */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center gap-2">
            <AlertTriangle className="h-4 w-4" /> Top erros por nó
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Skeleton className="h-24 w-full" />
          ) : topErrors.length === 0 ? (
            <div className="text-sm text-muted-foreground py-4 text-center">Nenhum erro registrado. 🎉</div>
          ) : (
            <div className="space-y-2">
              {topErrors.map((e) => (
                <button
                  key={`${e.node_id}-${e.error_message}`}
                  type="button"
                  onClick={() => onSelectNode?.(e.node_id)}
                  className="w-full text-left flex items-start gap-3 rounded-md border p-2 hover:bg-muted/50 transition-colors"
                >
                  <Badge variant="destructive" className="shrink-0 tabular-nums">{e.count}×</Badge>
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{e.node_label}</div>
                    <div className="text-xs text-muted-foreground truncate">{e.error_message}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

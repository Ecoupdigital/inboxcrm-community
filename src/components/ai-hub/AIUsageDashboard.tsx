import { useState } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { DollarSign, Coins, Activity, Timer } from 'lucide-react';
import { useAIUsage } from '@/hooks/useAIUsage';

const fmtUSD = (v: number) => `$${(v ?? 0).toFixed(4)}`;
const fmtInt = (v: number) => (v ?? 0).toLocaleString('pt-BR');
const fmtDay = (d: string) => {
  try {
    const dt = new Date(d);
    return `${String(dt.getUTCDate()).padStart(2, '0')}/${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
  } catch {
    return d;
  }
};

/**
 * Fase 75-03: dashboard real de uso/custos de IA (substitui o placeholder).
 * Consome useAIUsage (RPC ai_usage_summary com lockdown). Gateado por flag no caller.
 */
export function AIUsageDashboard() {
  const [rangeDays, setRangeDays] = useState(30);
  const { data, isLoading } = useAIUsage(rangeDays);

  const totals = data?.totals;
  const byDay = data?.by_day ?? [];
  const byPm = data?.by_provider_model ?? [];
  const isEmpty = !isLoading && (totals?.calls ?? 0) === 0;

  const kpis = [
    { icon: DollarSign, label: 'Custo total', value: fmtUSD(totals?.cost_usd ?? 0), color: 'text-success' },
    { icon: Coins, label: 'Tokens', value: fmtInt(totals?.tokens ?? 0), color: 'text-info' },
    { icon: Activity, label: 'Chamadas', value: fmtInt(totals?.calls ?? 0), color: 'text-foreground' },
    { icon: Timer, label: 'Latência média', value: `${fmtInt(totals?.avg_latency_ms ?? 0)}ms`, color: 'text-muted-foreground' },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Uso e custos de IA</h3>
        <Select value={String(rangeDays)} onValueChange={(v) => setRangeDays(Number(v))}>
          <SelectTrigger className="w-[140px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="7">Últimos 7 dias</SelectItem>
            <SelectItem value="30">Últimos 30 dias</SelectItem>
            <SelectItem value="90">Últimos 90 dias</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {kpis.map((k) => (
          <Card key={k.label}>
            <CardContent className="pt-4 flex items-center gap-3">
              <k.icon className={`h-5 w-5 ${k.color}`} />
              <div>
                <div className="text-xl font-bold tabular-nums">{isLoading ? '—' : k.value}</div>
                <div className="text-xs text-muted-foreground">{k.label}</div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {isEmpty ? (
        <div className="text-center py-10 text-muted-foreground text-sm">
          Sem uso de IA no período selecionado.
        </div>
      ) : (
        <>
          {/* Custo por dia */}
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Custo por dia (USD)</CardTitle></CardHeader>
            <CardContent>
              {isLoading ? (
                <Skeleton className="h-[220px] w-full" />
              ) : (
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={byDay} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                    <XAxis dataKey="day" tickFormatter={fmtDay} fontSize={11} />
                    <YAxis fontSize={11} />
                    <Tooltip
                      labelFormatter={(l) => fmtDay(String(l))}
                      formatter={(v: number) => [fmtUSD(v), 'Custo']}
                    />
                    <Bar dataKey="cost_usd" name="Custo (USD)" fill="#16a34a" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          {/* Por provider/model */}
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Por provider / modelo</CardTitle></CardHeader>
            <CardContent>
              {isLoading ? (
                <Skeleton className="h-24 w-full" />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Provider</TableHead>
                      <TableHead>Modelo</TableHead>
                      <TableHead className="text-right">Chamadas</TableHead>
                      <TableHead className="text-right">Tokens</TableHead>
                      <TableHead className="text-right">Custo</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {byPm.map((r) => (
                      <TableRow key={`${r.provider}-${r.model}`}>
                        <TableCell className="capitalize">{r.provider}</TableCell>
                        <TableCell className="font-mono text-xs">{r.model}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmtInt(r.calls)}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmtInt(r.tokens)}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmtUSD(r.cost_usd)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

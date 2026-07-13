import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  ResponsiveContainer,
} from 'recharts';
import { Skeleton } from '@/components/ui/skeleton';
import type { MonthlyDealData } from '@/hooks/useDashboardChartData';
import { BarChart3 } from 'lucide-react';

interface MonthlyDealsChartProps {
  data: MonthlyDealData[];
  loading?: boolean;
}

export function MonthlyDealsChart({ data, loading }: MonthlyDealsChartProps) {
  if (loading) {
    return <MonthlyDealsChartSkeleton />;
  }

  const hasData = data.some(d => d.created > 0 || d.won > 0 || d.lost > 0);

  return (
    <Card variant="hud">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-semibold text-foreground tracking-tight">
          dados mensais
        </CardTitle>
      </CardHeader>
      <CardContent>
        {!hasData ? (
          <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
            <BarChart3 className="w-10 h-10 mb-3 opacity-40" aria-hidden="true" />
            <p className="text-sm font-mono">// nenhum dado mensal no período</p>
          </div>
        ) : (
          <div className="h-72 md:h-80">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} barGap={2} barCategoryGap="20%">
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                <XAxis
                  dataKey="month"
                  tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                  axisLine={false}
                  tickLine={false}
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
                  cursor={{ fill: 'hsl(var(--muted))', opacity: 0.3 }}
                />
                <Legend
                  wrapperStyle={{ fontSize: 11, paddingTop: 8 }}
                  iconType="circle"
                  iconSize={8}
                />
                <Bar
                  dataKey="created"
                  name="criados"
                  fill="hsl(var(--primary))"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={32}
                />
                <Bar
                  dataKey="won"
                  name="ganhos"
                  fill="hsl(var(--success))"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={32}
                />
                <Bar
                  dataKey="lost"
                  name="perdidos"
                  fill="hsl(var(--destructive))"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={32}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function MonthlyDealsChartSkeleton() {
  return (
    <Card variant="hud">
      <CardHeader className="pb-2">
        <Skeleton className="h-4 w-32" />
      </CardHeader>
      <CardContent>
        <Skeleton className="h-72 md:h-80 w-full rounded-md" />
      </CardContent>
    </Card>
  );
}

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts';
import { Skeleton } from '@/components/ui/skeleton';
import { Users } from 'lucide-react';
import type { AttendantShareData } from '@/hooks/useDashboardChartData';

interface AttendantDonutChartProps {
  title: string;
  data: AttendantShareData[];
  loading?: boolean;
}

export function AttendantDonutChart({ title, data, loading }: AttendantDonutChartProps) {
  if (loading) {
    return <AttendantDonutChartSkeleton />;
  }

  const total = data.reduce((sum, item) => sum + item.value, 0);
  const topValue = data.length > 0 ? data[0].value : 0;
  const topPercent = total > 0 ? Math.round((topValue / total) * 100) : 0;

  return (
    <Card variant="hud">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-semibold text-foreground tracking-tight">
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {data.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
            <Users className="w-10 h-10 mb-3 opacity-40" aria-hidden="true" />
            <p className="text-sm font-mono">// sem dados de atendentes</p>
          </div>
        ) : (
          <div className="flex flex-col items-center">
            <div className="relative w-48 h-48 md:w-56 md:h-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data}
                    cx="50%"
                    cy="50%"
                    innerRadius="60%"
                    outerRadius="85%"
                    dataKey="value"
                    stroke="none"
                    paddingAngle={2}
                  >
                    {data.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value: number, name: string) => [`${value}`, name]}
                    contentStyle={{
                      backgroundColor: 'hsl(var(--card))',
                      border: '1px solid hsl(var(--border-visible))',
                      borderRadius: 6,
                      fontSize: 12,
                      color: 'hsl(var(--foreground))',
                    }}
                    labelStyle={{ color: 'hsl(var(--foreground))' }}
                  />
                </PieChart>
              </ResponsiveContainer>
              {/* Center percentage */}
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="text-center">
                  <p className="text-2xl font-semibold text-foreground font-mono tabular-nums">{topPercent}%</p>
                  <p className="text-[10px] text-muted-foreground uppercase tracking-[0.1em]">do total</p>
                </div>
              </div>
            </div>

            {/* Legend */}
            <div className="grid grid-cols-2 gap-x-6 gap-y-2 mt-4 w-full max-w-xs">
              {data.map((item, index) => (
                <div key={index} className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                    style={{ backgroundColor: item.color }}
                    aria-hidden="true"
                  />
                  <span className="text-xs text-muted-foreground truncate" title={item.name}>
                    {item.name}
                  </span>
                  <span className="text-xs font-semibold text-foreground ml-auto flex-shrink-0 font-mono tabular-nums">
                    {item.value}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function AttendantDonutChartSkeleton() {
  return (
    <Card variant="hud">
      <CardHeader className="pb-2">
        <Skeleton className="h-4 w-40" />
      </CardHeader>
      <CardContent className="flex flex-col items-center">
        <Skeleton className="w-48 h-48 rounded-full" />
        <div className="grid grid-cols-2 gap-x-6 gap-y-2 mt-4 w-full max-w-xs">
          {[1, 2, 3, 4].map(i => (
            <Skeleton key={i} className="h-4 w-full" />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

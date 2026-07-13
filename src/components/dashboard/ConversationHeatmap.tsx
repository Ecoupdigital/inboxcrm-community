import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { CalendarDays } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { HourlyHeatmapData } from '@/hooks/useDashboardChartData';
import { useMemo } from 'react';

interface ConversationHeatmapProps {
  data: HourlyHeatmapData[];
  loading?: boolean;
}

const DAY_LABELS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sab'];

function getHeatColor(count: number, maxCount: number): string {
  if (count === 0) return 'bg-muted/40';
  const intensity = maxCount > 0 ? count / maxCount : 0;
  if (intensity <= 0.25) return 'bg-primary/15';
  if (intensity <= 0.5) return 'bg-primary/35';
  if (intensity <= 0.75) return 'bg-primary/60';
  return 'bg-primary';
}

export function ConversationHeatmap({ data, loading }: ConversationHeatmapProps) {
  const maxCount = useMemo(() => Math.max(...data.map(d => d.count), 1), [data]);
  const hasData = useMemo(() => data.some(d => d.count > 0), [data]);

  if (loading) {
    return <ConversationHeatmapSkeleton />;
  }

  // Build grid: rows = days (0-6), cols = hours (0-23)
  const grid: Record<number, Record<number, number>> = {};
  data.forEach(d => {
    if (!grid[d.day]) grid[d.day] = {};
    grid[d.day][d.hour] = d.count;
  });

  return (
    <Card variant="hud">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-semibold text-foreground tracking-tight">
          atendimentos por hora
        </CardTitle>
      </CardHeader>
      <CardContent>
        {!hasData ? (
          <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
            <CalendarDays className="w-10 h-10 mb-3 opacity-40" aria-hidden="true" />
            <p className="text-sm font-mono">// sem atendimentos no período</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <div className="min-w-[600px]">
              {/* Hour labels */}
              <div className="flex ml-10 mb-1">
                {Array.from({ length: 24 }, (_, h) => (
                  <div key={h} className="flex-1 text-center text-[10px] text-muted-foreground font-mono tabular-nums">
                    {h}
                  </div>
                ))}
              </div>

              {/* Grid rows */}
              {[1, 2, 3, 4, 5, 6, 0].map(day => (
                <div key={day} className="flex items-center gap-1 mb-1">
                  <span className="w-9 text-xs text-muted-foreground text-right pr-1 flex-shrink-0">
                    {DAY_LABELS[day]}
                  </span>
                  <div className="flex flex-1 gap-0.5">
                    {Array.from({ length: 24 }, (_, hour) => {
                      const count = grid[day]?.[hour] || 0;
                      return (
                        <div
                          key={hour}
                          className={cn(
                            'flex-1 aspect-square rounded-sm transition-colors',
                            getHeatColor(count, maxCount),
                          )}
                          title={`${DAY_LABELS[day]} ${hour}h: ${count} atendimento${count !== 1 ? 's' : ''}`}
                          role="gridcell"
                          aria-label={`${DAY_LABELS[day]} ${hour}h: ${count} atendimentos`}
                        />
                      );
                    })}
                  </div>
                </div>
              ))}

              {/* Legend */}
              <div className="flex items-center justify-end gap-1.5 mt-3">
                <span className="text-[10px] text-muted-foreground">menos</span>
                <div className="w-3 h-3 rounded-sm bg-muted/40" />
                <div className="w-3 h-3 rounded-sm bg-primary/15" />
                <div className="w-3 h-3 rounded-sm bg-primary/35" />
                <div className="w-3 h-3 rounded-sm bg-primary/60" />
                <div className="w-3 h-3 rounded-sm bg-primary" />
                <span className="text-[10px] text-muted-foreground">mais</span>
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ConversationHeatmapSkeleton() {
  return (
    <Card variant="hud">
      <CardHeader className="pb-2">
        <Skeleton className="h-4 w-44" />
      </CardHeader>
      <CardContent>
        <Skeleton className="h-48 w-full rounded-md" />
      </CardContent>
    </Card>
  );
}

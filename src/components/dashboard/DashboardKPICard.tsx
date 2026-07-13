import { Card, CardContent } from '@/components/ui/card';
import { AreaChart, Area, ResponsiveContainer } from 'recharts';
import { TrendingUp, TrendingDown } from 'lucide-react';
import { cn } from '@/lib/utils';

interface DashboardKPICardProps {
  title: string;
  value: string;
  count?: number;
  /** Variação percentual periodo-a-periodo. Omitir (undefined) esconde o badge — usar quando não há comparação. */
  changePercent?: number;
  sparklineData: number[];
  borderColor: string;
  sparklineColor: string;
  /** Substantivo singular da contagem. Default 'negócio'. */
  countNoun?: string;
  /** Substantivo plural da contagem. Default 'negócios'. */
  countNounPlural?: string;
}

export function DashboardKPICard({
  title,
  value,
  count,
  changePercent,
  sparklineData,
  borderColor,
  sparklineColor,
  countNoun = 'negócio',
  countNounPlural = 'negócios',
}: DashboardKPICardProps) {
  const hasChange = changePercent !== undefined && changePercent !== null;
  const isPositive = hasChange && (changePercent as number) >= 0;
  const chartData = sparklineData.map((v, i) => ({ idx: i, value: v }));
  const uniqueId = title.replace(/\s/g, '');

  return (
    <Card
      variant="hud"
      className="relative overflow-hidden"
      style={{
        borderTopWidth: 2,
        borderTopColor: borderColor,
      }}
    >
      <CardContent className="p-4 md:p-5">
        {/* Label (uppercase tracking) */}
        <div className="flex items-start justify-between mb-3">
          <p className="text-[10px] font-semibold tracking-[0.12em] uppercase text-muted-foreground leading-tight">
            {title}
          </p>
          {hasChange && (
            <div
              className={cn(
                'inline-flex items-center gap-0.5 text-[11px] font-mono font-medium tabular-nums',
                isPositive ? 'text-success' : 'text-destructive',
              )}
              aria-label={`Variação: ${(changePercent as number).toFixed(1)}%`}
            >
              {isPositive ? (
                <TrendingUp className="w-3 h-3" aria-hidden="true" />
              ) : (
                <TrendingDown className="w-3 h-3" aria-hidden="true" />
              )}
              {isPositive ? '+' : ''}
              {(changePercent as number).toFixed(1)}%
            </div>
          )}
        </div>

        {/* Value row */}
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-xl sm:text-2xl md:text-3xl font-semibold text-foreground leading-none font-mono tabular-nums break-all">
              {value}
            </p>
            {count !== undefined && (
              <p className="text-xs text-muted-foreground mt-2 tracking-wide">
                {count} {count === 1 ? countNoun : countNounPlural}
              </p>
            )}
          </div>

          <div className="w-20 h-10 md:w-24 md:h-12 flex-shrink-0">
            {chartData.length > 1 && (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 0, right: 0, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id={`sparkGrad-${uniqueId}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={sparklineColor} stopOpacity={0.4} />
                      <stop offset="100%" stopColor={sparklineColor} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <Area
                    type="monotone"
                    dataKey="value"
                    stroke={sparklineColor}
                    strokeWidth={1.5}
                    fill={`url(#sparkGrad-${uniqueId})`}
                    dot={false}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export function DashboardKPICardSkeleton() {
  return (
    <Card
      variant="hud"
      style={{ borderTopWidth: 2, borderTopColor: 'hsl(var(--border))' }}
    >
      <CardContent className="p-4 md:p-5">
        <div className="flex items-start justify-between mb-3">
          <div className="h-3 w-20 rounded bg-muted animate-pulse" />
          <div className="h-3 w-10 rounded bg-muted animate-pulse" />
        </div>
        <div className="flex items-end justify-between">
          <div>
            <div className="h-8 w-32 rounded bg-muted animate-pulse" />
            <div className="h-3 w-16 rounded bg-muted animate-pulse mt-2" />
          </div>
          <div className="w-24 h-12 rounded bg-muted animate-pulse" />
        </div>
      </CardContent>
    </Card>
  );
}

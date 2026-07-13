import React from 'react';
import { Clock, AlertTriangle } from 'lucide-react';

export interface SlaThresholds {
  warningMinutes: number;
  breachMinutes: number;
}

interface SlaBadgeProps {
  waitingSince: string | null | undefined;
  thresholds?: SlaThresholds;
}

export const SlaBadge = React.memo(function SlaBadge({
  waitingSince,
  thresholds = { warningMinutes: 30, breachMinutes: 60 },
}: SlaBadgeProps) {
  if (!waitingSince) return null;

  const diffMs = Date.now() - new Date(waitingSince).getTime();
  const diffMin = Math.floor(diffMs / 60000);

  if (diffMin < 5) return null;

  const label = diffMin < 60
    ? `${diffMin}min`
    : diffMin < 48 * 60
      ? `${Math.floor(diffMin / 60)}h${diffMin % 60 > 0 ? `${diffMin % 60}m` : ''}`
      : `${Math.floor(diffMin / 1440)}d`;

  const isBreach = diffMin >= thresholds.breachMinutes;
  const isWarning = diffMin >= thresholds.warningMinutes;

  const colorClass = isBreach
    ? 'text-destructive'
    : isWarning
      ? 'text-warning'
      : 'text-muted-foreground';

  const Icon = isBreach ? AlertTriangle : Clock;
  const statusText = isBreach ? 'SLA violado' : isWarning ? 'SLA em risco' : 'Aguardando resposta';

  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[10px] font-mono tabular-nums ${colorClass} ${isBreach ? 'animate-pulse' : ''}`}
      title={`${statusText} — ${label}`}
      aria-label={`${statusText}: ${label}`}
      data-sla-status={isBreach ? 'breach' : isWarning ? 'warning' : 'ok'}
    >
      <Icon className="w-2.5 h-2.5" />
      {label}
    </span>
  );
});

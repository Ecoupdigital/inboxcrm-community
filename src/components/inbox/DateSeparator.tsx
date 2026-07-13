import { format, isToday, isYesterday } from 'date-fns';
import { ptBR } from 'date-fns/locale';

interface DateSeparatorProps {
  date: Date;
}

export function DateSeparator({ date }: DateSeparatorProps) {
  let label: string;

  if (isToday(date)) {
    label = 'hoje';
  } else if (isYesterday(date)) {
    label = 'ontem';
  } else {
    label = format(date, "dd/MM/yyyy", { locale: ptBR });
  }

  return (
    <div className="flex items-center gap-3 my-4" role="separator" aria-label={label}>
      <div className="flex-1 h-px bg-border" />
      <span className="text-[10px] font-mono tabular-nums text-muted-foreground bg-muted/60 border border-border/50 px-2 py-0.5 rounded">
        {label}
      </span>
      <div className="flex-1 h-px bg-border" />
    </div>
  );
}

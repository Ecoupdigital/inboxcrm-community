import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { AlarmClock } from 'lucide-react';
import { startOfDay, isToday, addHours, set } from 'date-fns';

interface SnoozePickerProps {
  onSnooze: (until: string) => void;
  disabled?: boolean;
}

const quickOptions = [
  {
    label: '1 hora',
    getDate: () => new Date(Date.now() + 60 * 60 * 1000),
  },
  {
    label: '3 horas',
    getDate: () => new Date(Date.now() + 3 * 60 * 60 * 1000),
  },
  {
    label: 'amanha 9h',
    getDate: () => {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      d.setHours(9, 0, 0, 0);
      return d;
    },
  },
  {
    label: 'proxima segunda 9h',
    getDate: () => {
      const d = new Date();
      d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));
      d.setHours(9, 0, 0, 0);
      return d;
    },
  },
];

export function SnoozePicker({ onSnooze, disabled = false }: SnoozePickerProps) {
  const [open, setOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState<Date | undefined>(undefined);

  const handleQuickOption = (getDate: () => Date) => {
    const date = getDate();
    onSnooze(date.toISOString());
    setOpen(false);
  };

  const handleCalendarSelect = (date: Date | undefined) => {
    if (!date) return;
    setSelectedDate(date);
    // Fase 68-03 INBOX-28: se for hoje, sugerir próxima hora cheia futura
    // em vez de 9h fixo que pode já ter passado.
    const base = isToday(date)
      ? addHours(new Date(), 1)
      : set(date, { hours: 9, minutes: 0, seconds: 0, milliseconds: 0 });
    onSnooze(base.toISOString());
    setOpen(false);
    setSelectedDate(undefined);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          disabled={disabled}
          title="adiar conversa"
          aria-label="adiar conversa"
        >
          <AlarmClock className="w-4 h-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="end">
        <div className="p-3 space-y-2">
          <p className="text-xs font-medium text-muted-foreground tracking-wide mb-2">
            adiar ate
          </p>
          <div className="flex flex-col gap-1">
            {quickOptions.map((option) => (
              <Button
                key={option.label}
                variant="ghost"
                size="sm"
                className="justify-start text-xs h-8"
                onClick={() => handleQuickOption(option.getDate)}
              >
                {option.label}
              </Button>
            ))}
          </div>
          <div className="border-t border-border pt-2">
            <p className="text-[10px] text-muted-foreground mb-1">ou escolher data</p>
            <Calendar
              mode="single"
              selected={selectedDate}
              onSelect={handleCalendarSelect}
              disabled={(date) => date < startOfDay(new Date())}
              className="rounded-md"
            />
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

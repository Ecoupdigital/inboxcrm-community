import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Plus, X } from 'lucide-react';
import type { BusinessHoursConfig } from '@/hooks/useAttendanceSettings';

const DAYS: Array<{ key: 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun'; label: string }> = [
  { key: 'mon', label: 'Segunda' },
  { key: 'tue', label: 'Terca' },
  { key: 'wed', label: 'Quarta' },
  { key: 'thu', label: 'Quinta' },
  { key: 'fri', label: 'Sexta' },
  { key: 'sat', label: 'Sabado' },
  { key: 'sun', label: 'Domingo' },
];

const TIMEZONES = [
  'America/Sao_Paulo',
  'America/Manaus',
  'America/Recife',
  'America/Belem',
  'America/Fortaleza',
  'America/New_York',
  'America/Los_Angeles',
  'Europe/Lisbon',
  'Europe/London',
  'UTC',
];

function defaultDays(): BusinessHoursConfig['days'] {
  return DAYS.map((d) => ({
    day: d.key,
    active: d.key !== 'sun' && d.key !== 'sat',
    ranges:
      d.key !== 'sun' && d.key !== 'sat'
        ? [{ start: '09:00', end: '18:00' }]
        : [],
  }));
}

interface Props {
  value: BusinessHoursConfig;
  onChange: (v: BusinessHoursConfig) => void;
}

export function BusinessHoursEditor({ value, onChange }: Props) {
  const cfg: BusinessHoursConfig = {
    timezone: value.timezone || 'America/Sao_Paulo',
    days:
      value.days && value.days.length === 7 ? value.days : defaultDays(),
    auto_assign_only_in_hours: value.auto_assign_only_in_hours || false,
    outside_hours_action: value.outside_hours_action || 'ai_continues',
    outside_hours_message: value.outside_hours_message || '',
  };

  const updateDay = (
    idx: number,
    patch: Partial<NonNullable<BusinessHoursConfig['days']>[number]>
  ) => {
    const newDays = [...(cfg.days || [])];
    newDays[idx] = { ...newDays[idx], ...patch };
    onChange({ ...cfg, days: newDays });
  };

  const addRange = (idx: number) => {
    const day = cfg.days![idx];
    updateDay(idx, { ranges: [...day.ranges, { start: '09:00', end: '12:00' }] });
  };

  const removeRange = (idx: number, rIdx: number) => {
    const day = cfg.days![idx];
    updateDay(idx, { ranges: day.ranges.filter((_, i) => i !== rIdx) });
  };

  const updateRange = (
    idx: number,
    rIdx: number,
    patch: { start?: string; end?: string }
  ) => {
    const day = cfg.days![idx];
    const newRanges = day.ranges.map((r, i) =>
      i === rIdx ? { ...r, ...patch } : r
    );
    updateDay(idx, { ranges: newRanges });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <label className="text-sm font-medium">Fuso horario:</label>
        <Select
          value={cfg.timezone}
          onValueChange={(v) => onChange({ ...cfg, timezone: v })}
        >
          <SelectTrigger className="w-64">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TIMEZONES.map((tz) => (
              <SelectItem key={tz} value={tz}>
                {tz}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="border rounded-lg divide-y">
        {DAYS.map((d, idx) => {
          const day = cfg.days![idx];
          return (
            <div key={d.key} className="p-3 flex items-start gap-4">
              <div className="w-24 flex items-center gap-2 pt-1">
                <Switch
                  checked={day.active}
                  onCheckedChange={(v) => updateDay(idx, { active: v })}
                />
                <span className="text-sm font-medium">{d.label}</span>
              </div>
              <div className="flex-1 space-y-2">
                {!day.active && (
                  <span className="text-sm text-muted-foreground">Fechado</span>
                )}
                {day.active &&
                  day.ranges.map((r, rIdx) => (
                    <div key={rIdx} className="flex items-center gap-2">
                      <Input
                        type="time"
                        value={r.start}
                        onChange={(e) =>
                          updateRange(idx, rIdx, { start: e.target.value })
                        }
                        className="w-32"
                      />
                      <span className="text-muted-foreground text-sm">ate</span>
                      <Input
                        type="time"
                        value={r.end}
                        onChange={(e) =>
                          updateRange(idx, rIdx, { end: e.target.value })
                        }
                        className="w-32"
                      />
                      <Button
                        size="icon"
                        variant="ghost"
                        type="button"
                        onClick={() => removeRange(idx, rIdx)}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                {day.active && (
                  <Button
                    size="sm"
                    variant="outline"
                    type="button"
                    onClick={() => addRange(idx)}
                  >
                    <Plus className="h-3 w-3 mr-1" /> Adicionar horario
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

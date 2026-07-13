import { useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { Clock, Plus, Pencil, Trash2, AlertCircle, RefreshCw } from 'lucide-react';
import {
  useWorkingHours,
  type WorkingHours,
  type WeekSchedule,
  type DaySchedule,
  DAY_LABELS,
  DEFAULT_SCHEDULE,
} from '@/hooks/useWorkingHours';

function getEnabledDaysSummary(schedule: WeekSchedule): string {
  const days = Object.entries(DAY_LABELS) as [keyof WeekSchedule, string][];
  const enabled = days.filter(([key]) => schedule[key]?.enabled);
  if (enabled.length === 0) return 'Nenhum dia';
  if (enabled.length === 7) return 'Todos os dias';
  if (enabled.length === 5 && !schedule.saturday?.enabled && !schedule.sunday?.enabled) return 'Seg a Sex';
  return enabled.map(([, label]) => label.slice(0, 3)).join(', ');
}

function getHoursRange(schedule: WeekSchedule): string {
  const days = Object.keys(DAY_LABELS) as (keyof WeekSchedule)[];
  const enabled = days.filter(k => schedule[k]?.enabled);
  if (enabled.length === 0) return '-';
  const starts = enabled.map(k => schedule[k].start);
  const ends = enabled.map(k => schedule[k].end);
  const minStart = starts.sort()[0];
  const maxEnd = ends.sort().reverse()[0];
  return `${minStart} - ${maxEnd}`;
}

function getAverageDaily(schedule: WeekSchedule): string {
  const days = Object.keys(DAY_LABELS) as (keyof WeekSchedule)[];
  const enabled = days.filter(k => schedule[k]?.enabled);
  if (enabled.length === 0) return '0h';
  const totalMinutes = enabled.reduce((acc, k) => {
    const day = schedule[k];
    const [sh, sm] = day.start.split(':').map(Number);
    const [eh, em] = day.end.split(':').map(Number);
    return acc + (eh * 60 + em) - (sh * 60 + sm);
  }, 0);
  const avg = totalMinutes / enabled.length / 60;
  return `${avg.toFixed(1)}h`;
}

function DayScheduleEditor({
  dayKey,
  dayLabel,
  schedule,
  onChange,
  disabled,
}: {
  dayKey: keyof WeekSchedule;
  dayLabel: string;
  schedule: DaySchedule;
  onChange: (day: keyof WeekSchedule, value: DaySchedule) => void;
  disabled: boolean;
}) {
  return (
    <div className="flex items-center gap-3 py-2">
      <Switch
        checked={schedule.enabled}
        onCheckedChange={enabled => onChange(dayKey, { ...schedule, enabled })}
        disabled={disabled}
        aria-label={`Habilitar ${dayLabel}`}
      />
      <span className={`w-28 text-sm font-medium ${!schedule.enabled ? 'text-muted-foreground' : ''}`}>
        {dayLabel}
      </span>
      <Input
        type="time"
        value={schedule.start}
        onChange={e => onChange(dayKey, { ...schedule, start: e.target.value })}
        disabled={disabled || !schedule.enabled}
        className="w-28"
        aria-label={`Hora inicio ${dayLabel}`}
      />
      <span className="text-muted-foreground text-sm">ate</span>
      <Input
        type="time"
        value={schedule.end}
        onChange={e => onChange(dayKey, { ...schedule, end: e.target.value })}
        disabled={disabled || !schedule.enabled}
        className="w-28"
        aria-label={`Hora fim ${dayLabel}`}
      />
    </div>
  );
}

export function WorkingHoursSettings() {
  const { workingHours, loading, error, fetchWorkingHours, createWorkingHours, updateWorkingHours, deleteWorkingHours } = useWorkingHours();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [editing, setEditing] = useState<WorkingHours | null>(null);
  const [deleting, setDeleting] = useState<WorkingHours | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [formName, setFormName] = useState('');
  const [formSchedule, setFormSchedule] = useState<WeekSchedule>({ ...DEFAULT_SCHEDULE });

  const openCreate = () => {
    setEditing(null);
    setFormName('');
    setFormSchedule({ ...DEFAULT_SCHEDULE });
    setDialogOpen(true);
  };

  const openEdit = (w: WorkingHours) => {
    setEditing(w);
    setFormName(w.name);
    setFormSchedule({ ...DEFAULT_SCHEDULE, ...w.schedule });
    setDialogOpen(true);
  };

  const handleDayChange = (day: keyof WeekSchedule, value: DaySchedule) => {
    setFormSchedule(prev => ({ ...prev, [day]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) return;
    setIsSubmitting(true);
    try {
      if (editing) {
        await updateWorkingHours(editing.id, { name: formName.trim(), schedule: formSchedule });
      } else {
        await createWorkingHours({ name: formName.trim(), schedule: formSchedule });
      }
      setDialogOpen(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setIsSubmitting(true);
    try {
      await deleteWorkingHours(deleting.id);
      setDeleteDialogOpen(false);
      setDeleting(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <Card><CardContent className="p-6 space-y-3">
        <Skeleton className="h-6 w-48" />
        {Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}
      </CardContent></Card>
    );
  }

  if (error) {
    return (
      <Card><CardContent className="p-6">
        <div className="text-center space-y-4">
          <AlertCircle className="h-12 w-12 mx-auto text-destructive" />
          <h3 className="text-lg font-semibold">Erro ao carregar horários</h3>
          <p className="text-sm text-muted-foreground">{error}</p>
          <Button onClick={fetchWorkingHours} variant="outline" className="gap-2"><RefreshCw className="h-4 w-4" /> Tentar novamente</Button>
        </div>
      </CardContent></Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold flex items-center gap-2"><Clock className="h-6 w-6" /> Horários de Funcionamento</h2>
          <p className="text-muted-foreground">Configure os horários de atendimento da sua equipe.</p>
        </div>
        <Button onClick={openCreate} className="gap-2"><Plus className="h-4 w-4" /> Novo Horário</Button>
      </div>

      {workingHours.length === 0 ? (
        <Card><CardContent className="p-6">
          <div className="text-center space-y-4">
            <div className="mx-auto w-12 h-12 bg-muted rounded-lg flex items-center justify-center">
              <Clock className="h-6 w-6 text-muted-foreground" />
            </div>
            <h3 className="text-lg font-semibold">Nenhum horário configurado</h3>
            <p className="text-muted-foreground">Configure os horários de atendimento para automações e regras de negócio.</p>
            <Button onClick={openCreate} className="gap-2"><Plus className="h-4 w-4" /> Criar horário</Button>
          </div>
        </CardContent></Card>
      ) : (
        <Card><CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nome</TableHead>
                <TableHead className="hidden sm:table-cell">Dias</TableHead>
                <TableHead className="hidden md:table-cell">Faixa</TableHead>
                <TableHead className="hidden lg:table-cell">Média diária</TableHead>
                <TableHead className="w-24 text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {workingHours.map(w => (
                <TableRow key={w.id} className="group">
                  <TableCell className="font-medium">{w.name}</TableCell>
                  <TableCell className="hidden sm:table-cell text-muted-foreground text-sm">{getEnabledDaysSummary(w.schedule)}</TableCell>
                  <TableCell className="hidden md:table-cell text-muted-foreground text-sm">{getHoursRange(w.schedule)}</TableCell>
                  <TableCell className="hidden lg:table-cell text-muted-foreground text-sm">{getAverageDaily(w.schedule)}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <Button variant="ghost" size="icon" onClick={() => openEdit(w)} aria-label={`Editar ${w.name}`}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button variant="ghost" size="icon" onClick={() => { setDeleting(w); setDeleteDialogOpen(true); }} aria-label={`Remover ${w.name}`}>
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent></Card>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg">
          <form onSubmit={handleSubmit}>
            <DialogHeader>
              <DialogTitle>{editing ? 'Editar Horário' : 'Novo Horário de Funcionamento'}</DialogTitle>
              <DialogDescription>{editing ? 'Atualize o horário.' : 'Configure os dias e horários de atendimento.'}</DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="wh-name">Nome</Label>
                <Input id="wh-name" value={formName} onChange={e => setFormName(e.target.value)} placeholder="Ex: Horário Comercial" disabled={isSubmitting} autoFocus required />
              </div>
              <div className="space-y-1">
                <Label>Dias e Horarios</Label>
                <div className="border rounded-lg p-3 space-y-1">
                  {(Object.entries(DAY_LABELS) as [keyof WeekSchedule, string][]).map(([key, label]) => (
                    <DayScheduleEditor
                      key={key}
                      dayKey={key}
                      dayLabel={label}
                      schedule={formSchedule[key]}
                      onChange={handleDayChange}
                      disabled={isSubmitting}
                    />
                  ))}
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} disabled={isSubmitting}>Cancelar</Button>
              <Button type="submit" disabled={isSubmitting || !formName.trim()}>
                {isSubmitting ? 'Salvando...' : editing ? 'Salvar' : 'Criar'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover horario</AlertDialogTitle>
            <AlertDialogDescription>Tem certeza que deseja remover &quot;{deleting?.name}&quot;?</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isSubmitting}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} disabled={isSubmitting} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {isSubmitting ? 'Removendo...' : 'Remover'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

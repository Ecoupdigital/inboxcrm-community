import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { CalendarIcon, Search, X } from 'lucide-react';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import type { OrgActivityFilters } from '@/hooks/useActivities';
import type { Member } from '@/hooks/useMembers';

interface TaskFiltersProps {
  filters: OrgActivityFilters;
  onFiltersChange: (filters: OrgActivityFilters) => void;
  members: Member[];
}

export function TaskFilters({ filters, onFiltersChange, members }: TaskFiltersProps) {
  const patch = (next: Partial<OrgActivityFilters>) => onFiltersChange({ ...filters, ...next });

  const hasActiveFilters =
    (filters.status && filters.status !== 'all') ||
    (filters.type && filters.type !== 'all') ||
    (filters.assigneeId && filters.assigneeId !== 'all') ||
    (filters.origin && filters.origin !== 'all') ||
    filters.dueFrom ||
    filters.dueTo ||
    filters.search;

  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex flex-wrap gap-4">
          <div className="flex-1 min-w-[200px]">
            <Label htmlFor="task-search" className="text-xs text-muted-foreground mb-1">
              Buscar
            </Label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                id="task-search"
                placeholder="Buscar tarefas..."
                value={filters.search || ''}
                onChange={(e) => patch({ search: e.target.value })}
                className="pl-9"
              />
            </div>
          </div>

          <div className="w-[160px]">
            <Label htmlFor="task-status" className="text-xs text-muted-foreground mb-1">
              Status
            </Label>
            <Select value={filters.status || 'all'} onValueChange={(v) => patch({ status: v as OrgActivityFilters['status'] })}>
              <SelectTrigger id="task-status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas</SelectItem>
                <SelectItem value="pending">Pendentes</SelectItem>
                <SelectItem value="overdue">Atrasadas</SelectItem>
                <SelectItem value="completed">Concluídas</SelectItem>
                <SelectItem value="cancelled">Canceladas</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="w-[150px]">
            <Label htmlFor="task-type" className="text-xs text-muted-foreground mb-1">
              Tipo
            </Label>
            <Select value={filters.type || 'all'} onValueChange={(v) => patch({ type: v as OrgActivityFilters['type'] })}>
              <SelectTrigger id="task-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos</SelectItem>
                <SelectItem value="task">Tarefa</SelectItem>
                <SelectItem value="call">Ligação</SelectItem>
                <SelectItem value="meeting">Reunião</SelectItem>
                <SelectItem value="note">Nota</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="w-[180px]">
            <Label htmlFor="task-assignee" className="text-xs text-muted-foreground mb-1">
              Atendente
            </Label>
            <Select value={filters.assigneeId || 'all'} onValueChange={(v) => patch({ assigneeId: v })}>
              <SelectTrigger id="task-assignee">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos</SelectItem>
                <SelectItem value="none">Sem responsável</SelectItem>
                {members.map((m) => (
                  <SelectItem key={m.user_id} value={m.user_id}>
                    {m.nome || m.email}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="w-[160px]">
            <Label htmlFor="task-origin" className="text-xs text-muted-foreground mb-1">
              Origem
            </Label>
            <Select value={filters.origin || 'all'} onValueChange={(v) => patch({ origin: v as OrgActivityFilters['origin'] })}>
              <SelectTrigger id="task-origin">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas</SelectItem>
                <SelectItem value="deal">Negociação</SelectItem>
                <SelectItem value="contact">Contato</SelectItem>
                <SelectItem value="none">Avulsa</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="w-[150px]">
            <Label className="text-xs text-muted-foreground mb-1">Vence de</Label>
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" className="w-full justify-start text-left font-normal">
                  <CalendarIcon className="mr-2 h-4 w-4" />
                  {filters.dueFrom ? format(filters.dueFrom, 'dd/MM/yyyy', { locale: ptBR }) : 'Selecione'}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <Calendar
                  mode="single"
                  selected={filters.dueFrom}
                  onSelect={(date) => patch({ dueFrom: date })}
                  locale={ptBR}
                  initialFocus
                />
              </PopoverContent>
            </Popover>
          </div>

          <div className="w-[150px]">
            <Label className="text-xs text-muted-foreground mb-1">Vence até</Label>
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" className="w-full justify-start text-left font-normal">
                  <CalendarIcon className="mr-2 h-4 w-4" />
                  {filters.dueTo ? format(filters.dueTo, 'dd/MM/yyyy', { locale: ptBR }) : 'Selecione'}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <Calendar
                  mode="single"
                  selected={filters.dueTo}
                  onSelect={(date) => patch({ dueTo: date })}
                  locale={ptBR}
                  initialFocus
                />
              </PopoverContent>
            </Popover>
          </div>

          {hasActiveFilters && (
            <div className="flex items-end">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onFiltersChange({})}
                className="text-muted-foreground"
              >
                <X className="w-4 h-4 mr-2" />
                Limpar
              </Button>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

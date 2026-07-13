import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Filter, X } from 'lucide-react';
import { CrmFilter, EMPTY_CRM_FILTER, countActiveFilters } from '@/hooks/useCrmFilters';
import type { Member } from '@/hooks/useMembers';

interface CrmFiltersProps {
  filter: CrmFilter;
  onChange: (f: CrmFilter) => void;
  members: Member[];
  tags: { id: string; name: string; color?: string }[];
}

export function CrmFilters({ filter, onChange, members, tags }: CrmFiltersProps) {
  const [open, setOpen] = useState(false);
  const activeCount = countActiveFilters(filter);

  const update = (partial: Partial<CrmFilter>) => {
    onChange({ ...filter, ...partial });
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="h-9 gap-2"
          data-testid="crm-filters-trigger"
        >
          <Filter className="w-4 h-4" />
          Filtros
          {activeCount > 0 && (
            <Badge
              variant="secondary"
              className="ml-0.5 h-5 min-w-5 px-1 text-xs"
            >
              {activeCount}
            </Badge>
          )}
        </Button>
      </PopoverTrigger>

      <PopoverContent
        className="w-80 p-4 space-y-4"
        align="start"
        data-testid="crm-filters-popover"
      >
        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold">Filtros</p>
          {activeCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-muted-foreground"
              onClick={() => onChange(EMPTY_CRM_FILTER)}
            >
              <X className="w-3 h-3 mr-1" />
              Limpar filtros
            </Button>
          )}
        </div>

        {/* Responsável */}
        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground uppercase tracking-wide">
            Responsável
          </Label>
          <Select
            value={filter.assignee ?? 'all'}
            onValueChange={(v) => update({ assignee: v })}
          >
            <SelectTrigger className="h-8 text-sm">
              <SelectValue placeholder="Todos" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos</SelectItem>
              <SelectItem value="unassigned">Sem responsável</SelectItem>
              {members.map((m) => (
                <SelectItem key={m.user_id} value={m.user_id}>
                  {m.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Tag */}
        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground uppercase tracking-wide">
            Tag
          </Label>
          <Select
            value={filter.tagId ?? 'all'}
            onValueChange={(v) => update({ tagId: v })}
          >
            <SelectTrigger className="h-8 text-sm">
              <SelectValue placeholder="Todas" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas</SelectItem>
              {tags.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Faixa de valor */}
        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground uppercase tracking-wide">
            Valor (R$)
          </Label>
          <div className="flex items-center gap-2">
            <Input
              type="number"
              placeholder="Mín"
              className="h-8 text-sm"
              value={filter.valueMin ?? ''}
              onChange={(e) =>
                update({ valueMin: e.target.value === '' ? null : Number(e.target.value) })
              }
            />
            <span className="text-muted-foreground text-xs">-</span>
            <Input
              type="number"
              placeholder="Máx"
              className="h-8 text-sm"
              value={filter.valueMax ?? ''}
              onChange={(e) =>
                update({ valueMax: e.target.value === '' ? null : Number(e.target.value) })
              }
            />
          </div>
        </div>

        {/* Período */}
        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground uppercase tracking-wide">
            Período
          </Label>
          <Select
            value={filter.period ?? 'all'}
            onValueChange={(v) =>
              update({
                period: v as CrmFilter['period'],
                periodFrom: null,
                periodTo: null,
              })
            }
          >
            <SelectTrigger className="h-8 text-sm">
              <SelectValue placeholder="Todos" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos</SelectItem>
              <SelectItem value="today">Hoje</SelectItem>
              <SelectItem value="7d">Últimos 7 dias</SelectItem>
              <SelectItem value="30d">Últimos 30 dias</SelectItem>
              <SelectItem value="custom">Personalizado</SelectItem>
            </SelectContent>
          </Select>

          {filter.period === 'custom' && (
            <div className="flex items-center gap-2 mt-1.5">
              <Input
                type="date"
                className="h-8 text-sm"
                value={filter.periodFrom ?? ''}
                onChange={(e) => update({ periodFrom: e.target.value || null })}
              />
              <span className="text-muted-foreground text-xs">até</span>
              <Input
                type="date"
                className="h-8 text-sm"
                value={filter.periodTo ?? ''}
                onChange={(e) => update({ periodTo: e.target.value || null })}
              />
            </div>
          )}
        </div>

        {/* Desfecho */}
        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground uppercase tracking-wide">
            Desfecho
          </Label>
          <Select
            value={filter.outcome ?? 'all'}
            onValueChange={(v) => update({ outcome: v as CrmFilter['outcome'] })}
          >
            <SelectTrigger className="h-8 text-sm">
              <SelectValue placeholder="Todos" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos</SelectItem>
              <SelectItem value="open">Em aberto</SelectItem>
              <SelectItem value="won">Ganhos</SelectItem>
              <SelectItem value="lost">Perdidos</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </PopoverContent>
    </Popover>
  );
}

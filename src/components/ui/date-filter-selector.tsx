import { useState, useEffect } from 'react';
import { Clock, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { DateFilter } from '@/hooks/useDashboardMetrics';

interface DateFilterSelectorProps {
  value: DateFilter;
  onChange: (filter: DateFilter) => void;
  className?: string;
}

// Interface para o Calendar component (usa from/to)
interface CalendarRange {
  from?: Date;
  to?: Date;
}

const PRESET_OPTIONS = [
  { value: '7d', label: 'Últimos 7 dias' },
  { value: '14d', label: 'Últimos 14 dias' },
  { value: '30d', label: 'Últimos 30 dias' },
  { value: '90d', label: 'Últimos 90 dias' },
] as const;

export function DateFilterSelector({ value, onChange, className }: DateFilterSelectorProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [customRange, setCustomRange] = useState<CalendarRange | undefined>(undefined);

  // Carregar filtro salvo do localStorage
  useEffect(() => {
    const savedFilter = localStorage.getItem('dashboard-date-filter');
    if (savedFilter) {
      try {
        const parsed = JSON.parse(savedFilter);
        // Verificar se o filtro é válido antes de aplicar
        if (parsed.type && (parsed.preset || (parsed.customStart && parsed.customEnd))) {
          // Converter strings de data de volta para objetos Date
          if (parsed.type === 'custom' && parsed.customStart && parsed.customEnd) {
            parsed.customStart = new Date(parsed.customStart);
            parsed.customEnd = new Date(parsed.customEnd);
          }
          onChange(parsed);
        }
      } catch (error) {
        console.warn('Erro ao carregar filtro de data salvo:', error);
        // Limpar filtro inválido
        localStorage.removeItem('dashboard-date-filter');
      }
    }
  }, [onChange]);

  // Salvar filtro no localStorage
  useEffect(() => {
    localStorage.setItem('dashboard-date-filter', JSON.stringify(value));
  }, [value]);

  // Sincronizar customRange com o valor do filtro
  useEffect(() => {
    if (value.type === 'custom' && value.customStart && value.customEnd) {
      setCustomRange({
        from: value.customStart,
        to: value.customEnd
      });
    } else if (value.type === 'preset') {
      setCustomRange(undefined);
    }
  }, [value]);

  const handlePresetSelect = (preset: '7d' | '14d' | '30d' | '90d') => {
    onChange({ type: 'preset', preset });
    setIsOpen(false);
  };

  const handleCustomRangeSelect = (range: CalendarRange | undefined) => {
    if (range) {
      if (range.from && range.to) {
        setCustomRange(range);
        onChange({
          type: 'custom',
          customStart: range.from,
          customEnd: range.to
        });
        setIsOpen(false);
      } else if (range.from) {
        setCustomRange(range);
      }
    }
  };

  const getDisplayText = () => {
    if (value.type === 'preset') {
      const option = PRESET_OPTIONS.find(opt => opt.value === value.preset);
      return option?.label || 'Selecionar período';
    } else {
      if (value.customStart && value.customEnd) {
        const start = value.customStart.toLocaleDateString('pt-BR');
        const end = value.customEnd.toLocaleDateString('pt-BR');
        return `${start} - ${end}`;
      }
      return 'Período personalizado';
    }
  };

  return (
    <div className={cn('flex items-center gap-2', className)}>
      <Clock className="w-4 h-4 text-muted-foreground" />
      <Popover open={isOpen} onOpenChange={setIsOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            className="justify-between min-w-[200px]"
          >
            {getDisplayText()}
            <ChevronDown className="w-4 h-4 ml-2" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Card className="border-0 shadow-lg">
            <CardContent className="p-0">
              <div className="flex">
                {/* Períodos pré-configurados */}
                <div className="p-4 border-r">
                  <h4 className="font-medium text-sm mb-3 text-foreground">Períodos</h4>
                  <div className="space-y-1">
                    {PRESET_OPTIONS.map((option) => (
                      <Button
                        key={option.value}
                        variant={value.type === 'preset' && value.preset === option.value ? 'default' : 'ghost'}
                        size="sm"
                        className="w-full justify-start text-left"
                        onClick={() => handlePresetSelect(option.value)}
                      >
                        {option.label}
                      </Button>
                    ))}
                  </div>
                </div>

                {/* Seletor de data personalizado */}
                <div className="p-4">
                  <h4 className="font-medium text-sm mb-3 text-foreground">Personalizado</h4>
                  <div className="space-y-2">
                    <div>
                      <label className="text-xs text-muted-foreground">Data inicial:</label>
                      <input
                        type="date"
                        value={customRange?.from ? customRange.from.toISOString().split('T')[0] : ''}
                        onChange={(e) => {
                          const date = e.target.value ? new Date(e.target.value + 'T00:00:00') : undefined;
                          setCustomRange(prev => ({ ...prev, from: date }));
                        }}
                        className="w-full p-2 border rounded text-sm"
                        max={new Date().toISOString().split('T')[0]}
                      />
                    </div>
                    <div>
                      <label className="text-xs text-muted-foreground">Data final:</label>
                      <input
                        type="date"
                        value={customRange?.to ? customRange.to.toISOString().split('T')[0] : ''}
                        onChange={(e) => {
                          const date = e.target.value ? new Date(e.target.value + 'T00:00:00') : undefined;
                          setCustomRange(prev => ({ ...prev, to: date }));
                        }}
                        className="w-full p-2 border rounded text-sm"
                        max={new Date().toISOString().split('T')[0]}
                      />
                    </div>
                    <Button
                      size="sm"
                      onClick={() => {
                        if (customRange?.from && customRange?.to) {
                          handleCustomRangeSelect(customRange);
                        }
                      }}
                      disabled={!customRange?.from || !customRange?.to}
                      className="w-full"
                    >
                      Aplicar Período
                    </Button>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </PopoverContent>
      </Popover>
    </div>
  );
}

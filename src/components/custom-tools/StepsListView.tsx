/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
/**
 * StepsListView — alternativa simples ao CustomToolWorkflowBuilder (ReactFlow).
 *
 * Lista vertical de steps stacked. Ordem da lista define ordem de execucao —
 * connections sao computadas automaticamente como cadeia linear.
 *
 * Substitui o canvas drag-and-drop por: adicionar via dropdown + reordenar
 * via arrows + configurar inline via Collapsible.
 *
 * Sem horizontal scroll, sem nodes flutuantes, sem dependencia de ReactFlow.
 */
import { useMemo, useState } from 'react';
import {
  Plus,
  Trash2,
  ChevronUp,
  ChevronDown,
  Settings,
  GripVertical,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { STEP_TYPES, StepType } from './StepTypesSidebar';
import { CustomToolStep, CustomToolConnection } from '@/hooks/useCustomTools';

interface StepsListViewProps {
  steps: CustomToolStep[];
  connections: CustomToolConnection[];
  onStepsChange: (steps: CustomToolStep[]) => void;
  onConnectionsChange: (connections: CustomToolConnection[]) => void;
}

const CATEGORY_LABEL: Record<string, string> = {
  database: 'banco de dados',
  http: 'http',
  logic: 'logica',
  communication: 'comunicacao',
  utility: 'utilidades',
  ai: 'IA',
};

function genStepId(): string {
  return `step_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function buildLinearConnections(steps: CustomToolStep[]): CustomToolConnection[] {
  const out: CustomToolConnection[] = [];
  for (let i = 0; i < steps.length - 1; i++) {
    out.push({
      id: `conn_${steps[i].id}_${steps[i + 1].id}`,
      source: steps[i].id,
      target: steps[i + 1].id,
    });
  }
  return out;
}

export function StepsListView({
  steps,
  onStepsChange,
  onConnectionsChange,
}: StepsListViewProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const grouped = useMemo(() => {
    const m = new Map<string, StepType[]>();
    for (const t of STEP_TYPES) {
      if (!m.has(t.category)) m.set(t.category, []);
      m.get(t.category)!.push(t);
    }
    return m;
  }, []);

  const updateSteps = (next: CustomToolStep[]) => {
    onStepsChange(next);
    onConnectionsChange(buildLinearConnections(next));
  };

  const handleAddStep = (stepType: StepType) => {
    const id = genStepId();
    const newStep: CustomToolStep = {
      id,
      type: stepType.type as any,
      label: stepType.label,
      config: { ...stepType.defaultConfig },
      position: { x: 0, y: steps.length * 120 },
    };
    updateSteps([...steps, newStep]);
    setExpandedId(id);
  };

  const handleMoveUp = (idx: number) => {
    if (idx === 0) return;
    const next = [...steps];
    [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
    updateSteps(next);
  };

  const handleMoveDown = (idx: number) => {
    if (idx === steps.length - 1) return;
    const next = [...steps];
    [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
    updateSteps(next);
  };

  const handleRemove = (id: string) => {
    updateSteps(steps.filter((s) => s.id !== id));
    if (expandedId === id) setExpandedId(null);
  };

  const handleConfigChange = (id: string, key: string, value: any) => {
    updateSteps(
      steps.map((s) => (s.id === id ? { ...s, config: { ...s.config, [key]: value } } : s))
    );
  };

  const handleLabelChange = (id: string, label: string) => {
    updateSteps(steps.map((s) => (s.id === id ? { ...s, label } : s)));
  };

  return (
    <div className="space-y-4">
      {/* Header: adicionar step */}
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs text-muted-foreground">
          {steps.length} step{steps.length === 1 ? '' : 's'} em sequencia linear
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="default">
              <Plus className="h-4 w-4 mr-2" />
              adicionar step
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64 max-h-[60vh] overflow-y-auto">
            {Array.from(grouped.entries()).map(([category, types], idx) => (
              <div key={category}>
                {idx > 0 && <DropdownMenuSeparator />}
                <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  {CATEGORY_LABEL[category] ?? category}
                </DropdownMenuLabel>
                {types.map((t) => (
                  <DropdownMenuItem
                    key={t.type}
                    onClick={() => handleAddStep(t)}
                    className="flex items-start gap-2 py-2"
                  >
                    <div className={`mt-0.5 rounded p-1 ${t.color}/15`}>{t.icon}</div>
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-xs">{t.label}</div>
                      <div className="text-[10px] text-muted-foreground truncate">
                        {t.description}
                      </div>
                    </div>
                  </DropdownMenuItem>
                ))}
              </div>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Empty state */}
      {steps.length === 0 && (
        <Card className="border-dashed py-12 text-center">
          <p className="text-sm text-muted-foreground">
            nenhum step ainda. clique em <strong>adicionar step</strong> pra comecar.
          </p>
          <p className="text-xs text-muted-foreground mt-2">
            steps executam em sequencia linear na ordem desta lista.
          </p>
        </Card>
      )}

      {/* Lista de steps */}
      <div className="space-y-2">
        {steps.map((step, idx) => {
          const meta = STEP_TYPES.find((t) => t.type === step.type);
          const isExpanded = expandedId === step.id;
          const configEntries = Object.entries(step.config ?? {});

          return (
            <Card key={step.id} className="overflow-hidden">
              <Collapsible
                open={isExpanded}
                onOpenChange={(open) => setExpandedId(open ? step.id : null)}
              >
                <div className="flex items-center gap-2 p-3">
                  {/* Drag handle (visual only — reorder via arrows) */}
                  <GripVertical
                    className="h-4 w-4 text-muted-foreground/40 shrink-0"
                    aria-hidden="true"
                  />

                  {/* Index badge */}
                  <Badge variant="outline" className="font-mono text-[10px] shrink-0">
                    {idx + 1}
                  </Badge>

                  {/* Type icon */}
                  {meta && (
                    <div className={`rounded p-1 ${meta.color}/15 shrink-0`}>{meta.icon}</div>
                  )}

                  {/* Label + type */}
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium truncate">{step.label}</div>
                    <div className="text-[10px] text-muted-foreground truncate">
                      {meta?.description ?? step.type}
                    </div>
                  </div>

                  {/* Arrows reorder */}
                  <div className="flex items-center gap-0.5 shrink-0">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      disabled={idx === 0}
                      onClick={() => handleMoveUp(idx)}
                      aria-label="mover step pra cima"
                    >
                      <ChevronUp className="h-4 w-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      disabled={idx === steps.length - 1}
                      onClick={() => handleMoveDown(idx)}
                      aria-label="mover step pra baixo"
                    >
                      <ChevronDown className="h-4 w-4" />
                    </Button>
                  </div>

                  {/* Config toggle */}
                  <CollapsibleTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 shrink-0"
                      aria-label="configurar step"
                    >
                      <Settings className="h-4 w-4" />
                    </Button>
                  </CollapsibleTrigger>

                  {/* Remove */}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 shrink-0 text-destructive hover:bg-destructive/10"
                    onClick={() => handleRemove(step.id)}
                    aria-label="remover step"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>

                <CollapsibleContent>
                  <div className="border-t bg-muted/20 p-3 space-y-3">
                    <div className="grid gap-1">
                      <Label htmlFor={`label-${step.id}`} className="text-xs">
                        nome do step
                      </Label>
                      <Input
                        id={`label-${step.id}`}
                        value={step.label}
                        onChange={(e) => handleLabelChange(step.id, e.target.value)}
                        className="h-8"
                      />
                    </div>

                    {configEntries.length === 0 ? (
                      <p className="text-xs text-muted-foreground italic">
                        este step nao tem configuracao adicional.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                          configuracao
                        </div>
                        {configEntries.map(([key, value]) => {
                          const isObject = typeof value === 'object' && value !== null;
                          const display = isObject
                            ? JSON.stringify(value, null, 2)
                            : String(value ?? '');
                          return (
                            <div key={key} className="grid gap-1">
                              <Label htmlFor={`${step.id}-${key}`} className="text-xs">
                                {key}
                              </Label>
                              {isObject || display.length > 60 ? (
                                <Textarea
                                  id={`${step.id}-${key}`}
                                  value={display}
                                  onChange={(e) => {
                                    if (isObject) {
                                      try {
                                        handleConfigChange(step.id, key, JSON.parse(e.target.value));
                                      } catch {
                                        // mantem como string raw enquanto invalido
                                        handleConfigChange(step.id, key, e.target.value);
                                      }
                                    } else {
                                      handleConfigChange(step.id, key, e.target.value);
                                    }
                                  }}
                                  rows={isObject ? 4 : 2}
                                  className="font-mono text-xs"
                                />
                              ) : (
                                <Input
                                  id={`${step.id}-${key}`}
                                  value={display}
                                  onChange={(e) =>
                                    handleConfigChange(step.id, key, e.target.value)
                                  }
                                  className="h-8 font-mono text-xs"
                                />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </CollapsibleContent>
              </Collapsible>
            </Card>
          );
        })}
      </div>

      {steps.length > 1 && (
        <p className="text-[11px] text-muted-foreground italic">
          execucao linear: step 1 → step 2 → ... → step {steps.length}. use as setas pra reordenar.
        </p>
      )}
    </div>
  );
}

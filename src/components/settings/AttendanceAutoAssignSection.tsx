/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect } from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import { useAttendanceSettings, OrgAttendanceConfig } from '@/hooks/useAttendanceSettings';

const STRATEGY_LABELS: Record<OrgAttendanceConfig['auto_assign_strategy'], string> = {
  round_robin: 'Rodízio (round-robin) — distribui em ordem circular',
  least_loaded: 'Menor carga — vai pra quem tem menos conversas ativas',
  random: 'Aleatório',
};

const FALLBACK_LABELS: Record<OrgAttendanceConfig['auto_assign_fallback'], string> = {
  queue: 'Mandar pra fila (conversa fica sem dono na aba Fila)',
  notify_admin: 'Notificar admin (cria atividade com prioridade alta)',
  reactivate_ai: 'Reativar IA temporariamente (ate atendente liberar)',
};

function renderTransitionPreview(template: string): string {
  return (template || '')
    .replace(/\{\{atendente\.nome\}\}/g, 'Felipe Silva')
    .replace(/\{\{atendente\.first_name\}\}/g, 'Felipe');
}

export function AttendanceAutoAssignSection() {
  const { orgConfig, updateOrgConfig, orgConfigLoading } = useAttendanceSettings();
  const { toast } = useToast();
  const [draft, setDraft] = useState<OrgAttendanceConfig | null>(null);

  useEffect(() => {
    if (orgConfig) setDraft(orgConfig);
  }, [orgConfig]);

  if (orgConfigLoading || !draft) {
    return (
      <Card>
        <CardHeader>
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-4 w-72" />
        </CardHeader>
        <CardContent className="space-y-4">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-24 w-full" />
        </CardContent>
      </Card>
    );
  }

  const dirty = JSON.stringify(draft) !== JSON.stringify(orgConfig);

  const handleSave = async () => {
    try {
      await updateOrgConfig({
        auto_assign_enabled: draft.auto_assign_enabled,
        auto_assign_strategy: draft.auto_assign_strategy,
        auto_assign_fallback: draft.auto_assign_fallback,
        assign_transition_message: draft.assign_transition_message,
        stale_reassign_minutes: draft.stale_reassign_minutes,
      });
      toast({ title: 'Configuracoes salvas' });
    } catch (e: any) {
      toast({ title: 'Erro ao salvar', description: e.message, variant: 'destructive' });
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Atribuição automática</CardTitle>
        <CardDescription>
          Distribui conversas que chegam pra humanos entre os atendentes disponíveis.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Toggle principal */}
        <div className="flex items-center justify-between">
          <div>
            <Label className="text-base">Atribuir conversas automaticamente</Label>
            <p className="text-sm text-muted-foreground">
              Quando IA pede handoff ou nova conversa chega sem IA configurada.
            </p>
          </div>
          <Switch
            checked={draft.auto_assign_enabled}
            onCheckedChange={(v) => setDraft({ ...draft, auto_assign_enabled: v })}
          />
        </div>

        {/* Estratégia */}
        <div className="space-y-2">
          <Label>Estratégia de distribuição</Label>
          <RadioGroup
            value={draft.auto_assign_strategy}
            onValueChange={(v) =>
              setDraft({ ...draft, auto_assign_strategy: v as OrgAttendanceConfig['auto_assign_strategy'] })
            }
          >
            {Object.entries(STRATEGY_LABELS).map(([k, label]) => (
              <div key={k} className="flex items-center space-x-2">
                <RadioGroupItem value={k} id={`strat-${k}`} />
                <Label htmlFor={`strat-${k}`} className="font-normal">
                  {label}
                </Label>
              </div>
            ))}
          </RadioGroup>
        </div>

        {/* Fallback */}
        <div className="space-y-2">
          <Label>Acao quando ninguem disponivel</Label>
          <Select
            value={draft.auto_assign_fallback}
            onValueChange={(v) =>
              setDraft({ ...draft, auto_assign_fallback: v as OrgAttendanceConfig['auto_assign_fallback'] })
            }
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(FALLBACK_LABELS).map(([k, label]) => (
                <SelectItem key={k} value={k}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Re-atribuição por inatividade */}
        <div className="space-y-2">
          <Label>Re-atribuir conversa parada apos (minutos)</Label>
          <p className="text-xs text-muted-foreground">
            Conversas onde a ultima mensagem foi do contato e o atendente nao respondeu nesse tempo
            voltam pra fila e sao re-atribuidas.
          </p>
          <input
            type="number"
            min={1}
            max={240}
            value={draft.stale_reassign_minutes}
            onChange={(e) =>
              setDraft({
                ...draft,
                stale_reassign_minutes: Math.max(1, parseInt(e.target.value || '15', 10)),
              })
            }
            className="w-24 px-3 py-2 border rounded-md text-sm bg-background"
          />
        </div>

        {/* Mensagem de transição */}
        <div className="space-y-2">
          <Label htmlFor="trans-msg">Mensagem de transição ao cliente</Label>
          <p className="text-xs text-muted-foreground">
            Use {'{{atendente.nome}}'} e {'{{atendente.first_name}}'} pra personalizar. Enviada
            apos o atendente ser atribuido (nao antes, para evitar promessa sem atendente disponivel).
          </p>
          <Textarea
            id="trans-msg"
            value={draft.assign_transition_message || ''}
            onChange={(e) =>
              setDraft({ ...draft, assign_transition_message: e.target.value || null })
            }
            rows={3}
            placeholder="Ex: Ola! Sou o {{atendente.first_name}} e vou te ajudar agora."
          />
          {draft.assign_transition_message && (
            <div className="text-xs text-muted-foreground border rounded p-2 bg-muted/30">
              <strong>Preview:</strong>{' '}
              {renderTransitionPreview(draft.assign_transition_message)}
            </div>
          )}
        </div>

        <div className="flex justify-end">
          <Button onClick={handleSave} disabled={!dirty}>
            Salvar alterações
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

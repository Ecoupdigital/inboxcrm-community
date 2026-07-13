import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Separator } from '@/components/ui/separator';
import type { Automation } from '@/types/automation';
import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { Switch } from '@/components/ui/switch';
import { GroupNameSelect } from '@/components/automations/GroupNameSelect';

interface AutomationSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  automation: Automation;
  onSave: (data: AutomationSettingsFormData) => Promise<void>;
  // Fase 107-05b: campo grupo gated por feature-detect da coluna (vem do pai)
  existingGroups?: string[];
  showGroupField?: boolean;
}

// Fase 68-05 AUTOMACOES-30: remover campos que não são persistidos para evitar
// falsa impressão de que "Tentar Novamente" e "Timeout" são salvas.
// Retry node-level é configurado por nó individual.
// Persistência real de retry/timeout global é prevista para fase 69.
const settingsSchema = z.object({
  name: z.string().min(1, 'Nome é obrigatório').max(100, 'Nome muito longo'),
  description: z.string().max(500, 'Descrição muito longa').optional(),
  trigger_type: z.string().min(1, 'Tipo de gatilho é obrigatório'),
  is_active: z.boolean(),
  max_executions_per_day: z.number().min(0).max(10000).optional(),
  // Fase 74-07: frequency cap (gated por flag automation_frequency_cap)
  once_per_contact: z.boolean().optional(),
  cooldown_minutes: z.number().min(0).max(100000).optional().nullable(),
  // Fase 107-05b: grupo (gated por feature-detect da coluna group_name)
  group_name: z.string().max(100, 'Nome de grupo muito longo').optional().nullable(),
});

export type AutomationSettingsFormData = z.infer<typeof settingsSchema>;

export function AutomationSettingsDialog({
  open,
  onOpenChange,
  automation,
  onSave,
  existingGroups = [],
  showGroupField = false,
}: AutomationSettingsDialogProps) {
  const [isSaving, setIsSaving] = useState(false);

  const form = useForm<AutomationSettingsFormData>({
    resolver: zodResolver(settingsSchema),
    defaultValues: {
      name: automation.name,
      description: automation.description || '',
      trigger_type: automation.trigger_type,
      is_active: automation.is_active,
      max_executions_per_day: undefined,
      once_per_contact: automation.once_per_contact ?? false,
      cooldown_minutes: automation.cooldown_minutes ?? null,
      group_name: automation.group_name ?? null,
    },
  });

  const frequencyCapEnabled = useFeatureFlag('automation_frequency_cap');

  const handleSubmit = async (data: AutomationSettingsFormData) => {
    setIsSaving(true);
    try {
      await onSave(data);
      onOpenChange(false);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Configurações da Automação</DialogTitle>
          <DialogDescription>
            Configure as propriedades gerais desta automação
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-6">
            {/* Informações Básicas */}
            <div className="space-y-4">
              <h3 className="text-sm font-semibold">Informações Básicas</h3>
              <Separator />

              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Nome *</FormLabel>
                    <FormControl>
                      <Input placeholder="Nome da automação" {...field} />
                    </FormControl>
                    <FormDescription>
                      Um nome descritivo para identificar esta automação
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="description"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Descrição</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder="Descreva o que esta automação faz..."
                        rows={3}
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>
                      Uma descrição opcional do propósito desta automação
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {showGroupField && (
                <FormField
                  control={form.control}
                  name="group_name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Grupo</FormLabel>
                      <FormControl>
                        <GroupNameSelect
                          value={field.value ?? null}
                          onChange={field.onChange}
                          existingGroups={existingGroups}
                        />
                      </FormControl>
                      <FormDescription>
                        Organiza esta automação em um grupo na listagem (opcional)
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}

              <FormField
                control={form.control}
                name="trigger_type"
                render={({ field }) => {
                  // TRG-03 (Fase 100-03): este Select divergia do nó de gatilho real do
                  // canvas — salvar aqui podia trocar o trigger_type sem trocar o nó,
                  // matando o disparo em silêncio. Fonte da verdade = canvas (ver
                  // Automations.tsx handleSaveSettings, que deriva do nó trigger).
                  const LABELS: Record<string, string> = {
                    new_message: 'Nova Mensagem', deal_stage_change: 'Mudança de Estágio',
                    new_contact: 'Novo Contato', tag_added: 'Tag Adicionada',
                    scheduled: 'Agendado', webhook: 'Webhook', manual: 'Manual',
                  };
                  return (
                    <FormItem>
                      <FormLabel>Tipo de Gatilho</FormLabel>
                      <FormControl>
                        <Input value={LABELS[field.value] || field.value || '—'} disabled readOnly />
                      </FormControl>
                      <FormDescription>Definido pelo nó de gatilho no canvas. Para mudar, troque o bloco de gatilho.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  );
                }}
              />
            </div>

            {/* Status */}
            <div className="space-y-4">
              <h3 className="text-sm font-semibold">Status</h3>
              <Separator />

              <FormField
                control={form.control}
                name="is_active"
                render={({ field }) => (
                  <FormItem className="flex flex-row items-center justify-between rounded-lg border p-4">
                    <div className="space-y-0.5">
                      <FormLabel className="text-base">Ativa</FormLabel>
                      <FormDescription>
                        Quando ativa, a automação processará eventos automaticamente
                      </FormDescription>
                    </div>
                    <FormControl>
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                      />
                    </FormControl>
                  </FormItem>
                )}
              />
            </div>

            {/* Limites de Execução */}
            <div className="space-y-4">
              <h3 className="text-sm font-semibold">Limites de Execução</h3>
              <Separator />

              <FormField
                control={form.control}
                name="max_executions_per_day"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Máximo de Execuções por Dia</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        placeholder="Ilimitado"
                        {...field}
                        onChange={(e) => {
                          const value = e.target.value;
                          field.onChange(value === '' ? undefined : Number(value));
                        }}
                        value={field.value ?? ''}
                      />
                    </FormControl>
                    <FormDescription>
                      Limite diário de execuções. Deixe vazio para ilimitado.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

            {/* Nota: timeout de execução e retry global são previstos para fase 69.
                Retry por nó individual é configurado diretamente em cada nó. */}
            </div>

            {/* Fase 74-07: Frequência (gated por feature flag) */}
            {frequencyCapEnabled && (
              <div className="space-y-4">
                <h3 className="text-sm font-semibold">Frequência</h3>
                <Separator />
                <FormField
                  control={form.control}
                  name="once_per_contact"
                  render={({ field }) => (
                    <FormItem className="flex items-center justify-between rounded-lg border p-3">
                      <div className="space-y-0.5">
                        <FormLabel>Entrar 1x por contato</FormLabel>
                        <FormDescription>
                          A automação entra no máximo uma vez por contato (não re-dispara a cada mensagem).
                        </FormDescription>
                      </div>
                      <FormControl>
                        <Switch checked={!!field.value} onCheckedChange={field.onChange} />
                      </FormControl>
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="cooldown_minutes"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Cooldown (minutos)</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          placeholder="Sem cooldown"
                          disabled={!!form.watch('once_per_contact')}
                          value={field.value ?? ''}
                          onChange={(e) => {
                            const v = e.target.value;
                            field.onChange(v === '' ? null : Number(v));
                          }}
                        />
                      </FormControl>
                      <FormDescription>
                        Janela mínima entre disparos para o mesmo contato. Ignorado se "1x por contato" estiver ligado.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isSaving}>
                {isSaving ? 'Salvando...' : 'Salvar'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

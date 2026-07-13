import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { delaySchemas } from '@/lib/automation/schemas';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { AutomationNode } from '@/types/automation';

interface DelayConfigFormProps {
  node: AutomationNode;
  onSave: (config: Record<string, unknown>) => Promise<void>;
  onClose: () => void;
}

// Sem schemas locais — todos vêm de delaySchemas (fonte única)

type WaitTimeValues = z.infer<typeof delaySchemas['wait_time']>;
type WaitRandomValues = z.infer<typeof delaySchemas['wait_random']>;
type WaitUntilTimeValues = z.infer<typeof delaySchemas['wait_until_time']>;

function getSchemaForSubtype(subtype: string) {
  return delaySchemas[subtype as keyof typeof delaySchemas] ?? delaySchemas['wait_time'];
}

function getDefaultValues(subtype: string, config: Record<string, unknown> = {}) {
  switch (subtype) {
    case 'wait_time':
      return {
        duration_value: (config.duration_value as number) ?? 5,
        duration_unit: (config.duration_unit as string) ?? 'minutes',
        description: (config.description as string) ?? '',
      };
    case 'wait_random':
      // Fase 85 Onda 4: hidrata aliases legados (min/max) — sem isso, um wait_random antigo
      // abria mostrando os defaults 1/5 e um Salvar reescrevia a config perdendo o valor real.
      return {
        min_value: (config.min_value as number) ?? (config.min as number) ?? 1,
        max_value: (config.max_value as number) ?? (config.max as number) ?? 5,
        duration_unit: (config.duration_unit as string) ?? 'minutes',
        description: (config.description as string) ?? '',
      };
    case 'wait_until_time': {
      // mapear campo legado `time` para target_time se target_time ausente
      const targetTime =
        (config.target_time as string) ??
        (typeof config.time === 'string' && /^\d{1,2}:\d{2}$/.test(config.time as string)
          ? (config.time as string)
          : '');
      return {
        target_time: targetTime,
        target_date: (config.target_date as string) ?? '',
        // Fase 85 Onda 3: Radix SelectItem não aceita value="" (crasha o form).
        // Sentinela __org__ = "usar fuso da organização"; revertida pra '' no submit.
        timezone: (config.timezone as string) || '__org__',
        description: (config.description as string) ?? '',
      };
    }
    default:
      return {
        duration_value: 5,
        duration_unit: 'minutes',
        description: '',
      };
  }
}

export function DelayConfigForm({ node, onSave, onClose }: DelayConfigFormProps) {
  const [isSaving, setIsSaving] = useState(false);
  const subtype = node.node_subtype ?? 'wait_time';

  const schema = getSchemaForSubtype(subtype);
  const defaultValues = getDefaultValues(subtype, (node.config ?? {}) as never);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const form = useForm<Record<string, any>>({
    resolver: zodResolver(schema) as never,
    defaultValues: defaultValues as never,
  });

  const handleSubmit = async (data: WaitTimeValues | WaitRandomValues | WaitUntilTimeValues) => {
    setIsSaving(true);
    try {
      // Fase 85 Onda 3: sentinela __org__ do timezone volta a '' (= fuso da org).
      const normalized: Record<string, unknown> = { ...data };
      if (normalized.timezone === '__org__') normalized.timezone = '';
      // Remover campos vazios antes de salvar (ex: target_date = '', timezone = '')
      const clean: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(normalized)) {
        if (v !== '' && v !== undefined && v !== null) {
          clean[k] = v;
        }
      }
      await onSave(clean);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const durationUnitSelect = (name: 'duration_unit') => (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>Unidade</FormLabel>
          <Select onValueChange={field.onChange} value={field.value as string}>
            <FormControl>
              <SelectTrigger>
                <SelectValue placeholder="Selecione a unidade" />
              </SelectTrigger>
            </FormControl>
            <SelectContent>
              <SelectItem value="seconds">Segundos</SelectItem>
              <SelectItem value="minutes">Minutos</SelectItem>
              <SelectItem value="hours">Horas</SelectItem>
              <SelectItem value="days">Dias</SelectItem>
            </SelectContent>
          </Select>
          <FormMessage />
        </FormItem>
      )}
    />
  );

  const descriptionField = (
    <FormField
      control={form.control}
      name="description"
      render={({ field }) => (
        <FormItem>
          <FormLabel>Descrição (Opcional)</FormLabel>
          <FormControl>
            <Textarea
              placeholder="Descreva o motivo deste atraso..."
              {...field}
              value={(field.value as string) ?? ''}
            />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(handleSubmit as Parameters<typeof form.handleSubmit>[0])}
        className="space-y-4"
      >
        {/* wait_time: duração fixa */}
        {subtype === 'wait_time' && (
          <>
            <FormField
              control={form.control}
              name="duration_value"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Duração *</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      min="1"
                      placeholder="5"
                      {...field}
                      value={(field.value as number) ?? 1}
                      onChange={(e) => field.onChange(Number(e.target.value))}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            {durationUnitSelect('duration_unit')}
            <FormDescription className="text-xs text-muted-foreground">
              Esperas acima de 30s pausam a execução e retomam automaticamente (até 1 min de variação).
            </FormDescription>
          </>
        )}

        {/* wait_random: duração aleatória entre min e max */}
        {subtype === 'wait_random' && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <FormField
                control={form.control}
                name="min_value"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Mínimo *</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min="0"
                        placeholder="1"
                        {...field}
                        value={(field.value as number) ?? 0}
                        onChange={(e) => field.onChange(Number(e.target.value))}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="max_value"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Máximo *</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min="1"
                        placeholder="5"
                        {...field}
                        value={(field.value as number) ?? 1}
                        onChange={(e) => field.onChange(Number(e.target.value))}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            {durationUnitSelect('duration_unit')}
            <FormDescription className="text-xs text-muted-foreground">
              Esperas acima de 30s pausam a execução e retomam automaticamente (até 1 min de variação).
            </FormDescription>
          </>
        )}

        {/* wait_until_time: aguardar até horário específico */}
        {subtype === 'wait_until_time' && (
          <>
            <FormField
              control={form.control}
              name="target_time"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Horário *</FormLabel>
                  <FormControl>
                    <Input
                      type="time"
                      {...field}
                      value={(field.value as string) ?? ''}
                    />
                  </FormControl>
                  <FormDescription>
                    A automação aguardará até este horário
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="target_date"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Data (Opcional)</FormLabel>
                  <FormControl>
                    <Input
                      type="date"
                      {...field}
                      value={(field.value as string) ?? ''}
                    />
                  </FormControl>
                  <FormDescription>
                    Deixe vazio para o próximo horário disponível
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="timezone"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Fuso Horário</FormLabel>
                  <Select
                    onValueChange={field.onChange}
                    value={(field.value as string) ?? ''}
                  >
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Timezone da organização (padrão)" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="__org__">Timezone da organização (padrão)</SelectItem>
                      <SelectItem value="America/Sao_Paulo">America/Sao_Paulo</SelectItem>
                      <SelectItem value="America/Manaus">America/Manaus</SelectItem>
                      <SelectItem value="America/Rio_Branco">America/Rio_Branco</SelectItem>
                      <SelectItem value="America/Noronha">America/Noronha</SelectItem>
                      <SelectItem value="UTC">UTC</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormDescription>
                    Deixe vazio para usar o fuso horário da organização
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        )}

        {descriptionField}

        <div className="flex gap-2 pt-4">
          <Button type="submit" disabled={isSaving} className="flex-1">
            {isSaving ? 'Salvando...' : 'Salvar'}
          </Button>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
        </div>
      </form>
    </Form>
  );
}

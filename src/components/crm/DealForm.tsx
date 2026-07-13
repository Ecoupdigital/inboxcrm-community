/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Deal } from '@/hooks/useDeals';
import { Stage } from '@/hooks/useStages';
import { useToast } from '@/hooks/use-toast';
import { ContactCombobox } from './ContactCombobox';
import { supabase } from '@/integrations/supabase/client';

const dealSchema = z.object({
  title: z.string().min(1, 'Título é obrigatório'),
  value: z.any().optional().transform((val) => {
    if (val === '' || val === undefined || val === null) return null;
    const parsed = parseFloat(val);
    return isNaN(parsed) ? null : parsed;
  }),
  stage_id: z.string().min(1, 'Stage é obrigatório'),
  contact_id: z.string().min(1, 'Contato é obrigatório'),
  intent: z.string().optional().nullable(),
});

type DealFormValues = z.infer<typeof dealSchema>;

interface DealFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (dealData: any) => Promise<void>;
  deal?: Deal | null;
  stages: Stage[];
  orgId: string;
  pipelineId: string;
  defaultContactId?: string;
}

export function DealForm({ open, onOpenChange, onSubmit, deal, stages, orgId, pipelineId, defaultContactId }: DealFormProps) {
  const { toast } = useToast();
  // selectedLabel: nome do contato já escolhido (evita refetch só pra mostrar o nome)
  const [selectedContactLabel, setSelectedContactLabel] = useState<string>('');

  const form = useForm<DealFormValues>({
    resolver: zodResolver(dealSchema),
    defaultValues: {
      title: '',
      value: '' as any,
      stage_id: '',
      contact_id: '',
      intent: '',
    },
  });

  useEffect(() => {
    if (!open) return;

    if (deal) {
      form.reset({
        title: deal.title || '',
        value: (deal.value?.toString() || '') as any,
        stage_id: deal.stage_id || '',
        contact_id: deal.contact_id || defaultContactId || '',
        intent: deal.intent || '',
      });

      // Resolver o nome do contato atual para exibir no combobox
      const contactId = deal.contact_id || defaultContactId;
      if (contactId) {
        const resolveLabel = async () => {
          // Tenta buscar o nome do contato para o selectedLabel
          const { data } = await supabase
            .from('contacts_crmecoup')
            .select('name, email, phone')
            .eq('id', contactId)
            .eq('org_id', orgId)
            .maybeSingle();
          if (data) {
            setSelectedContactLabel(data.name || data.email || data.phone || contactId.slice(0, 8));
          }
        };
        resolveLabel();
      }
    } else {
      form.reset({
        title: '',
        value: '' as any,
        stage_id: stages[0]?.id || '',
        contact_id: defaultContactId || '',
        intent: '',
      });
      setSelectedContactLabel('');
    }
  }, [open, deal, stages, defaultContactId, form, orgId]);

  const onFormSubmit = async (values: DealFormValues) => {
    try {
      await onSubmit({
        ...values,
        org_id: orgId,
        pipeline_id: pipelineId,
      });
      onOpenChange(false);
    } catch (error) {
      console.error('Error submitting deal:', error);
      toast({
        variant: "destructive",
        title: "Erro ao salvar deal",
        description: error instanceof Error ? error.message : "Ocorreu um erro ao processar sua solicitação.",
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle className="tracking-tight">{deal ? 'editar deal' : 'novo deal'}</DialogTitle>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onFormSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="title"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Título *</FormLabel>
                  <FormControl>
                    <Input placeholder="Ex: Empresa ABC - CRM Enterprise" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="value"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Valor (R$)</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      placeholder="0.00"
                      step="0.01"
                      {...field}
                      value={field.value ?? ''}
                      className="font-mono tabular-nums"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="stage_id"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Stage *</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione um stage" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {stages.map((stage) => (
                        <SelectItem key={stage.id} value={stage.id}>
                          {stage.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="contact_id"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Contato *</FormLabel>
                  <FormControl>
                    <ContactCombobox
                      value={field.value}
                      onChange={(contactId) => {
                        field.onChange(contactId);
                        // Limpar o label — o combobox vai descobrir pelo results
                        setSelectedContactLabel('');
                      }}
                      orgId={orgId}
                      disabled={!!defaultContactId}
                      selectedLabel={selectedContactLabel}
                    />
                  </FormControl>
                  {defaultContactId && (
                    <p className="text-xs text-muted-foreground">
                      Contato fixo para este deal (vinculado à conversa)
                    </p>
                  )}
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="intent"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Intenção</FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder="Descreva a intenção ou observações sobre este deal..."
                      className="min-h-[80px]"
                      {...field}
                      value={field.value ?? ''}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="flex justify-end gap-3 pt-4">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                cancelar
              </Button>
              <Button type="submit" disabled={form.formState.isSubmitting}>
                {form.formState.isSubmitting ? 'salvando...' : deal ? 'atualizar' : 'criar deal'}
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

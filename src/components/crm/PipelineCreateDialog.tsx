import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

const pipelineCreateSchema = z.object({
  name: z.string().min(1, 'Nome é obrigatório'),
  is_default: z.boolean().default(false),
});

type PipelineCreateFormData = z.infer<typeof pipelineCreateSchema>;

interface PipelineCreateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPipelineCreated: () => void;
}

export function PipelineCreateDialog({ open, onOpenChange, onPipelineCreated }: PipelineCreateDialogProps) {
  const { currentOrganization } = useOrganizationContext();
  const [submitting, setSubmitting] = useState(false);

  const form = useForm<PipelineCreateFormData>({
    resolver: zodResolver(pipelineCreateSchema),
    defaultValues: {
      name: '',
      is_default: false,
    },
  });

  const handleCreatePipeline = async (data: PipelineCreateFormData) => {
    setSubmitting(true);
    
    try {
      const { supabase } = await import('@/integrations/supabase/client');

      if (!currentOrganization?.id) {
        throw new Error('Organização não encontrada');
      }

      const membership = { org_id: currentOrganization.id };

      // Create pipeline
      const { data: pipeline, error: pipelineError } = await supabase
        .from('pipelines_crmecoup')
        .insert([{
          org_id: membership.org_id,
          name: data.name,
          is_default: data.is_default,
        }])
        .select()
        .single();

      if (pipelineError) throw pipelineError;

      // Create default stages for the new pipeline
      const defaultStages = [
        { name: 'Novo Lead', position: 1 },
        { name: 'Contato Inicial', position: 2 },
        { name: 'Qualificação', position: 3 },
        { name: 'Proposta', position: 4 },
        { name: 'Fechado', position: 5 },
      ];

      const { error: stagesError } = await supabase
        .from('stages_crmecoup')
        .insert(
          defaultStages.map(stage => ({
            org_id: membership.org_id,
            pipeline_id: pipeline.id,
            name: stage.name,
            position: stage.position,
          }))
        );

      if (stagesError) throw stagesError;

      toast.success('Pipeline criado com sucesso!');
      form.reset();
      onPipelineCreated();
      onOpenChange(false);
    } catch (error) {
      console.error('Error creating pipeline:', error);
      toast.error(error instanceof Error ? error.message : 'Erro ao criar pipeline');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Criar Novo Pipeline</DialogTitle>
          <DialogDescription>
            Crie um novo pipeline para organizar seus leads e oportunidades.
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(handleCreatePipeline)} className="space-y-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nome do Pipeline</FormLabel>
                  <FormControl>
                    <Input placeholder="Ex: Pipeline de Vendas" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />


            <FormField
              control={form.control}
              name="is_default"
              render={({ field }) => (
                <FormItem className="flex flex-row items-center justify-between rounded-lg border p-3 shadow-sm">
                  <div className="space-y-0.5">
                    <FormLabel>Pipeline Padrão</FormLabel>
                    <div className="text-sm text-muted-foreground">
                      Novos leads serão direcionados para este pipeline
                    </div>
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

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Criando...' : 'Criar Pipeline'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

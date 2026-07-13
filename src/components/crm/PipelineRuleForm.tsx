/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PipelineRule, PipelineRuleConditions } from '@/hooks/usePipelineRules';
import { usePipelines } from '@/hooks/usePipelines';
import { useStages } from '@/hooks/useStages';
import { X, Plus, TestTube, Target, MessageSquare, Clock } from 'lucide-react';

const ruleSchema = z.object({
  name: z.string().min(1, 'Nome é obrigatório'),
  description: z.string().optional(),
  priority: z.number().min(0).max(1000),
  target_pipeline_id: z.string().min(1, 'Pipeline é obrigatório'),
  target_stage_id: z.string().optional(),
  assignee_id: z.string().optional(),
  // Conditions
  channel_type: z.enum(['whatsapp', 'email', 'ig', 'webchat', 'any']).optional(),
  channel_provider: z.string().optional(),
  keywords: z.string().optional(), // Comma-separated keywords
  business_hours_only: z.boolean().default(false),
  contact_phone: z.string().optional(),
});

type RuleFormData = z.infer<typeof ruleSchema>;

interface PipelineRuleFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rule?: PipelineRule | null;
  onSubmit: (data: {
    name: string;
    description?: string;
    priority: number;
    conditions: PipelineRuleConditions;
    target_pipeline_id: string;
    target_stage_id?: string;
    assignee_id?: string;
  }) => Promise<void>;
}

export function PipelineRuleForm({ open, onOpenChange, rule, onSubmit }: PipelineRuleFormProps) {
  const [submitting, setSubmitting] = useState(false);
  const [selectedPipelineId, setSelectedPipelineId] = useState<string>('');
  const [keywordInput, setKeywordInput] = useState('');
  const [keywords, setKeywords] = useState<string[]>([]);
  
  const { pipelines } = usePipelines();
  const { stages } = useStages(selectedPipelineId);

  const form = useForm<RuleFormData>({
    resolver: zodResolver(ruleSchema),
    defaultValues: {
      name: '',
      description: '',
      priority: 0,
      target_pipeline_id: '',
      target_stage_id: 'first',
      assignee_id: '',
      channel_type: 'any',
      channel_provider: '',
      keywords: '',
      business_hours_only: false,
      contact_phone: '',
    },
  });

  // Load rule data when editing
  useEffect(() => {
    if (rule) {
      const conditions = rule.conditions as PipelineRuleConditions;
      
      form.reset({
        name: rule.name,
        description: rule.description || '',
        priority: rule.priority,
        target_pipeline_id: rule.target_pipeline_id,
        target_stage_id: rule.target_stage_id || 'first',
        assignee_id: rule.assignee_id || '',
        channel_type: conditions.channel_type || 'any',
        channel_provider: conditions.channel_provider || '',
        keywords: conditions.keywords?.join(', ') || '',
        business_hours_only: conditions.business_hours_only || false,
        contact_phone: conditions.contact_phone || '',
      });
      
      setSelectedPipelineId(rule.target_pipeline_id);
      setKeywords(conditions.keywords || []);
    } else {
      form.reset({
        name: '',
        description: '',
        priority: 0,
        target_pipeline_id: '',
        target_stage_id: 'first',
        assignee_id: '',
        channel_type: 'any',
        channel_provider: '',
        keywords: '',
        business_hours_only: false,
        contact_phone: '',
      });
      setSelectedPipelineId('');
      setKeywords([]);
    }
  }, [rule, form]);

  const handleSubmit = async (data: RuleFormData) => {
    setSubmitting(true);
    try {
      const conditions: PipelineRuleConditions = {};
      
      // Build conditions object
      if (data.channel_type && data.channel_type !== 'any') conditions.channel_type = data.channel_type as any;
      if (data.channel_provider) conditions.channel_provider = data.channel_provider;
      if (keywords.length > 0) conditions.keywords = keywords;
      if (data.business_hours_only) conditions.business_hours_only = true;
      if (data.contact_phone) conditions.contact_phone = data.contact_phone;

      await onSubmit({
        name: data.name,
        description: data.description,
        priority: data.priority,
        conditions,
        target_pipeline_id: data.target_pipeline_id,
        target_stage_id: data.target_stage_id && data.target_stage_id !== 'first' ? data.target_stage_id : undefined,
        assignee_id: data.assignee_id || undefined,
      });

      onOpenChange(false);
    } catch (error) {
      console.error('Error submitting rule:', error);
    } finally {
      setSubmitting(false);
    }
  };

  const addKeyword = () => {
    if (keywordInput.trim() && !keywords.includes(keywordInput.trim())) {
      setKeywords([...keywords, keywordInput.trim()]);
      setKeywordInput('');
    }
  };

  const removeKeyword = (keyword: string) => {
    setKeywords(keywords.filter(k => k !== keyword));
  };

  const handleKeywordKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addKeyword();
    }
  };

  const channelTypeOptions = [
    { value: 'whatsapp', label: 'WhatsApp' },
    { value: 'email', label: 'Email' },
    { value: 'ig', label: 'Instagram' },
    { value: 'webchat', label: 'Web Chat' },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {rule ? 'Editar Regra de Pipeline' : 'Nova Regra de Pipeline'}
          </DialogTitle>
          <DialogDescription>
            Configure quando e como novos leads devem ser automaticamente atribuídos a pipelines específicos.
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-6">
            {/* Basic Information */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <Target className="h-4 w-4" />
                  Informações Básicas
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Nome da Regra</FormLabel>
                      <FormControl>
                        <Input placeholder="Ex: Leads WhatsApp Urgentes" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="description"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Descrição (opcional)</FormLabel>
                      <FormControl>
                        <Textarea 
                          placeholder="Descreva quando esta regra deve ser aplicada..."
                          {...field} 
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="priority"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Prioridade</FormLabel>
                      <FormControl>
                        <Input 
                          type="number" 
                          min="0" 
                          max="1000"
                          placeholder="0"
                          {...field}
                          onChange={(e) => field.onChange(Number(e.target.value))}
                        />
                      </FormControl>
                      <FormDescription>
                        Maior número = maior prioridade. Regras são avaliadas em ordem decrescente.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>

            {/* Conditions */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <TestTube className="h-4 w-4" />
                  Condições
                </CardTitle>
                <CardDescription>
                  Configure quando esta regra deve ser aplicada. Deixe em branco para aplicar a todos os leads.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <FormField
                  control={form.control}
                  name="channel_type"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Tipo de Canal</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Qualquer canal" />
                          </SelectTrigger>
                        </FormControl>
                          <SelectContent>
                            <SelectItem value="any">Qualquer canal</SelectItem>
                          {channelTypeOptions.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div>
                  <FormLabel>Palavras-chave na Mensagem</FormLabel>
                  <div className="space-y-2">
                    <div className="flex gap-2">
                      <Input
                        placeholder="Digite uma palavra-chave..."
                        value={keywordInput}
                        onChange={(e) => setKeywordInput(e.target.value)}
                        onKeyDown={handleKeywordKeyPress}
                      />
                      <Button type="button" onClick={addKeyword} variant="outline">
                        <Plus className="h-4 w-4" />
                      </Button>
                    </div>
                    {keywords.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {keywords.map((keyword) => (
                          <Badge key={keyword} variant="secondary" className="flex items-center gap-1">
                            {keyword}
                            <X 
                              className="h-3 w-3 cursor-pointer" 
                              onClick={() => removeKeyword(keyword)}
                            />
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                  <p className="text-sm text-muted-foreground mt-1">
                    A regra será aplicada se a mensagem contiver qualquer uma dessas palavras.
                  </p>
                </div>

                <FormField
                  control={form.control}
                  name="business_hours_only"
                  render={({ field }) => (
                    <FormItem className="flex flex-row items-center justify-between rounded-lg border p-4">
                      <div className="space-y-0.5">
                        <FormLabel className="text-base flex items-center gap-2">
                          <Clock className="h-4 w-4" />
                          Apenas Horário Comercial
                        </FormLabel>
                        <FormDescription>
                          Aplicar esta regra apenas durante horário comercial (9h às 17h).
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

                <FormField
                  control={form.control}
                  name="contact_phone"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Telefone Específico</FormLabel>
                      <FormControl>
                        <Input 
                          placeholder="Ex: 5511999999999"
                          {...field} 
                        />
                      </FormControl>
                      <FormDescription>
                        Aplicar apenas para este número de telefone específico.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>

            {/* Actions */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <MessageSquare className="h-4 w-4" />
                  Ações
                </CardTitle>
                <CardDescription>
                  Configure o que acontece quando as condições são atendidas.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <FormField
                  control={form.control}
                  name="target_pipeline_id"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Pipeline de Destino</FormLabel>
                      <Select 
                        onValueChange={(value) => {
                          field.onChange(value);
                          setSelectedPipelineId(value);
                        }} 
                        value={field.value}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Selecione um pipeline" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {pipelines.map((pipeline) => (
                            <SelectItem key={pipeline.id} value={pipeline.id}>
                              {pipeline.name}
                              {pipeline.is_default && ' (Padrão)'}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {selectedPipelineId && stages.length > 0 && (
                  <FormField
                    control={form.control}
                    name="target_stage_id"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Estágio Específico (opcional)</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Primeiro estágio do pipeline" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="first">Primeiro estágio do pipeline</SelectItem>
                            {stages.map((stage) => (
                              <SelectItem key={stage.id} value={stage.id}>
                                {stage.name} (posição {stage.position + 1})
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormDescription>
                          Se não especificado, o deal será criado no primeiro estágio do pipeline.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}
              </CardContent>
            </Card>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Salvando...' : (rule ? 'Atualizar' : 'Criar')} Regra
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

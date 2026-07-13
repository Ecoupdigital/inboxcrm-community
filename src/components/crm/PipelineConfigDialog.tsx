import { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { supabase } from '@/integrations/supabase/client';
import { Pipeline } from '@/hooks/usePipelines';
import { Stage, useStages } from '@/hooks/useStages';
import { useToast } from '@/hooks/use-toast';
import { 
  Settings, 
  Plus, 
  Edit, 
  Trash2, 
  GripVertical, 
  ArrowUp, 
  ArrowDown, 
  Crown,
  Target,
  Info,
  Save,
  X,
  AlertTriangle,
  BarChart3
} from 'lucide-react';

const pipelineSchema = z.object({
  name: z.string().min(1, 'Nome é obrigatório'),
  is_default: z.boolean().default(false),
});

const stageSchema = z.object({
  name: z.string().min(1, 'Nome é obrigatório'),
  position: z.number().min(0),
  count_in_metrics: z.boolean().default(true),
});

type PipelineFormData = z.infer<typeof pipelineSchema>;
type StageFormData = z.infer<typeof stageSchema>;

interface PipelineConfigDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pipeline: Pipeline | null;
  onUpdatePipeline: (id: string, data: Partial<Pipeline>) => Promise<void>;
  onDeletePipeline: (pipeline: Pipeline) => Promise<void>;
  onCreateStage: (stageData: Omit<Stage, 'id' | 'created_at' | 'updated_at'>) => Promise<void>;
  onUpdateStage: (id: string, updates: Partial<Stage>) => Promise<void>;
  onDeleteStage: (id: string) => Promise<void>;
}

export function PipelineConfigDialog({
  open,
  onOpenChange,
  pipeline,
  onUpdatePipeline,
  onDeletePipeline,
  onCreateStage,
  onUpdateStage,
  onDeleteStage
}: PipelineConfigDialogProps) {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<'info' | 'stages' | 'advanced'>('info');
  const [editingStage, setEditingStage] = useState<Stage | null>(null);
  const [newStageForm, setNewStageForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // ONDA0 CRM-01: AlertDialog de exclusão de estágio
  const [stageToDelete, setStageToDelete] = useState<Stage | null>(null);
  const [affectedDeals, setAffectedDeals] = useState<number>(0);
  const [loadingDealCount, setLoadingDealCount] = useState(false);

  const { stages, fetchStages } = useStages(pipeline?.id);

  const pipelineForm = useForm<PipelineFormData>({
    resolver: zodResolver(pipelineSchema),
    defaultValues: {
      name: '',
      is_default: false,
    },
  });

  const stageForm = useForm<StageFormData>({
    resolver: zodResolver(stageSchema),
    defaultValues: {
      name: '',
      position: 0,
      count_in_metrics: true,
    },
  });

  // Load pipeline data when editing
  useEffect(() => {
    if (pipeline) {
      pipelineForm.reset({
        name: pipeline.name,
        is_default: pipeline.is_default,
      });
    } else {
      pipelineForm.reset();
    }
  }, [pipeline, pipelineForm]);

  // Separate effect to fetch stages only when pipeline ID changes
  useEffect(() => {
    if (pipeline?.id && open) {
      fetchStages();
    }
  }, [pipeline?.id, open, fetchStages]);

  const handleUpdatePipeline = async (data: PipelineFormData) => {
    if (!pipeline) return;
    
    setSubmitting(true);
    try {
      await onUpdatePipeline(pipeline.id, data);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateStage = async (data: StageFormData) => {
    if (!pipeline) return;

    setSubmitting(true);
    try {
      await onCreateStage({
        name: data.name,
        position: stages.length > 0 ? Math.max(0, ...stages.map(s => s.position)) + 1 : 0,
        count_in_metrics: data.count_in_metrics,
        org_id: pipeline.org_id,
        pipeline_id: pipeline.id,
      });
      stageForm.reset();
      setNewStageForm(false);
      await fetchStages();
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateStage = async (stage: Stage, updates: Partial<Stage>) => {
    setSubmitting(true);
    try {
      await onUpdateStage(stage.id, updates);
      setEditingStage(null);
      await fetchStages();
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteStage = async (stage: Stage) => {
    if (stages.length <= 1) {
      toast({
        title: "Não é possível excluir",
        description: "O pipeline precisa de pelo menos um estágio.",
        variant: "destructive",
      });
      return;
    }

    // ONDA0 CRM-01: buscar contagem real de deals antes de abrir dialog
    setLoadingDealCount(true);
    try {
      const { count } = await supabase
        .from('deals_crmecoup')
        .select('id', { count: 'exact', head: true })
        .eq('stage_id', stage.id);
      setAffectedDeals(count || 0);
    } catch {
      setAffectedDeals(0);
    } finally {
      setLoadingDealCount(false);
    }
    setStageToDelete(stage);
  };

  const confirmDeleteStage = async () => {
    if (!stageToDelete) return;
    setSubmitting(true);
    try {
      await onDeleteStage(stageToDelete.id);
      await fetchStages();
      setStageToDelete(null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleMoveStage = async (stage: Stage, direction: 'up' | 'down') => {
    const sorted = [...stages].sort((a, b) => a.position - b.position);
    const currentIndex = sorted.findIndex(s => s.id === stage.id);
    if (currentIndex === -1) return;

    const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
    if (targetIndex < 0 || targetIndex >= sorted.length) return;

    // Reorder array
    const reordered = [...sorted];
    const [moved] = reordered.splice(currentIndex, 1);
    reordered.splice(targetIndex, 0, moved);

    // Assign sequential positions 0..n-1 and update only changed ones
    const updates = reordered
      .map((s, idx) => ({ id: s.id, newPosition: idx, oldPosition: s.position }))
      .filter(s => s.newPosition !== s.oldPosition);

    await Promise.all(
      updates.map(u => handleUpdateStage({ id: u.id } as Stage, { position: u.newPosition }))
    );
  };

  const sortedStages = [...stages].sort((a, b) => a.position - b.position);

  if (!pipeline) return null;

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] sm:max-w-4xl max-h-[90vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Settings className="h-5 w-5" />
            Configurar Pipeline: {pipeline.name}
            {pipeline.is_default && <Crown className="h-4 w-4 text-yellow-500" />}
          </DialogTitle>
          <DialogDescription>
            Gerencie as informações do pipeline e seus estágios.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col md:flex-row gap-4 md:gap-6 flex-1 min-h-0 md:h-[600px] overflow-hidden">
          {/* Sidebar */}
          <div className="shrink-0 md:w-48 md:border-r md:pr-4">
            <nav className="flex md:flex-col gap-1 md:gap-2 overflow-x-auto pb-1 md:pb-0">
              <Button
                variant={activeTab === 'info' ? 'default' : 'ghost'}
                className="flex-1 min-w-0 md:flex-none md:w-full justify-start whitespace-nowrap text-xs md:text-sm"
                onClick={() => setActiveTab('info')}
              >
                <Info className="h-4 w-4 mr-2" />
                Informações
              </Button>
              <Button
                variant={activeTab === 'stages' ? 'default' : 'ghost'}
                className="flex-1 min-w-0 md:flex-none md:w-full justify-start whitespace-nowrap text-xs md:text-sm"
                onClick={() => setActiveTab('stages')}
              >
                <Target className="h-4 w-4 mr-2" />
                Estágios ({stages.length})
              </Button>
              <Button
                variant={activeTab === 'advanced' ? 'default' : 'ghost'}
                className="flex-1 min-w-0 md:flex-none md:w-full justify-start whitespace-nowrap text-xs md:text-sm"
                onClick={() => setActiveTab('advanced')}
              >
                <Settings className="h-4 w-4 mr-2" />
                Avançado
              </Button>
            </nav>
          </div>

          {/* Content */}
          <div className="flex-1 min-w-0 overflow-y-auto">
            {activeTab === 'info' && (
              <div className="space-y-6">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Informações do Pipeline</CardTitle>
                    <CardDescription>
                      Configure o nome e as propriedades básicas do pipeline.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <Form {...pipelineForm}>
                      <form onSubmit={pipelineForm.handleSubmit(handleUpdatePipeline)} className="space-y-4">
                        <FormField
                          control={pipelineForm.control}
                          name="name"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Nome do Pipeline</FormLabel>
                              <FormControl>
                                <Input placeholder="Ex: Vendas Corporativas" {...field} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />

                        <FormField
                          control={pipelineForm.control}
                          name="is_default"
                          render={({ field }) => (
                            <FormItem className="flex flex-row items-center justify-between rounded-lg border p-4">
                              <div className="space-y-0.5">
                                <FormLabel className="text-base flex items-center gap-2">
                                  <Crown className="h-4 w-4 text-yellow-500" />
                                  Pipeline Padrão
                                </FormLabel>
                                <FormDescription>
                                  Este será o pipeline usado quando nenhuma regra se aplicar.
                                </FormDescription>
                              </div>
                              <FormControl>
                                <input
                                  type="checkbox"
                                  checked={field.value}
                                  onChange={field.onChange}
                                  className="h-4 w-4"
                                />
                              </FormControl>
                            </FormItem>
                          )}
                        />

                        <Button type="submit" disabled={submitting}>
                          {submitting ? 'Salvando...' : 'Salvar Alterações'}
                        </Button>
                      </form>
                    </Form>
                  </CardContent>
                </Card>

                <Alert>
                  <Info className="h-4 w-4" />
                  <AlertDescription>
                    <strong>Dica:</strong> O pipeline padrão é usado quando um novo lead não atende a nenhuma regra específica. 
                    Apenas um pipeline pode ser marcado como padrão.
                  </AlertDescription>
                </Alert>
              </div>
            )}

            {activeTab === 'stages' && (
              <div className="space-y-6">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-lg font-semibold">Estágios do Pipeline</h3>
                    <p className="text-sm text-muted-foreground">
                      Gerencie os estágios por onde os deals passam neste pipeline.
                    </p>
                  </div>
                  <Button onClick={() => setNewStageForm(true)} size="sm">
                    <Plus className="h-4 w-4 mr-1" />
                    Novo Estágio
                  </Button>
                </div>

                {/* New Stage Form */}
                {newStageForm && (
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base">Novo Estágio</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <Form {...stageForm}>
                        <form onSubmit={stageForm.handleSubmit(handleCreateStage)} className="space-y-4">
                          <FormField
                            control={stageForm.control}
                            name="name"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Nome do Estágio</FormLabel>
                                <FormControl>
                                  <Input placeholder="Ex: Qualificação Avançada" {...field} />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />

                          <FormField
                            control={stageForm.control}
                            name="count_in_metrics"
                            render={({ field }) => (
                              <FormItem className="flex flex-row items-center justify-between rounded-lg border p-3">
                                <div className="space-y-0.5">
                                  <FormLabel className="text-sm flex items-center gap-2">
                                    <BarChart3 className="h-4 w-4 text-blue-500" />
                                    Incluir nas Métricas
                                  </FormLabel>
                                  <FormDescription className="text-xs">
                                    Deals neste estágio serão incluídos na métrica "Negócios em Andamento".
                                  </FormDescription>
                                </div>
                                <FormControl>
                                  <input
                                    type="checkbox"
                                    checked={field.value}
                                    onChange={field.onChange}
                                    className="h-4 w-4"
                                  />
                                </FormControl>
                              </FormItem>
                            )}
                          />

                          <div className="flex gap-2">
                            <Button type="submit" size="sm" disabled={submitting}>
                              <Save className="h-4 w-4 mr-1" />
                              Salvar
                            </Button>
                            <Button 
                              type="button" 
                              variant="outline" 
                              size="sm"
                              onClick={() => {
                                setNewStageForm(false);
                                stageForm.reset();
                              }}
                            >
                              <X className="h-4 w-4 mr-1" />
                              Cancelar
                            </Button>
                          </div>
                        </form>
                      </Form>
                    </CardContent>
                  </Card>
                )}

                {/* Stages List */}
                <div className="space-y-3">
                  {sortedStages.map((stage, index) => (
                    <Card key={stage.id} className="relative">
                      <CardContent className="p-4">
                        {editingStage?.id === stage.id ? (
                          <EditStageForm
                            stage={stage}
                            onSave={(updates) => handleUpdateStage(stage, updates)}
                            onCancel={() => setEditingStage(null)}
                            submitting={submitting}
                          />
                        ) : (
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              <div className="flex items-center gap-2 shrink-0">
                                <GripVertical className="h-4 w-4 text-muted-foreground" />
                                <Badge variant="outline" className="text-xs">
                                  {index + 1}
                                </Badge>
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 min-w-0">
                                  <h4 className="font-medium truncate">{stage.name}</h4>
                                  {stage.count_in_metrics ? (
                                    <Badge variant="secondary" className="text-xs shrink-0">
                                      <BarChart3 className="h-3 w-3 mr-1" />
                                      Métrica
                                    </Badge>
                                  ) : (
                                    <Badge variant="outline" className="text-xs text-muted-foreground shrink-0">
                                      Não conta
                                    </Badge>
                                  )}
                                </div>
                                <p className="text-xs text-muted-foreground">
                                  Posição {stage.position}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0 self-end sm:self-auto">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleMoveStage(stage, 'up')}
                                disabled={index === 0}
                              >
                                <ArrowUp className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleMoveStage(stage, 'down')}
                                disabled={index === sortedStages.length - 1}
                              >
                                <ArrowDown className="h-4 w-4" />
                              </Button>
                              <Separator orientation="vertical" className="h-6 mx-1" />
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setEditingStage(stage)}
                              >
                                <Edit className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleDeleteStage(stage)}
                                disabled={stages.length <= 1}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  ))}
                </div>

                {stages.length === 0 && (
                  <div className="text-center py-8">
                    <Target className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                    <h3 className="text-lg font-semibold mb-2 font-mono tracking-tight">// nenhum estagio</h3>
                    <p className="text-muted-foreground mb-4 font-mono text-xs">
                      &gt; adicione pelo menos um estagio para organizar seus deals
                    </p>
                    <Button onClick={() => setNewStageForm(true)}>
                      <Plus className="h-4 w-4 mr-2" />
                      criar primeiro estagio
                    </Button>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'advanced' && (
              <div className="space-y-6">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base flex items-center gap-2">
                      <AlertTriangle className="h-5 w-5 text-red-500" />
                      Zona de Perigo
                    </CardTitle>
                    <CardDescription>
                      Ações irreversíveis que afetam permanentemente este pipeline.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="border border-red-200 rounded-lg p-4 bg-red-50">
                      <div className="space-y-3">
                        <div>
                          <h4 className="font-semibold text-red-900">Excluir Pipeline</h4>
                          <p className="text-sm text-red-700">
                            Remove permanentemente este pipeline e todos os seus estágios. 
                            Esta ação não pode ser desfeita.
                          </p>
                        </div>
                        
                        <div className="space-y-2">
                          <p className="text-xs text-red-600">
                            <strong>Atenção:</strong> Não será possível excluir se:
                          </p>
                          <ul className="text-xs text-red-600 list-disc list-inside space-y-1">
                            <li>Houver deals ativos neste pipeline</li>
                            <li>Houver regras automáticas direcionando para este pipeline</li>
                            <li>For o pipeline padrão (defina outro como padrão primeiro)</li>
                          </ul>
                        </div>

                        <Button
                          variant="destructive"
                          onClick={() => pipeline && onDeletePipeline(pipeline)}
                          disabled={submitting}
                          className="w-full"
                        >
                          <Trash2 className="h-4 w-4 mr-2" />
                          {submitting ? 'Excluindo...' : 'Excluir Pipeline'}
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                <Alert>
                  <Info className="h-4 w-4" />
                  <AlertDescription>
                    <strong>Dica:</strong> Se você quiser reorganizar seus deals antes de excluir, 
                    vá para a página CRM e mova os deals para outro pipeline primeiro.
                  </AlertDescription>
                </Alert>
              </div>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    {/* ONDA0 CRM-01: AlertDialog de exclusão segura de estágio */}
    <AlertDialog open={!!stageToDelete} onOpenChange={(open) => { if (!open) setStageToDelete(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Excluir estágio "{stageToDelete?.name}"</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2">
              {loadingDealCount ? (
                <p>Verificando deals afetados...</p>
              ) : affectedDeals > 0 ? (
                <p>
                  <strong>{affectedDeals} deal(s)</strong> serão movidos para o estágio{' '}
                  <strong>
                    "{[...stages]
                      .filter(s => s.id !== stageToDelete?.id)
                      .sort((a, b) => a.position - b.position)[0]?.name}"
                  </strong>{' '}
                  antes da exclusão.
                </p>
              ) : (
                <p>Nenhum deal neste estágio. O estágio será excluído permanentemente.</p>
              )}
              <p className="text-destructive font-medium">Esta ação não pode ser desfeita.</p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={submitting}>Cancelar</AlertDialogCancel>
          <Button
            variant="destructive"
            onClick={confirmDeleteStage}
            disabled={submitting || loadingDealCount}
          >
            {submitting ? 'Excluindo...' : affectedDeals > 0 ? 'Excluir e mover deals' : 'Excluir estágio'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  );
}

// Component for editing stage inline
function EditStageForm({ 
  stage, 
  onSave, 
  onCancel, 
  submitting 
}: { 
  stage: Stage; 
  onSave: (updates: Partial<Stage>) => void; 
  onCancel: () => void; 
  submitting: boolean;
}) {
  const [name, setName] = useState(stage.name);
  const [countInMetrics, setCountInMetrics] = useState(stage.count_in_metrics ?? true);

  const handleSave = () => {
    if (name.trim()) {
      onSave({ 
        name: name.trim(),
        count_in_metrics: countInMetrics
      });
    }
  };

  return (
    <div className="space-y-3 p-3 border rounded-lg">
      <div className="flex items-center gap-2">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSave()}
          placeholder="Nome do estágio"
          className="flex-1"
        />
      </div>
      
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-blue-500" />
          <label className="text-sm font-medium">Incluir nas Métricas</label>
        </div>
        <input
          type="checkbox"
          checked={countInMetrics}
          onChange={(e) => setCountInMetrics(e.target.checked)}
          className="h-4 w-4"
        />
      </div>
      
      <div className="flex items-center gap-2 justify-end">
        <Button size="sm" onClick={handleSave} disabled={submitting}>
          <Save className="h-4 w-4 mr-1" />
          Salvar
        </Button>
        <Button size="sm" variant="outline" onClick={onCancel}>
          <X className="h-4 w-4 mr-1" />
          Cancelar
        </Button>
      </div>
    </div>
  );
}

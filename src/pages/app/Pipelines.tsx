/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Separator } from '@/components/ui/separator';
import { AppLayout } from '@/components/layout/AppLayout';
import { PipelineRuleCard } from '@/components/crm/PipelineRuleCard';
import { PipelineRuleForm } from '@/components/crm/PipelineRuleForm';
import { PipelineTestDialog } from '@/components/crm/PipelineTestDialog';
import { PipelineConfigDialog } from '@/components/crm/PipelineConfigDialog';
import { PipelineCreateDialog } from '@/components/crm/PipelineCreateDialog';
// import { DealForm } from '@/components/crm/DealForm'; // Not needed for this page
import { usePipelineRules, PipelineRule } from '@/hooks/usePipelineRules';
import { usePipelines } from '@/hooks/usePipelines';
import { useStages } from '@/hooks/useStages';
import { useConfirm } from '@/hooks/useConfirm';
import { useToast } from '@/hooks/use-toast';
import { 
  Plus, 
  Settings, 
  Zap, 
  Target, 
  Info, 
  Workflow,
  BarChart3
} from 'lucide-react';

export default function Pipelines() {
  const [selectedTab, setSelectedTab] = useState('rules');
  const { confirm, ConfirmDialog } = useConfirm();
  const { toast } = useToast();
  const [ruleFormOpen, setRuleFormOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<PipelineRule | null>(null);
  const [testDialogOpen, setTestDialogOpen] = useState(false);
  const [testingRule, setTestingRule] = useState<PipelineRule | null>(null);
  const [configDialogOpen, setConfigDialogOpen] = useState(false);
  const [configuringPipeline, setConfiguringPipeline] = useState<any>(null);
  const [showCreatePipeline, setShowCreatePipeline] = useState(false);
  
  const { rules, loading: rulesLoading, createRule, updateRule, deleteRule, toggleRuleActive, testRule } = usePipelineRules();
  const { pipelines, loading: pipelinesLoading, updatePipeline, deletePipeline, fetchPipelines } = usePipelines();
  const { stages: allStages, createStage, updateStage, deleteStage } = useStages();

  const handleCreateRule = () => {
    setEditingRule(null);
    setRuleFormOpen(true);
  };

  const handleEditRule = (rule: PipelineRule) => {
    setEditingRule(rule);
    setRuleFormOpen(true);
  };

  const handleSubmitRule = async (data: Parameters<typeof createRule>[0]) => {
    if (editingRule) {
      await updateRule(editingRule.id, data);
    } else {
      await createRule(data);
    }
  };

  const handleMoveRule = async (ruleId: string, direction: 'up' | 'down') => {
    // Operate on the same rendered list (activeRules sorted desc by priority)
    const activeRulesSorted = rules
      .filter(r => r.is_active)
      .sort((a, b) => b.priority - a.priority);

    const currentIndex = activeRulesSorted.findIndex(r => r.id === ruleId);
    if (currentIndex === -1) return;

    const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
    if (targetIndex < 0 || targetIndex >= activeRulesSorted.length) return;

    // Reorder array
    const reordered = [...activeRulesSorted];
    const [moved] = reordered.splice(currentIndex, 1);
    reordered.splice(targetIndex, 0, moved);

    // Assign sequential descending priorities: n, n-1, ..., 1 (guarantees uniqueness)
    const n = reordered.length;
    await Promise.all(
      reordered.map((rule, idx) => updateRule(rule.id, { priority: n - idx }))
    );
  };

  const handleTestRule = (rule: PipelineRule) => {
    setTestingRule(rule);
    setTestDialogOpen(true);
  };

  const handleRunTest = async (testData: any) => {
    if (!testingRule) return [];
    return await testRule(testingRule.id, testData);
  };

  const handleConfigurePipeline = (pipeline: any) => {
    setConfiguringPipeline(pipeline);
    setConfigDialogOpen(true);
  };

  const handlePipelineCreated = () => {
    fetchPipelines();
  };

  const handleDeletePipeline = async (pipeline: any) => {
    const confirmMessage = pipeline.is_default 
      ? `Tem certeza que deseja excluir o pipeline "${pipeline.name}"?\n\nEste é o pipeline padrão. Você precisará definir outro como padrão primeiro.`
      : `Tem certeza que deseja excluir o pipeline "${pipeline.name}"?\n\nTodos os estágios associados também serão removidos. Esta ação não pode ser desfeita.`;
    
    if (
      await confirm({
        title: "Excluir pipeline",
        description: confirmMessage,
        confirmText: "Excluir",
        destructive: true,
      })
    ) {
      try {
        await deletePipeline(pipeline.id);
        // Close config dialog if it was open for this pipeline
        if (configuringPipeline?.id === pipeline.id) {
          setConfigDialogOpen(false);
          setConfiguringPipeline(null);
        }
      } catch (error) {
        toast({
          title: "Erro ao excluir pipeline",
          description: error instanceof Error ? error.message : "Erro inesperado.",
          variant: "destructive",
        });
      }
    }
  };

  const activeRules = rules.filter(r => r.is_active);
  const inactiveRules = rules.filter(r => r.is_active === false);

  const breadcrumbs = [
    { title: 'CRM', href: '/app/crm' },
    { title: 'Pipelines e Regras' }
  ];

  return (
    <AppLayout title="Pipelines e Regras" breadcrumbs={breadcrumbs}>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 basis-full sm:basis-auto sm:flex-1">
            <h1 className="text-2xl font-semibold tracking-tight">Pipelines e Regras</h1>
            <p className="text-muted-foreground text-sm">
              Configure pipelines personalizados e regras automáticas para atribuição de leads
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <Button variant="outline" onClick={() => setSelectedTab('pipelines')} className="flex items-center gap-2">
              <Workflow className="h-4 w-4" />
              Novo pipeline
            </Button>
            <Button onClick={handleCreateRule} className="flex items-center gap-2">
              <Plus className="h-4 w-4" />
              Nova regra
            </Button>
          </div>
        </div>

        {/* Stats Cards */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <Card variant="hud">
            <CardContent className="p-4">
              <div className="flex items-center gap-2">
                <Workflow className="h-5 w-5 text-primary" />
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">pipelines</p>
                  <p className="text-2xl font-semibold font-mono tabular-nums">{pipelines.length}</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card variant="hud">
            <CardContent className="p-4">
              <div className="flex items-center gap-2">
                <Zap className="h-5 w-5 text-success" />
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Regras ativas</p>
                  <p className="text-2xl font-semibold font-mono tabular-nums">{activeRules.length}</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card variant="hud">
            <CardContent className="p-4">
              <div className="flex items-center gap-2">
                <Settings className="h-5 w-5 text-warning" />
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Regras inativas</p>
                  <p className="text-2xl font-semibold font-mono tabular-nums">{inactiveRules.length}</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card variant="hud">
            <CardContent className="p-4">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-5 w-5 text-info" />
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Estágios</p>
                  <p className="text-2xl font-semibold font-mono tabular-nums">{allStages.length}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Info Alert */}
        <Alert>
          <Info className="h-4 w-4" />
          <AlertDescription>
            <strong>Como funciona:</strong> Quando um cliente entra em contato, o sistema avalia as regras em ordem de prioridade 
            e cria automaticamente um deal no pipeline correspondente. Se nenhuma regra se aplicar, 
            o deal é criado no pipeline padrão.
          </AlertDescription>
        </Alert>

        {/* Main Content */}
        <Tabs value={selectedTab} onValueChange={setSelectedTab}>
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="rules" className="flex items-center gap-2">
              <Zap className="h-4 w-4" />
              Regras Automáticas
            </TabsTrigger>
            <TabsTrigger value="pipelines" className="flex items-center gap-2">
              <Workflow className="h-4 w-4" />
              Gerenciar Pipelines
            </TabsTrigger>
          </TabsList>

          <TabsContent value="rules" className="space-y-6">
            {/* Active Rules */}
            {activeRules.length > 0 && (
              <div>
                <div className="flex items-center gap-2 mb-4">
                  <h3 className="text-lg font-semibold tracking-tight">Regras ativas</h3>
                  <Badge variant="default">{activeRules.length}</Badge>
                </div>
                <div className="space-y-4">
                  {activeRules.map((rule, index) => (
                    <PipelineRuleCard
                      key={rule.id}
                      rule={rule}
                      onEdit={handleEditRule}
                      onDelete={deleteRule}
                      onToggleActive={toggleRuleActive}
                      onTest={handleTestRule}
                      onMoveUp={index > 0 ? () => handleMoveRule(rule.id, 'up') : undefined}
                      onMoveDown={index < activeRules.length - 1 ? () => handleMoveRule(rule.id, 'down') : undefined}
                      canMoveUp={index > 0}
                      canMoveDown={index < activeRules.length - 1}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Inactive Rules */}
            {inactiveRules.length > 0 && (
              <>
                <Separator />
                <div>
                  <div className="flex items-center gap-2 mb-4">
                    <h3 className="text-lg font-semibold text-muted-foreground tracking-tight">Regras inativas</h3>
                    <Badge variant="secondary">{inactiveRules.length}</Badge>
                  </div>
                  <div className="space-y-4">
                    {inactiveRules.map((rule) => (
                      <PipelineRuleCard
                        key={rule.id}
                        rule={rule}
                        onEdit={handleEditRule}
                        onDelete={deleteRule}
                        onToggleActive={toggleRuleActive}
                        onTest={handleTestRule}
                      />
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* Empty State */}
            {rules.length === 0 && !rulesLoading && (
              <Card>
                <CardContent className="text-center py-12">
                  <Zap className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                  <h3 className="text-lg font-semibold mb-2 font-mono tracking-tight">// Nenhuma regra configurada</h3>
                  <p className="text-muted-foreground mb-4 font-mono text-xs">
                    &gt; Crie sua primeira regra para automatizar atribuição de leads
                  </p>
                  <Button onClick={handleCreateRule}>
                    <Plus className="h-4 w-4 mr-2" />
                    Criar primeira regra
                  </Button>
                </CardContent>
              </Card>
            )}
          </TabsContent>

          <TabsContent value="pipelines" className="space-y-6">
            <Card variant="hud">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="tracking-tight">Pipelines disponíveis</CardTitle>
                    <CardDescription>
                      Gerencie seus pipelines de vendas. Cada pipeline pode ter múltiplos estágios.
                    </CardDescription>
                  </div>
                  <Button onClick={() => setShowCreatePipeline(true)}>
                    <Plus className="h-4 w-4 mr-2" />
                    Novo pipeline
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                {pipelinesLoading ? (
                  <div className="text-center py-8">
                    <p className="text-muted-foreground font-mono text-sm">{`// carregando pipelines...`}</p>
                  </div>
                ) : pipelines.length > 0 ? (
                  <div className="space-y-4">
                    {pipelines.map((pipeline) => {
                      const pipelineStages = allStages.filter(s => s.pipeline_id === pipeline.id);

                      return (
                        <Card variant="hud" key={pipeline.id}>
                          <CardContent className="p-4">
                            <div className="flex items-center justify-between">
                              <div>
                                <div className="flex items-center gap-2 mb-1">
                                  <h4 className="font-semibold tracking-tight">{pipeline.name}</h4>
                                  {pipeline.is_default && (
                                    <span className="badge-uppercase bg-primary/15 text-primary-accessible">Padrão</span>
                                  )}
                                </div>
                                <div className="flex items-center gap-4 text-sm text-muted-foreground">
                                  <span className="flex items-center gap-1 font-mono tabular-nums">
                                    <Target className="h-3 w-3" />
                                    {pipelineStages.length} estágios
                                  </span>
                                </div>
                              </div>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleConfigurePipeline(pipeline)}
                              >
                                <Settings className="h-4 w-4 mr-1" />
                                Configurar
                              </Button>
                            </div>

                            {pipelineStages.length > 0 && (
                              <div className="mt-3 pt-3 border-t border-border/60">
                                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground mb-2">Estágios:</p>
                                <div className="flex flex-wrap gap-2">
                                  {pipelineStages
                                    .sort((a, b) => a.position - b.position)
                                    .map((stage, index) => (
                                    <span key={stage.id} className="badge-uppercase bg-muted text-muted-foreground">
                                      <span className="font-mono">{String(index + 1).padStart(2, '0')}.</span>&nbsp;{stage.name}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}
                          </CardContent>
                        </Card>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-center py-8">
                    <Workflow className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                    <h3 className="text-lg font-semibold mb-2 tracking-tight">Nenhum pipeline encontrado</h3>
                    <p className="text-muted-foreground font-mono text-sm">{`// Configure seus pipelines para organizar seu processo de vendas.`}</p>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        {/* Rule Form Dialog */}
        <PipelineRuleForm
          open={ruleFormOpen}
          onOpenChange={setRuleFormOpen}
          rule={editingRule}
          onSubmit={handleSubmitRule}
        />

        {/* Rule Test Dialog */}
        <PipelineTestDialog
          open={testDialogOpen}
          onOpenChange={setTestDialogOpen}
          rule={testingRule}
          onTest={handleRunTest}
        />

        {/* Pipeline Config Dialog */}
        <PipelineConfigDialog
          open={configDialogOpen}
          onOpenChange={setConfigDialogOpen}
          pipeline={configuringPipeline}
          onUpdatePipeline={async (id, data) => { await updatePipeline(id, data); }}
          onDeletePipeline={handleDeletePipeline}
          onCreateStage={async (d) => { await createStage(d); }}
          onUpdateStage={async (id, u) => { await updateStage(id, u); }}
          onDeleteStage={async (id) => { await deleteStage(id); }}
        />

        {/* Pipeline Create Dialog */}
        <PipelineCreateDialog
          open={showCreatePipeline}
          onOpenChange={setShowCreatePipeline}
          onPipelineCreated={handlePipelineCreated}
        />
      </div>
      {ConfirmDialog}
    </AppLayout>
  );
}

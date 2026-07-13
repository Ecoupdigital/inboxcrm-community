/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { PipelineRuleCard } from '@/components/crm/PipelineRuleCard';
import { PipelineRuleForm } from '@/components/crm/PipelineRuleForm';
import { PipelineTestDialog } from '@/components/crm/PipelineTestDialog';
import { PipelineConfigDialog } from '@/components/crm/PipelineConfigDialog';
import { PipelineCreateDialog } from '@/components/crm/PipelineCreateDialog';
import { LeadCreationSettings } from '@/components/settings/LeadCreationSettings';
import { usePipelineRules, PipelineRule } from '@/hooks/usePipelineRules';
import { usePipelines } from '@/hooks/usePipelines';
import { useStages } from '@/hooks/useStages';
import { 
  Plus, 
  Settings, 
  Zap, 
  Target, 
  Workflow,
  BarChart3,
  Clock,
  Hash
} from 'lucide-react';

export function PipelineSettings() {
  const [selectedTab, setSelectedTab] = useState('rules');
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
    const currentIndex = rules.findIndex(r => r.id === ruleId);
    if (currentIndex === -1) return;

    const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
    if (targetIndex < 0 || targetIndex >= rules.length) return;

    const currentRule = rules[currentIndex];
    const targetRule = rules[targetIndex];

    // Swap priorities
    await Promise.all([
      updateRule(currentRule.id, { priority: targetRule.priority }),
      updateRule(targetRule.id, { priority: currentRule.priority })
    ]);
  };

  const handleTestRule = (rule: PipelineRule) => {
    setTestingRule(rule);
    setTestDialogOpen(true);
  };

  const handleConfigurePipeline = (pipeline: any) => {
    setConfiguringPipeline(pipeline);
    setConfigDialogOpen(true);
  };

  const handleCreatePipeline = () => {
    setShowCreatePipeline(true);
  };

  const handlePipelineCreated = () => {
    fetchPipelines();
    setShowCreatePipeline(false);
  };

  const activeRules = rules.filter(rule => rule.is_active);
  const inactiveRules = rules.filter(rule => !rule.is_active);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-semibold">Pipelines e Regras</h2>
        <p className="text-muted-foreground">
          Configure pipelines personalizados e regras automáticas para atribuição de leads
        </p>
      </div>

      {/* Lead Creation Settings */}
      <LeadCreationSettings />

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total de Regras</CardTitle>
            <Zap className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold">{rules.length}</div>
            <p className="text-xs text-muted-foreground">
              {activeRules.length} ativas
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Pipelines</CardTitle>
            <Workflow className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold">{pipelines.length}</div>
            <p className="text-xs text-muted-foreground">
              configurados
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Regras Ativas</CardTitle>
            <Target className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold">{activeRules.length}</div>
            <p className="text-xs text-muted-foreground">
              em execução
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Regras Inativas</CardTitle>
            <BarChart3 className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            {/* Fase 68-05 GESTAO-29: dado real (regras inativas), sem taxa hardcoded */}
            <div className="text-2xl font-semibold">{inactiveRules.length}</div>
            <p className="text-xs text-muted-foreground">
              {rules.length > 0
                ? `${Math.round((inactiveRules.length / rules.length) * 100)}% do total`
                : 'nenhuma regra configurada'}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Main Content */}
      <Tabs value={selectedTab} onValueChange={setSelectedTab} className="space-y-4">
        <div className="flex items-center justify-between">
          <TabsList>
            <TabsTrigger value="rules" className="flex items-center gap-2">
              <Zap className="h-4 w-4" />
              Regras de Automação
            </TabsTrigger>
            <TabsTrigger value="pipelines" className="flex items-center gap-2">
              <Workflow className="h-4 w-4" />
              Pipelines
            </TabsTrigger>
          </TabsList>

          <div className="flex gap-2">
            {selectedTab === 'pipelines' && (
              <Button variant="outline" onClick={handleCreatePipeline} className="flex items-center gap-2">
                <Workflow className="h-4 w-4" />
                Novo Pipeline
              </Button>
            )}
            {selectedTab === 'rules' && (
              <Button onClick={handleCreateRule} className="flex items-center gap-2">
                <Plus className="h-4 w-4" />
                Nova Regra
              </Button>
            )}
          </div>
        </div>

        <TabsContent value="rules" className="space-y-4">
          {rulesLoading ? (
            <Card>
              <CardContent className="p-6">
                <div className="text-center">Carregando regras...</div>
              </CardContent>
            </Card>
          ) : (
            <>
              {/* Active Rules */}
              {activeRules.length > 0 && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2">
                    <h3 className="text-lg font-semibold">Regras Ativas</h3>
                    <Badge variant="default">{activeRules.length}</Badge>
                  </div>
                  <div className="grid gap-4">
                    {activeRules.map((rule, index) => (
                      <PipelineRuleCard
                        key={rule.id}
                        rule={rule}
                        canMoveUp={index > 0}
                        canMoveDown={index < activeRules.length - 1}
                        onEdit={handleEditRule}
                        onDelete={deleteRule}
                        onToggleActive={toggleRuleActive}
                        onTest={handleTestRule}
                        onMoveUp={(id) => handleMoveRule(id, 'up')}
                        onMoveDown={(id) => handleMoveRule(id, 'down')}
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* Inactive Rules */}
              {inactiveRules.length > 0 && (
                <>
                  {activeRules.length > 0 && <Separator />}
                  <div className="space-y-4">
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-semibold text-muted-foreground">Regras Inativas</h3>
                      <Badge variant="secondary">{inactiveRules.length}</Badge>
                    </div>
                    <div className="grid gap-4">
                      {inactiveRules.map((rule) => (
                        <PipelineRuleCard
                          key={rule.id}
                          rule={rule}
                          canMoveUp={false}
                          canMoveDown={false}
                          onEdit={handleEditRule}
                          onDelete={deleteRule}
                          onToggleActive={toggleRuleActive}
                          onTest={handleTestRule}
                          onMoveUp={(id) => handleMoveRule(id, 'up')}
                        onMoveDown={(id) => handleMoveRule(id, 'down')}
                        />
                      ))}
                    </div>
                  </div>
                </>
              )}

              {/* Empty State */}
              {rules.length === 0 && (
                <Card>
                  <CardContent className="p-6">
                    <div className="text-center space-y-4">
                      <div className="mx-auto w-12 h-12 bg-muted rounded-lg flex items-center justify-center">
                        <Zap className="h-6 w-6 text-muted-foreground" />
                      </div>
                      <div>
                        <h3 className="text-lg font-semibold">Nenhuma regra configurada</h3>
                        <p className="text-muted-foreground">
                          Crie sua primeira regra de automação para começar a atribuir leads automaticamente.
                        </p>
                      </div>
                      <Button onClick={handleCreateRule} className="flex items-center gap-2">
                        <Plus className="h-4 w-4" />
                        Criar primeira regra
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              )}
            </>
          )}
        </TabsContent>

        <TabsContent value="pipelines" className="space-y-4">
          {pipelinesLoading ? (
            <Card>
              <CardContent className="p-6">
                <div className="text-center">Carregando pipelines...</div>
              </CardContent>
            </Card>
          ) : (
            <>
              {pipelines.length > 0 ? (
                <div className="grid gap-4">
                  {pipelines.map((pipeline) => (
                    <Card key={pipeline.id}>
                      <CardHeader>
                        <div className="flex items-center justify-between">
                          <div>
                            <CardTitle className="flex items-center gap-2">
                              <Workflow className="h-5 w-5" />
                              {pipeline.name}
                              {pipeline.is_default && (
                                <Badge variant="default">Padrão</Badge>
                              )}
                            </CardTitle>
                            <CardDescription>{(pipeline as { description?: string }).description}</CardDescription>
                          </div>
                          <div className="flex items-center gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleConfigurePipeline(pipeline)}
                            >
                              <Settings className="h-4 w-4" />
                              Configurar
                            </Button>
                            {!pipeline.is_default && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => deletePipeline(pipeline.id)}
                              >
                                Excluir
                              </Button>
                            )}
                          </div>
                        </div>
                      </CardHeader>
                      <CardContent>
                        <div className="flex items-center gap-4 text-sm text-muted-foreground">
                          <div className="flex items-center gap-1">
                            <Hash className="h-4 w-4" />
                            {allStages.filter(s => s.pipeline_id === pipeline.id).length} estágios
                          </div>
                          <div className="flex items-center gap-1">
                            <Clock className="h-4 w-4" />
                            Criado em {new Date(pipeline.created_at).toLocaleDateString('pt-BR')}
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              ) : (
                <Card>
                  <CardContent className="p-6">
                    <div className="text-center space-y-4">
                      <div className="mx-auto w-12 h-12 bg-muted rounded-lg flex items-center justify-center">
                        <Workflow className="h-6 w-6 text-muted-foreground" />
                      </div>
                      <div>
                        <h3 className="text-lg font-semibold">Nenhum pipeline configurado</h3>
                        <p className="text-muted-foreground">
                          Crie seu primeiro pipeline personalizado para organizar seus processos de vendas.
                        </p>
                      </div>
                      <Button onClick={handleCreatePipeline} className="flex items-center gap-2">
                        <Plus className="h-4 w-4" />
                        Criar primeiro pipeline
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              )}
            </>
          )}
        </TabsContent>
      </Tabs>

      {/* Dialogs */}
      <PipelineRuleForm
        open={ruleFormOpen}
        onOpenChange={setRuleFormOpen}
        rule={editingRule}
        onSubmit={handleSubmitRule}
      />

      <PipelineTestDialog
        open={testDialogOpen}
        onOpenChange={setTestDialogOpen}
        rule={testingRule}
        onTest={(testData) => testRule('', testData)}
      />

      <PipelineConfigDialog
        open={configDialogOpen}
        onOpenChange={setConfigDialogOpen}
        pipeline={configuringPipeline}
        onUpdatePipeline={async (id, data) => { await updatePipeline(id, data); }}
        onDeletePipeline={async (p) => { await deletePipeline(p.id); }}
        onCreateStage={async (d) => { await createStage(d); }}
        onUpdateStage={async (id, u) => { await updateStage(id, u); }}
        onDeleteStage={async (id) => { await deleteStage(id); }}
      />

      <PipelineCreateDialog
        open={showCreatePipeline}
        onOpenChange={setShowCreatePipeline}
        onPipelineCreated={handlePipelineCreated}
      />
    </div>
  );
}

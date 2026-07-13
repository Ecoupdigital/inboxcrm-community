/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Plus, MoreVertical, Trash2, Edit, Search, Filter, Download, ChevronDown, ChevronRight, FolderInput } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { AutomationCanvas } from '@/components/automations/AutomationCanvas';
import { AutomationSidebar } from '@/components/automations/AutomationSidebar';
import { AutomationHeader } from '@/components/automations/AutomationHeader';
import { AutomationNavigationControls } from '@/components/automations/AutomationNavigationControls';
import { CreateAutomationDialog } from '@/components/automations/dialogs/CreateAutomationDialog';
import { MoveToGroupDialog } from '@/components/automations/dialogs/MoveToGroupDialog';
import { AddElementDialog } from '@/components/automations/dialogs/AddElementDialog';
import { UnsavedChangesDialog } from '@/components/automations/dialogs/UnsavedChangesDialog';
import { TestNodeDialog } from '@/components/automations/dialogs/TestNodeDialog';
import { CreateTemplateDialog } from '@/components/automations/dialogs/CreateTemplateDialog';
import { NodeConfigPanel } from '@/components/automations/NodeConfigPanel';
import { AutomationValidationPanel } from '@/components/automations/AutomationValidationPanel';
import { validateAutomation } from '@/lib/automation/validator';
import { TestAutomationDialog } from '@/components/automations/TestAutomationDialog';
import { AutomationMetricsPanel } from '@/components/automations/AutomationMetricsPanel';
import { AutomationSettingsDialog } from '@/components/automations/AutomationSettingsDialog';
import { AutomationExecutionLogs } from '@/components/automations/AutomationExecutionLogs';
import { ManualTriggerDialog } from '@/components/automations/ManualTriggerDialog';
import { AutomationTestRunner } from '@/lib/automation/testRunner';
import type { TestExecutionResult } from '@/components/automations/TestAutomationDialog';
import type { AutomationSettingsFormData } from '@/components/automations/AutomationSettingsDialog';
import type { NodeTestResult, AutomationNode, AutomationEdge, Automation } from '@/types/automation';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAutomations } from '@/hooks/useAutomations';
import { useAutomationNodes } from '@/hooks/useAutomationNodes';
import { useAutomationDraft } from '@/hooks/useAutomationDraft';
import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { DraftPublishControls } from '@/components/automations/DraftPublishControls';
import { useAutomationHistory } from '@/hooks/useAutomationHistory';
import { useUndoableAction } from '@/hooks/useUndoableAction';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/hooks/use-toast';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { copyToClipboard, readFromClipboard, hasClipboardData } from '@/lib/automation/clipboard';
import { exportAutomation, validateImportData, prepareImportData, extractPipelineStageRefs, type AutomationExportData } from '@/lib/automation/importExport';
import { ImportMappingDialog } from '@/components/automations/ImportMappingDialog';
import { regenerateNodeSecrets } from '@/lib/automation/regenerateNodeSecrets';
import { getNodeByType } from '@/lib/automation/nodeTypes';
import type { NodeCatalogItem, NodeType } from '@/types/automation';
import { AppLayout } from '@/components/layout/AppLayout';
import { SidebarProvider, SidebarInset } from '@/components/ui/sidebar';
import { AppSidebar } from '@/components/layout/AppSidebar';
import { useIsMobile } from '@/hooks/use-mobile';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Blocks } from 'lucide-react';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  groupAutomations,
  distinctGroupNames,
  hasGroupColumn,
  normalizeGroupName,
  parseCollapsedGroups,
  serializeCollapsedGroups,
  UNGROUPED_KEY,
} from '@/lib/automation/groupAutomations';

export default function Automations() {
  const navigate = useNavigate();
  const { automationId } = useParams<{ automationId?: string }>();
  const { toast } = useToast();

  const {
    automations,
    loading: loadingAutomations,
    createAutomation,
    toggleAutomation,
    deleteAutomation,
    getAutomationWithDetails,
    updateAutomation,
  } = useAutomations();

  const { run: runUndoable } = useUndoableAction();

  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [automationToDelete, setAutomationToDelete] = useState<string | null>(null);
  // Fase 74-04: seleção múltipla + ações em lote na lista.
  const [selectedAutomationIds, setSelectedAutomationIds] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebouncedValue(searchQuery, 200);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  // Fase 107-05: grupos de automações na lista.
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;
  const groupsEnabled = useMemo(
    () => hasGroupColumn(automations as unknown as Array<Record<string, unknown>>),
    [automations]
  );
  const groupNames = useMemo(() => distinctGroupNames(automations), [automations]);
  const [groupFilter, setGroupFilter] = useState<string>('all'); // 'all' | UNGROUPED_KEY | nome do grupo
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [moveTarget, setMoveTarget] = useState<Automation | null>(null);

  // Carrega o colapso persistido por org.
  useEffect(() => {
    if (!orgId) return;
    setCollapsedGroups(parseCollapsedGroups(localStorage.getItem(`automation-groups-collapsed-${orgId}`)));
  }, [orgId]);

  const toggleGroupCollapsed = (key: string) => {
    const next = new Set(collapsedGroups);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    if (orgId) localStorage.setItem(`automation-groups-collapsed-${orgId}`, serializeCollapsedGroups(next));
    setCollapsedGroups(next);
  };

  // Guard: se o grupo filtrado deixou de existir (ex: automação movida), volta pra "Todos".
  useEffect(() => {
    if (groupFilter !== 'all' && groupFilter !== UNGROUPED_KEY && !groupNames.includes(groupFilter)) {
      setGroupFilter('all');
    }
  }, [groupNames, groupFilter]);

  const handleMoveToGroup = async (groupName: string | null) => {
    if (!moveTarget) return;
    await updateAutomation(moveTarget.id, { group_name: groupName });
    setMoveTarget(null);
  };

  // Buscar automação atual

  const handleDeleteClick = (automationId: string, e: React.MouseEvent) => {
    e.stopPropagation(); // Prevenir navegação ao clicar no card
    setAutomationToDelete(automationId);
    setDeleteDialogOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (automationToDelete) {
      await deleteAutomation(automationToDelete);
      setDeleteDialogOpen(false);
      setAutomationToDelete(null);
    }
  };

  // ---- Fase 74-04: ações em lote na lista ----
  const toggleSelectAutomation = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setSelectedAutomationIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const clearSelection = () => setSelectedAutomationIds(new Set());

  const handleBulkSetActive = async (active: boolean) => {
    const ids = Array.from(selectedAutomationIds);
    if (ids.length === 0) return;
    setBulkBusy(true);
    let done = 0;
    let skipped = 0;
    try {
      for (const id of ids) {
        const a = automations.find((x) => x.id === id);
        if (!a) continue;
        // Ativar em lote respeita o lint (não bloqueia desativação).
        if (active) {
          const v = validateAutomation(a, [], []);
          // Sem nodes/edges carregados aqui, só checamos os errors triviais (nome).
          // O lint completo por nó roda no editor; aqui evitamos ativar inválidas óbvias.
          if (!v.valid) { skipped++; continue; }
        }
        if (a.is_active !== active) await toggleAutomation(id, active);
        done++;
      }
      toast({
        title: active ? 'Automações ativadas' : 'Automações desativadas',
        description: `${done} ${active ? 'ativada(s)' : 'desativada(s)'}${skipped ? `, ${skipped} pulada(s) por validação` : ''}.`,
      });
      clearSelection();
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkDelete = () => {
    const ids = Array.from(selectedAutomationIds);
    if (ids.length === 0) return;
    clearSelection();
    runUndoable({
      message: `${ids.length} automação(ões) serão excluída(s)`,
      windowMs: 10000,
      commit: async () => {
        for (const id of ids) await deleteAutomation(id);
      },
    });
  };

  // Fase 107-04b: caminho ÚNICO de instalação (seed da galeria, meu template do banco,
  // JSON importado). createAutomation + prepareImportData + inserts preservando ids
  // (as edges referenciam esses ids; sem hack de posição). Automação nasce inativa (hook).
  const handleInstallFromExportData = async (
    data: AutomationExportData,
    opts?: { maps?: { pipelineMap: Record<string, string>; stageMap: Record<string, string> } },
  ) => {
    try {
      const automation = await createAutomation({
        name: data.automation.name,
        description: data.automation.description,
        trigger_type: data.automation.trigger_type as Automation['trigger_type'],
        trigger_config: data.automation.trigger_config,
      } as never);
      if (!automation) return;
      // prepareImportData regenera node/edge ids + webhook_id; mantemos os ids ao inserir
      // para as edges referenciarem corretamente (sem o hack de posição).
      const { nodes: tNodes, edges: tEdges, unmappedRefs } = prepareImportData(data, automation.id, opts?.maps);
      const { supabase: sb } = await import('@/integrations/supabase/client');
      for (const n of tNodes) {
        await sb.from('automation_nodes_crmecoup').insert({
          id: n.id, automation_id: automation.id, node_type: n.node_type,
          node_subtype: n.node_subtype, label: n.label, config: n.config,
          position_x: n.position_x, position_y: n.position_y,
        } as never);
      }
      for (const e of tEdges) {
        await sb.from('automation_edges_crmecoup').insert({
          id: e.id, automation_id: automation.id, source_node_id: e.source_node_id,
          target_node_id: e.target_node_id, source_handle: e.source_handle || null,
          target_handle: e.target_handle || null, condition_type: e.condition_type || 'default', label: e.label,
        });
      }
      toast({
        title: 'Automação criada',
        description: unmappedRefs.length > 0
          ? `${unmappedRefs.length} referência(s) de pipeline/estágio não mapeada(s).`
          : 'Revise e ative quando quiser.',
      });
      navigate(`/app/automations/${automation.id}`);
    } catch (error: any) {
      toast({ title: 'Erro ao instalar automação', description: error.message, variant: 'destructive' });
    }
  };

  // Fase 107-04b: exportar JSON direto do card (RPC get_automation_full_data + exportAutomation).
  const handleExportFromList = async (automation: Automation, e: React.MouseEvent) => {
    e.stopPropagation();
    const full = await getAutomationWithDetails(automation.id);
    if (!full) return; // toast de erro já emitido pelo hook
    const data = exportAutomation(full, (full.nodes ?? []) as AutomationNode[], (full.edges ?? []) as AutomationEdge[]);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${automation.name}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Filtrar automações
  const filteredAutomations = useMemo(() => {
    return automations.filter((automation) => {
      // Filtro de busca
      const matchesSearch =
        debouncedSearch === '' ||
        automation.name.toLowerCase().includes(debouncedSearch.toLowerCase()) ||
        automation.description?.toLowerCase().includes(debouncedSearch.toLowerCase());

      // Filtro de status
      const matchesStatus =
        statusFilter === 'all' ||
        (statusFilter === 'active' && automation.is_active) ||
        (statusFilter === 'inactive' && !automation.is_active);

      // Fase 107-05: filtro por grupo (só ativo quando a coluna existe).
      const matchesGroup = !groupsEnabled || groupFilter === 'all' ||
        (groupFilter === UNGROUPED_KEY ? !automation.group_name : automation.group_name === groupFilter);

      return matchesSearch && matchesStatus && matchesGroup;
    });
  }, [automations, debouncedSearch, statusFilter, groupsEnabled, groupFilter]);

  // Fase 107-05: seções agrupadas (flatList = sem coluna ou tudo "Sem grupo" -> grid único).
  const sections = useMemo(() => groupAutomations(filteredAutomations), [filteredAutomations]);
  // flatList deriva do estado da ORG (groupNames = todas as automações), não das seções
  // filtradas: senão uma busca que casa só itens sem grupo esconderia os headers mesmo
  // com a org tendo grupos (bug pego pelo smoke pós-deploy da Fase 107).
  const flatList = !groupsEnabled || groupNames.length === 0;

  // Se não há automação selecionada, mostrar lista
  if (!automationId) {
    return (
      <AppLayout title="Automações">
        <div className="flex flex-col gap-6">
          {/* Header */}
          <div className="flex items-center justify-between">
            <p className="text-muted-foreground">
              // Workflows visuais para automatizar seu CRM
            </p>
            <div className="flex items-center gap-2">
              <Button onClick={() => setShowCreateDialog(true)}>
                <Plus className="h-4 w-4 mr-2" />
                Nova automação
              </Button>
            </div>
          </div>

          {/* Filtros e Busca */}
          <div className="flex items-center gap-4">
            {/* Busca */}
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="> Buscar automações..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9"
              />
            </div>

            {/* Filtro de Status */}
            <div className="flex items-center gap-2">
              <Filter className="h-4 w-4 text-muted-foreground" />
              <div className="flex gap-1 border border-border/60 rounded">
                <Button
                  variant={statusFilter === 'all' ? 'default' : 'ghost'}
                  size="sm"
                  onClick={() => setStatusFilter('all')}
                  className="h-8"
                >
                  Todas
                </Button>
                <Button
                  variant={statusFilter === 'active' ? 'default' : 'ghost'}
                  size="sm"
                  onClick={() => setStatusFilter('active')}
                  className="h-8"
                >
                  Ativas
                </Button>
                <Button
                  variant={statusFilter === 'inactive' ? 'default' : 'ghost'}
                  size="sm"
                  onClick={() => setStatusFilter('inactive')}
                  className="h-8"
                >
                  Inativas
                </Button>
              </div>
            </div>

            {/* Fase 107-05: filtro rápido por grupo (só quando a coluna existe e há grupos) */}
            {groupsEnabled && groupNames.length > 0 && (
              <Select value={groupFilter} onValueChange={setGroupFilter}>
                <SelectTrigger className="h-8 w-[180px]" aria-label="Filtrar por grupo">
                  <SelectValue placeholder="Grupo" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos os grupos</SelectItem>
                  {groupNames.map((g) => (
                    <SelectItem key={g} value={g}>
                      {g}
                    </SelectItem>
                  ))}
                  <SelectItem value={UNGROUPED_KEY}>Sem grupo</SelectItem>
                </SelectContent>
              </Select>
            )}

            {/* Contador de resultados */}
            <div className="text-xs text-muted-foreground font-mono tabular-nums">
              {filteredAutomations.length} / {automations.length}
            </div>
          </div>

          {/* Lista de Automações */}
          <div>
          {loadingAutomations ? (
            <div className="text-center py-12">
              <p className="text-muted-foreground font-mono">// Carregando automações...</p>
            </div>
          ) : automations.length === 0 ? (
            <div className="text-center py-12">
              <div className="mx-auto max-w-md">
                <h3 className="text-lg font-semibold mb-2 tracking-tight">Nenhuma automação criada</h3>
                <p className="text-muted-foreground mb-6">
                  Crie sua primeira automação para começar a automatizar processos do seu CRM.
                </p>
                <Button onClick={() => setShowCreateDialog(true)}>
                  <Plus className="h-4 w-4 mr-2" />
                  Criar primeira automação
                </Button>
              </div>
            </div>
          ) : filteredAutomations.length === 0 ? (
            <div className="text-center py-12">
              <div className="mx-auto max-w-md">
                <h3 className="text-lg font-semibold mb-2 tracking-tight">Nenhuma automação encontrada</h3>
                <p className="text-muted-foreground mb-6">
                  {searchQuery || statusFilter !== 'all' || groupFilter !== 'all'
                    ? 'Tente ajustar os filtros de busca.'
                    : 'Crie sua primeira automação para começar a automatizar processos do seu CRM.'}
                </p>
                {(!searchQuery && statusFilter === 'all' && groupFilter === 'all') && (
                  <Button onClick={() => setShowCreateDialog(true)}>
                    <Plus className="h-4 w-4 mr-2" />
                    Criar primeira automação
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <>
            {/* Fase 74-04: barra de ações em lote */}
            {selectedAutomationIds.size > 0 && (
              <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 p-3">
                <span className="text-sm font-medium">
                  {selectedAutomationIds.size} selecionada(s)
                </span>
                <div className="flex-1" />
                <Button variant="outline" size="sm" disabled={bulkBusy} onClick={() => handleBulkSetActive(true)}>
                  Ativar
                </Button>
                <Button variant="outline" size="sm" disabled={bulkBusy} onClick={() => handleBulkSetActive(false)}>
                  Desativar
                </Button>
                <Button variant="destructive" size="sm" disabled={bulkBusy} onClick={handleBulkDelete}>
                  <Trash2 className="h-4 w-4 mr-2" /> Excluir
                </Button>
                <Button variant="ghost" size="sm" onClick={clearSelection}>
                  Limpar
                </Button>
              </div>
            )}
            <div className="flex flex-col gap-2">
            {sections.map((section) => (
              <div key={section.key}>
                {!flatList && (
                  <button
                    type="button"
                    data-testid="automation-group-header"
                    aria-expanded={!collapsedGroups.has(section.key)}
                    onClick={() => toggleGroupCollapsed(section.key)}
                    className="flex w-full items-center gap-2 py-2 text-left"
                  >
                    {collapsedGroups.has(section.key) ? (
                      <ChevronRight className="h-4 w-4 text-muted-foreground" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-muted-foreground" />
                    )}
                    <span className="font-semibold tracking-tight">{section.name ?? 'Sem grupo'}</span>
                    <span className="text-xs text-muted-foreground font-mono tabular-nums">{section.items.length}</span>
                  </button>
                )}
                {(flatList || !collapsedGroups.has(section.key)) && (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {section.items.map((automation) => (
                      <div
                        key={automation.id}
                        className="card-hud p-4 cursor-pointer relative"
                        onClick={() => navigate(`/app/automations/${automation.id}`)}
                      >
                        <div className="flex items-start justify-between mb-3">
                          <div className="flex items-start gap-2 flex-1 pr-2">
                            <div onClick={(e) => e.stopPropagation()} className="pt-0.5">
                              <Checkbox
                                checked={selectedAutomationIds.has(automation.id)}
                                onCheckedChange={() => toggleSelectAutomation(automation.id)}
                                aria-label={`Selecionar ${automation.name}`}
                              />
                            </div>
                            <div className="flex-1">
                            <h3 className="font-semibold tracking-tight">{automation.name}</h3>
                            {automation.description && (
                              <p className="text-sm text-muted-foreground line-clamp-2">
                                {automation.description}
                              </p>
                            )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span
                              className={`badge-uppercase ${
                                automation.is_active
                                  ? 'bg-success/15 text-success border border-success/30'
                                  : 'bg-muted/60 text-muted-foreground border border-border/60'
                              }`}
                            >
                              {automation.is_active ? 'Ativa' : 'Inativa'}
                            </span>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                                <Button variant="ghost" size="sm" className="h-8 w-8 p-0" aria-label="Opções da automação">
                                  <MoreVertical className="h-4 w-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem onClick={(e) => {
                                  e.stopPropagation();
                                  navigate(`/app/automations/${automation.id}`);
                                }}>
                                  <Edit className="mr-2 h-4 w-4" />
                                  Editar
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={(e) => handleExportFromList(automation, e)}>
                                  <Download className="mr-2 h-4 w-4" />
                                  Exportar JSON
                                </DropdownMenuItem>
                                {groupsEnabled && (
                                  <DropdownMenuItem onClick={(e) => { e.stopPropagation(); setMoveTarget(automation); }}>
                                    <FolderInput className="mr-2 h-4 w-4" />
                                    Mover para grupo...
                                  </DropdownMenuItem>
                                )}
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  className="text-destructive"
                                  onClick={(e) => handleDeleteClick(automation.id, e)}
                                >
                                  <Trash2 className="mr-2 h-4 w-4" />
                                  Excluir
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </div>

                        <div className="space-y-1 text-xs font-mono tabular-nums">
                          <div className="flex justify-between">
                            <span className="text-muted-foreground">execuções</span>
                            <span className="text-foreground">{automation.execution_count || 0}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-muted-foreground">taxa de sucesso</span>
                            <span className="text-foreground">
                              {automation.execution_count > 0
                                ? Math.round(
                                    ((automation.success_count || 0) / automation.execution_count) * 100
                                  )
                                : 0}
                              %
                            </span>
                          </div>
                          {automation.last_run_at && (
                            <div className="flex justify-between">
                              <span className="text-muted-foreground">última execução</span>
                              <span className="text-foreground">
                                {new Date(automation.last_run_at).toLocaleDateString('pt-BR')}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
            </div>
            </>
          )}
          </div>

          {/* Dialog de Criação */}
          <CreateAutomationDialog
            open={showCreateDialog}
            onOpenChange={setShowCreateDialog}
            onCreate={async (data) => {
              const automation = await createAutomation(data);
              if (automation) {
                // Criar node de trigger automaticamente no canvas
                const triggerCatalog = getNodeByType('trigger', data.trigger_type);
                if (triggerCatalog) {
                  const { supabase: supabaseClient } = await import('@/integrations/supabase/client');
                  await supabaseClient.from('automation_nodes_crmecoup').insert({
                    automation_id: automation.id,
                    node_type: 'trigger',
                    node_subtype: data.trigger_type,
                    label: triggerCatalog.label,
                    config: triggerCatalog.defaultConfig || {},
                    position_x: 250,
                    position_y: 50,
                  });
                }
                // Redirecionar para o editor
                navigate(`/app/automations/${automation.id}`);
              }
            }}
            onInstallExport={handleInstallFromExportData}
          />

          {/* Fase 107-05: mover automação de grupo */}
          <MoveToGroupDialog
            open={!!moveTarget}
            onOpenChange={(open) => { if (!open) setMoveTarget(null); }}
            automation={moveTarget}
            existingGroups={groupNames}
            onMove={handleMoveToGroup}
          />

          {/* Dialog de Confirmação de Exclusão */}
          <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Excluir Automação</AlertDialogTitle>
                <AlertDialogDescription>
                  Tem certeza que deseja excluir esta automação? Esta ação não pode ser desfeita.
                  Todos os nós, conexões e histórico de execução serão removidos permanentemente.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction
                  onClick={handleConfirmDelete}
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                >
                  Excluir
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </AppLayout>
    );
  }

  // Editor de Automação (com canvas)
  return <AutomationEditor automationId={automationId} />;
}

// Componente separado para o editor
function AutomationEditor({ automationId }: { automationId: string }) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { automations, updateAutomation, duplicateAutomation, toggleAutomation, deleteAutomation, executeAutomation } = useAutomations();

  // Fase 107-05b: campo grupo no dialog (gated por feature-detect da coluna)
  const groupsEnabled = useMemo(() => hasGroupColumn(automations as unknown as Array<Record<string, unknown>>), [automations]);
  const groupNames = useMemo(() => distinctGroupNames(automations), [automations]);

  // Fase 77: draft/publish (gated pela flag automation_draft_publish, default OFF).
  // draftMode só é true com a flag ON E rascunho aberto → o canvas passa a ler/gravar nas
  // tabelas espelho draft. Sem flag, draftMode=false sempre = comportamento idêntico ao atual.
  const draftFlag = useFeatureFlag('automation_draft_publish');
  const draftHook = useAutomationDraft(automationId, draftFlag);
  const draftMode = draftFlag && draftHook.hasDraft;

  // Hook compartilhado entre o editor e o canvas
  const nodesHook = useAutomationNodes(automationId, { draft: draftMode });
  const { createNode, fetchNodesAndEdges, nodes, edges, updateNode, deleteNode, createEdge, applyState } = nodesHook;

  // Recarrega o canvas quando o modo (draft vs ativo) muda — fonte de dados diferente.
  useEffect(() => {
    fetchNodesAndEdges();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftMode]);

  // Fase 74-05: estado do diálogo de mapeamento de import (pipeline/stage de outra org).
  const [importMappingOpen, setImportMappingOpen] = useState(false);
  const [importPending, setImportPending] = useState<{ data: AutomationExportData; pipelineIds: string[]; stageIds: string[] } | null>(null);

  // Fase 74-05: executa o import (com ou sem mapas de pipeline/stage). Refs não mapeadas
  // voltam em unmappedRefs e são avisadas ao usuário.
  const doImport = async (
    data: AutomationExportData,
    maps?: { pipelineMap: Record<string, string>; stageMap: Record<string, string> },
  ) => {
    try {
      const { nodes: importedNodes, edges: importedEdges, unmappedRefs } = prepareImportData(
        data, automationId, maps,
      );
      // Fase 107-04: preservar o id regenerado pelo prepareImportData. As edges abaixo
      // referenciam ESTES ids; o matching antigo por node_type/posição descartava todas.
      for (const node of importedNodes) {
        const created = await createNode({
          id: node.id,
          automation_id: automationId,
          node_type: node.node_type,
          node_subtype: node.node_subtype,
          label: node.label,
          // prepareImportData já regenerou segredos (webhook_id); a segunda passada de
          // regenerateNodeSecrets que existia aqui gerava um id DIFERENTE do preparado.
          config: node.config,
          position_x: node.position_x,
          position_y: node.position_y,
        });
        if (!created) throw new Error('Falha ao inserir nó importado');
      }
      for (const edge of importedEdges) {
        await createEdge({
          automation_id: automationId,
          source_node_id: edge.source_node_id,
          target_node_id: edge.target_node_id,
          source_handle: edge.source_handle || undefined,
          target_handle: edge.target_handle || undefined,
          condition_type: edge.condition_type || 'default',
          label: edge.label,
        });
      }
      await fetchNodesAndEdges();
      toast({
        title: 'Importado',
        description: unmappedRefs.length > 0
          ? `${importedNodes.length} nó(s) e ${importedEdges.length} conexão(ões) importados. ${unmappedRefs.length} referência(s) de pipeline/estágio não mapeada(s).`
          : `${importedNodes.length} nó(s) e ${importedEdges.length} conexão(ões) importados.`,
        variant: unmappedRefs.length > 0 ? 'destructive' : undefined,
      });
    } catch (error: any) {
      toast({ title: 'Erro ao importar', description: error.message, variant: 'destructive' });
    }
  };

  // Lê um arquivo .json de automação; se referencia pipeline/stage de outra org, abre o
  // diálogo de mapeamento; senão importa direto.
  const handleImportFile = async (data: AutomationExportData) => {
    const { pipelineIds, stageIds } = extractPipelineStageRefs(data);
    if (pipelineIds.length > 0 || stageIds.length > 0) {
      setImportPending({ data, pipelineIds, stageIds });
      setImportMappingOpen(true);
    } else {
      await doImport(data);
    }
  };

  // Hook de histórico para undo/redo
  const history = useAutomationHistory(nodes, edges);
  const previousAutomationIdRef = useRef<string | undefined>(automationId);
  const hasInitializedHistoryRef = useRef(false);

  // Resetar histórico apenas quando mudar de automação (não quando nodes/edges mudarem)
  useEffect(() => {
    if (previousAutomationIdRef.current !== automationId && automationId) {
      // Resetar histórico quando mudar de automação
      history.reset(nodes, edges);
      previousAutomationIdRef.current = automationId;
      hasInitializedHistoryRef.current = false;
    } else if (!hasInitializedHistoryRef.current && nodes.length >= 0 && automationId) {
      // Inicializar histórico apenas uma vez quando carregar a automação
      history.reset(nodes, edges);
      hasInitializedHistoryRef.current = true;
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [automationId]); // Remover nodes e edges das dependências para evitar resets desnecessários

  // Limpar viewport salvo quando mudar de automação
  useEffect(() => {
    if (typeof window !== 'undefined') {
      // Carregar viewport salvo para a nova automação
      const saved = localStorage.getItem(`automation-viewport-${automationId}`);
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          // Ignora zoom salvo > 1: reabrir muito ampliado confunde. Sem viewport salvo,
          // o React Flow faz fitView (cap maxZoom:1) no timing certo dos nós.
          setSavedViewport(parsed && parsed.zoom <= 1 ? parsed : null);
        } catch {
          setSavedViewport(null);
        }
      } else {
        setSavedViewport(null);
      }
    }
  }, [automationId]);

  // Hook de templates

  const isMobile = useIsMobile();
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Fase 74-03: aba controlada para o botão Histórico abrir os logs.
  const [activeTab, setActiveTab] = useState('canvas');
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [initialNodeCreated, setInitialNodeCreated] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [testDialogOpen, setTestDialogOpen] = useState(false);
  const [manualTriggerDialogOpen, setManualTriggerDialogOpen] = useState(false);
  const [settingsDialogOpen, setSettingsDialogOpen] = useState(false);
  const [reactFlowInstance, setReactFlowInstance] = useState<any>(null);
  const [currentZoom, setCurrentZoom] = useState(1);
  // Carregar viewport salvo do localStorage ao montar
  const [savedViewport, setSavedViewport] = useState<{ x: number; y: number; zoom: number } | null>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem(`automation-viewport-${automationId}`);
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          // Ignora zoom salvo > 1 (ver comentário no efeito de troca de automação).
          return parsed && parsed.zoom <= 1 ? parsed : null;
        } catch {
          return null;
        }
      }
    }
    return null;
  });
  const [selectedNodeIds, setSelectedNodeIds] = useState<Set<string>>(new Set());
  const [, setClipboardNodes] = useState<AutomationNode[]>([]);
  const [addElementDialogOpen, setAddElementDialogOpen] = useState(false);
  const [selectedNodeForAddElement, setSelectedNodeForAddElement] = useState<{ nodeId: string; nodeType: NodeType } | null>(null);
  const [testNodeDialogOpen, setTestNodeDialogOpen] = useState(false);
  const [selectedNodeForTest, setSelectedNodeForTest] = useState<AutomationNode | null>(null);
  const [unsavedChangesDialogOpen, setUnsavedChangesDialogOpen] = useState(false);
  const [pendingNavigation, setPendingNavigation] = useState<string | null>(null);
  const [createTemplateDialogOpen, setCreateTemplateDialogOpen] = useState(false);
  const [validationPanelOpen, setValidationPanelOpen] = useState(false);
  const [pendingConnection, setPendingConnection] = useState<{
    sourceNodeId: string;
    sourceHandle: string | null;
    position: { x: number; y: number };
  } | null>(null);

  const currentAutomation = automations.find((a) => a.id === automationId);
  const selectedNode = selectedNodeId ? nodes.find((n) => n.id === selectedNodeId) || null : null;
  // Subtypes dos gatilhos da automação — o picker de campos das condições usa pra
  // listar só os campos que existem no contexto do gatilho.
  const triggerSubtypes = useMemo(
    () => nodes.filter((n) => n.node_type === 'trigger').map((n) => n.node_subtype),
    [nodes]
  );
  // Fase 84-02: variáveis do payload registradas no trigger webhook (se houver) —
  // alimentam a categoria "Webhook" do VariablePicker nos forms de ação.
  const webhookVariables = useMemo(() => {
    const webhookTrigger = nodes.find(
      (n) => n.node_type === 'trigger' && n.node_subtype === 'webhook'
    );
    const vars = (webhookTrigger?.config as Record<string, any> | undefined)?.payload_variables;
    return Array.isArray(vars) ? vars : undefined;
  }, [nodes]);

  // Criar nó trigger inicial automaticamente
  useEffect(() => {
    const createInitialTriggerNode = async () => {
      if (!currentAutomation || initialNodeCreated || nodes.length > 0) return;

      // Buscar o tipo de nó correto baseado no trigger_type
      const catalogItem = getNodeByType('trigger', currentAutomation.trigger_type);

      if (!catalogItem) {
        console.error('Trigger type not found:', currentAutomation.trigger_type);
        return;
      }

      // Monta config inicial. Para webhook trigger, gera UUID nativo se ainda não existir
      // e sincroniza em automations.trigger_config para que a SQL function
      // trigger_automation_webhook (busca em automations.trigger_config->>webhook_id)
      // e a edge function automation-webhook (busca em automation_nodes.config->>webhook_id)
      // convirjam no mesmo UUID.
      let initialConfig: Record<string, any> =
        currentAutomation.trigger_config || catalogItem.defaultConfig || {};
      if (currentAutomation.trigger_type === 'webhook' && !initialConfig.webhook_id) {
        initialConfig = {
          ...initialConfig,
          webhook_id: crypto.randomUUID(),
        };
        // Persistir em automations.trigger_config para que a RPC encontre
        await updateAutomation(currentAutomation.id, {
          trigger_config: initialConfig,
        });
      }

      // Criar nó trigger no centro do canvas
      const triggerNode = await createNode({
        automation_id: automationId,
        node_type: 'trigger',
        node_subtype: currentAutomation.trigger_type,
        label: catalogItem.label,
        config: initialConfig,
        position_x: 250,
        position_y: 100,
      });

      if (triggerNode) {
        setInitialNodeCreated(true);

        // Recarregar nós para atualizar o canvas
        await fetchNodesAndEdges();

        toast({
          title: 'Nó inicial criado',
          description: `O gatilho "${catalogItem.label}" foi adicionado ao canvas.`,
        });
      }
    };

    // Aguardar um pouco para o hook carregar os nós existentes
    const timer = setTimeout(createInitialTriggerNode, 500);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentAutomation, automationId, createNode, fetchNodesAndEdges, nodes.length, initialNodeCreated, toast]);

  // Carregar nós ao montar
  useEffect(() => {
    fetchNodesAndEdges();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [automationId]);

  const handleAddNode = useCallback(
    async (catalogItem: NodeCatalogItem) => {
      if (!automationId) return;

      // Posição aleatória próxima ao centro
      const randomX = 200 + Math.random() * 300;
      const randomY = 200 + Math.random() * 200;

      // Para webhook trigger, injeta UUID nativo na config e propaga para
      // automations.trigger_config (ambos locais precisam do mesmo UUID: um é
      // usado pela RPC trigger_automation_webhook, outro pelo edge function).
      let nodeConfig: Record<string, any> = catalogItem.defaultConfig || {};
      if (catalogItem.type === 'trigger' && catalogItem.subtype === 'webhook') {
        nodeConfig = { ...nodeConfig, webhook_id: crypto.randomUUID() };
        await updateAutomation(automationId, {
          trigger_config: nodeConfig,
        });
      }

      const newNode = await createNode({
        automation_id: automationId,
        node_type: catalogItem.type,
        node_subtype: catalogItem.subtype,
        label: catalogItem.label,
        config: nodeConfig,
        position_x: randomX,
        position_y: randomY,
      });

      if (newNode) {
        // Recarregar nodes para garantir sincronização
        const { nodes: updatedNodes, edges: updatedEdges } = await fetchNodesAndEdges();
        
        // Salvar estado no histórico após adicionar node
        if (updatedNodes && updatedEdges) {
          history.saveState(updatedNodes as unknown as AutomationNode[], updatedEdges as unknown as AutomationEdge[]);
        }
        
        toast({
          title: 'Nó adicionado',
          description: `"${catalogItem.label}" foi adicionado ao canvas.`,
        });
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [automationId, createNode, toast, history, nodesHook, updateAutomation, fetchNodesAndEdges]
  );

  const handleSave = async () => {
    if (!currentAutomation) return;

    await updateAutomation(currentAutomation.id, {
      // Salvar dados do canvas se necessário
    });

    setHasUnsavedChanges(false);
    toast({
      title: 'Salvo',
      description: 'Automação salva com sucesso.',
    });
  };

  // Interceptar navegação quando há alterações não salvas
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges) {
        e.preventDefault();
        e.returnValue = '';
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [hasUnsavedChanges]);

  // Handler para botão de voltar
  const handleBackClick = useCallback(() => {
    if (hasUnsavedChanges) {
      setPendingNavigation('/app/automations');
      setUnsavedChangesDialogOpen(true);
    } else {
      navigate('/app/automations');
    }
  }, [hasUnsavedChanges, navigate]);

  const handleSaveAndExit = async () => {
    await handleSave();
    setUnsavedChangesDialogOpen(false);
    if (pendingNavigation) {
      navigate(pendingNavigation);
      setPendingNavigation(null);
    } else {
      navigate('/app/automations');
    }
  };

  const handleExitWithoutSaving = () => {
    setHasUnsavedChanges(false);
    setUnsavedChangesDialogOpen(false);
    if (pendingNavigation) {
      navigate(pendingNavigation);
      setPendingNavigation(null);
    } else {
      navigate('/app/automations');
    }
  };

  const handleToggleActive = async () => {
    if (!currentAutomation) return;

    // Validar antes de ativar
    if (!currentAutomation.is_active) {
      const validation = validateAutomation(currentAutomation, nodes, edges);
      
      if (!validation.valid) {
        // Mostrar painel de validação com erros
        setValidationPanelOpen(true);
        toast({
          title: 'Não é possível ativar',
          description: 'A automação tem erros que precisam ser corrigidos antes de ativar.',
          variant: 'destructive',
        });
        return;
      }

      // Se há avisos, mostrar mas permitir ativar
      if (validation.warnings.length > 0) {
        setValidationPanelOpen(true);
        toast({
          title: 'Avisos encontrados',
          description: 'A automação tem avisos. Revise antes de continuar.',
          variant: 'default',
        });
        // Continuar com a ativação mesmo com avisos
      }
    }

    await toggleAutomation(currentAutomation.id, !currentAutomation.is_active);
  };

  const handleNodeClick = useCallback((nodeId: string) => {
    setSelectedNodeId(nodeId);
  }, []);

  const handleTestNode = useCallback((nodeId: string) => {
    const node = nodes.find(n => n.id === nodeId);
    if (node) {
      setSelectedNodeForTest(node);
      setTestNodeDialogOpen(true);
    }
  }, [nodes]);

  const handleRunNodeTest = useCallback(async (
    nodeId: string,
    inputData: Record<string, any>
  ): Promise<NodeTestResult> => {
    const { edges } = nodesHook;
    
    // Criar runner com contexto de entrada
    const runner = new AutomationTestRunner(nodes, edges, inputData);
    
    // Executar apenas o node selecionado
    const result = await runner.executeSingleNode(nodeId, inputData);
    
    return result;
  }, [nodes, nodesHook]);

  const handleAddElement = useCallback((nodeId: string, _elementType: string, _elementSubtype: string, _defaultConfig?: Record<string, any>) => {
    // Abrir diálogo para selecionar tipo de elemento
    const node = nodes.find(n => n.id === nodeId);
    if (node) {
      setSelectedNodeForAddElement({ nodeId, nodeType: node.node_type as NodeType });
      setAddElementDialogOpen(true);
    }
  }, [nodes]);

  const handleConfirmAddElement = useCallback(async (elementType: NodeType, elementSubtype: string, defaultConfig?: Record<string, any>) => {
    if (!selectedNodeForAddElement || !reactFlowInstance) return;

    const sourceNode = nodes.find(n => n.id === selectedNodeForAddElement.nodeId);
    if (!sourceNode) return;

    // Obter o catálogo do elemento para pegar label e outras informações
    const catalogItem = getNodeByType(elementType, elementSubtype);
    if (!catalogItem) {
      toast({
        title: 'Erro',
        description: 'Tipo de elemento não encontrado.',
        variant: 'destructive',
      });
      return;
    }

    // Usar posição da conexão se disponível, senão calcular abaixo do nó atual
    const newNodePosition = pendingConnection
      ? pendingConnection.position
      : {
          x: sourceNode.position_x,
          y: sourceNode.position_y + 200, // 200px abaixo
        };

    // Criar novo nó no canvas
    const newNode = await createNode({
      automation_id: automationId,
      node_type: elementType,
      node_subtype: elementSubtype,
      label: catalogItem.label,
      config: defaultConfig || catalogItem.defaultConfig || {},
      position_x: newNodePosition.x,
      position_y: newNodePosition.y,
    });

    if (newNode) {
      // Criar conexão automática entre o nó atual e o novo nó
      // Verificar se o nó atual pode ter conexões de saída
      const canHaveOutput = sourceNode.node_type !== 'utility' || sourceNode.node_subtype !== 'stop';
      
      if (canHaveOutput) {
        // Aguardar um pouco para garantir que o nó foi persistido
        await new Promise(resolve => setTimeout(resolve, 200));
        
        try {
          // Usar sourceHandle da conexão se disponível, senão usar null para handle padrão
          const sourceHandle = pendingConnection?.sourceHandle || null;

          console.log('🔗 Criando edge:', {
            source_node_id: sourceNode.id,
            target_node_id: newNode.id,
            source_handle: sourceHandle ?? undefined,
          });

          // Criar a conexão usando createEdge diretamente do hook
          const edge = await createEdge({
            automation_id: automationId,
            source_node_id: sourceNode.id,
            target_node_id: newNode.id,
            source_handle: sourceHandle ?? undefined,
            target_handle: undefined, // Handle padrão (sem ID específico)
            condition_type: 'default',
          });

          console.log('✅ Edge criada:', edge);

          if (edge) {
            // Recarregar edges para garantir sincronização
            await nodesHook.fetchNodesAndEdges();
          } else {
            // Tentar criar novamente após recarregar
            await nodesHook.fetchNodesAndEdges();
            const retryEdge = await createEdge({
              automation_id: automationId,
              source_node_id: sourceNode.id,
              target_node_id: newNode.id,
              source_handle: undefined, // Sempre usar null para handles padrão
              target_handle: undefined, // Sempre usar null para handles padrão
              condition_type: 'default',
            });
            if (retryEdge) {
              await nodesHook.fetchNodesAndEdges();
            } else {
              toast({
                title: 'Aviso',
                description: 'Elemento criado, mas houve problema ao criar a conexão. Você pode conectar manualmente.',
                variant: 'default',
              });
            }
          }
        } catch (error: any) {
          console.error('Erro ao criar conexão:', error);
          toast({
            title: 'Erro',
            description: `Erro ao criar conexão: ${error.message}`,
            variant: 'destructive',
          });
        }
      }

      // Recarregar nós e edges para garantir que tudo está sincronizado
      const { nodes: updatedNodes, edges: updatedEdges } = await nodesHook.fetchNodesAndEdges();
      
      // Salvar estado no histórico após mudança significativa
      if (updatedNodes && updatedEdges) {
        history.saveState(updatedNodes as unknown as AutomationNode[], updatedEdges as unknown as AutomationEdge[]);
      }

      // Centralizar o novo nó na view
      setTimeout(() => {
        if (reactFlowInstance) {
          reactFlowInstance.setCenter(newNodePosition.x, newNodePosition.y, { zoom: reactFlowInstance.getZoom() });
        }
      }, 200);

      toast({
        title: 'Elemento adicionado',
        description: `"${catalogItem.label}" foi adicionado e conectado ao bloco anterior.`,
      });
    }

    setAddElementDialogOpen(false);
    setSelectedNodeForAddElement(null);
    setPendingConnection(null); // Limpar conexão pendente
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedNodeForAddElement, nodes, createNode, automationId, reactFlowInstance, nodesHook, toast, pendingConnection]);

  // Handler quando conexão é arrastada e solta em área vazia
  const handleConnectEnd = useCallback((params: {
    sourceNodeId: string;
    sourceHandle: string | null;
    position: { x: number; y: number };
  }) => {
    // Salvar informações da conexão pendente
    setPendingConnection(params);

    // Abrir dialog de adicionar elemento
    const sourceNode = nodes.find(n => n.id === params.sourceNodeId);
    if (sourceNode) {
      setSelectedNodeForAddElement({
        nodeId: params.sourceNodeId,
        nodeType: sourceNode.node_type as NodeType
      });
      setAddElementDialogOpen(true);
    }
  }, [nodes]);

  // Handler para fechar o dialog de adicionar elemento
  const handleCloseAddElementDialog = useCallback(() => {
    setAddElementDialogOpen(false);
    setSelectedNodeForAddElement(null);
    setPendingConnection(null); // Limpar conexão pendente ao cancelar
  }, []);

  const handleNodeConfigSave = async (nodeId: string, config: any, label?: string) => {
    // Atualizar o node config e label se fornecido
    const updateData: any = { config };
    if (label !== undefined) {
      updateData.label = label;
    }
    
    const updatedNode = await updateNode(nodeId, updateData);

    // Se for um trigger node, também atualizar automations.trigger_config
    if (updatedNode && updatedNode.node_type === 'trigger' && automationId) {
      await updateAutomation(automationId, {
        trigger_config: config
      });
    }

    // Recarregar nodes para atualizar o label na UI
    const { nodes: updatedNodes, edges: updatedEdges } = await fetchNodesAndEdges();

    // Salvar estado no histórico após salvar configuração
    if (updatedNodes && updatedEdges) {
      history.saveState(updatedNodes as unknown as AutomationNode[], updatedEdges as unknown as AutomationEdge[]);
    }

    toast({
      title: 'Configuração salva',
      description: label ? 'Nome e configurações do nó foram atualizados.' : 'As configurações do nó foram atualizadas.',
    });
  };

  // Fase 104-03c: troca de sub-tipo dentro da mesma categoria, sem deletar o nó.
  // Sem mudança em edges: handles órfãos (ex.: botão removido do config) são
  // responsabilidade do validator existente, que acusa na ativação — o AlertDialog
  // do NodeConfigPanel já deixa isso explícito antes de confirmar.
  const handleNodeSubtypeChange = async (nodeId: string, newSubtype: string, newConfig: any, newLabel?: string) => {
    const updateData: any = { node_subtype: newSubtype, config: newConfig };
    if (newLabel !== undefined) {
      updateData.label = newLabel;
    }

    const updated = await updateNode(nodeId, updateData);
    if (!updated) return; // updateNode já exibe toast de erro

    const { nodes: updatedNodes, edges: updatedEdges } = await fetchNodesAndEdges();
    if (updatedNodes && updatedEdges) {
      history.saveState(updatedNodes as unknown as AutomationNode[], updatedEdges as unknown as AutomationEdge[]);
    }

    toast({
      title: 'Tipo do bloco alterado',
      description: 'Revise a configuração e as conexões de saída.',
    });
  };

  const handleDuplicateNode = useCallback(async (nodeId: string) => {
    const nodeToDuplicate = nodes.find(n => n.id === nodeId);
    if (!nodeToDuplicate || !reactFlowInstance) return;

    // Calcular posição do novo nó (ao lado do original)
    const newNodePosition = {
      x: nodeToDuplicate.position_x + 250, // 250px à direita
      y: nodeToDuplicate.position_y,
    };

    // Fase 74-04: regenerar segredos do nó ao duplicar (webhook_id) — sem isso,
    // 2 nós compartilham webhook_id e o lookup .single() da edge function quebra.
    const newConfig = regenerateNodeSecrets(nodeToDuplicate.config as unknown as Record<string, unknown>, nodeToDuplicate.node_subtype);

    // Criar novo nó com mesma configuração (segredos regenerados)
    const newNode = await createNode({
      automation_id: automationId,
      node_type: nodeToDuplicate.node_type,
      node_subtype: nodeToDuplicate.node_subtype,
      label: `${nodeToDuplicate.label} - Cópia`,
      config: newConfig,
      position_x: newNodePosition.x,
      position_y: newNodePosition.y,
    });

    if (newNode) {
      // Recarregar para sincronizar
      const { nodes: updatedNodes, edges: updatedEdges } = await fetchNodesAndEdges();

      // Salvar estado no histórico
      if (updatedNodes && updatedEdges) {
        history.saveState(updatedNodes as unknown as AutomationNode[], updatedEdges as unknown as AutomationEdge[]);
      }

      // Centralizar o novo nó na view
      setTimeout(() => {
        if (reactFlowInstance) {
          reactFlowInstance.setCenter(newNodePosition.x, newNodePosition.y, { zoom: reactFlowInstance.getZoom() });
        }
      }, 200);

      toast({
        title: 'Nó duplicado',
        description: `"${nodeToDuplicate.label}" foi duplicado.`,
      });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, createNode, automationId, reactFlowInstance, fetchNodesAndEdges, history, nodesHook]);

  const handleCloseConfigPanel = () => {
    setSelectedNodeId(null);
  };

  const handleDeleteAutomation = () => {
    setDeleteDialogOpen(true);
  };

  const handleConfirmDeleteAutomation = async () => {
    await deleteAutomation(automationId);
    setDeleteDialogOpen(false);
    navigate('/app/automations');
  };

  const handleTestAutomation = () => {
    setTestDialogOpen(true);
  };

  const handleRunTest = async (contextData?: any, useRealExecution = false): Promise<TestExecutionResult> => {
    const { edges } = nodesHook;

    if (useRealExecution && automationId) {
      // Executar automação real via Edge Function
      const result = await executeAutomation(automationId, {}, contextData);

      if (!result) {
        throw new Error('Falha ao executar automação');
      }

      // Converter resultado da API para o formato esperado
      return {
        success: result.success,
        logs: result.logs || [],
        totalDuration: 0,
        nodesExecuted: result.completed_nodes || 0,
        nodesFailed: result.failed_nodes || 0,
        nodesSkipped: result.skipped_nodes || 0,
      };
    } else {
      // Executar dry-run (simulação)
      const runner = new AutomationTestRunner(nodes, edges, contextData);
      const result = await runner.execute();
      return result;
    }
  };

  const handleOpenSettings = () => {
    setSettingsDialogOpen(true);
  };

  const handleSaveSettings = async (data: AutomationSettingsFormData) => {
    // TRG-03 (Fase 100-03): trigger_type SEMPRE derivado do nó de gatilho do canvas —
    // nunca do form (que podia divergir e matar o disparo em silêncio).
    const triggerNode = nodes.find((n) => n.node_type === 'trigger');
    const derivedTriggerType = triggerNode?.node_subtype ?? currentAutomation?.trigger_type ?? data.trigger_type;
    await updateAutomation(automationId, {
      name: data.name,
      description: data.description,
      trigger_type: derivedTriggerType as any,
      is_active: data.is_active,
      // Fase 74-07: frequency cap (campos só presentes quando a flag está ON)
      ...(data.once_per_contact !== undefined ? { once_per_contact: data.once_per_contact } : {}),
      ...(data.cooldown_minutes !== undefined ? { cooldown_minutes: data.cooldown_minutes } : {}),
      // Fase 107-05b: só envia group_name com a coluna presente no banco (feature-detect)
      ...(groupsEnabled && data.group_name !== undefined ? { group_name: normalizeGroupName(data.group_name) } : {}),
    } as never);

    toast({
      title: 'Configurações salvas',
      description: 'As configurações da automação foram atualizadas.',
    });
  };

  return (
    <SidebarProvider defaultOpen={typeof window === 'undefined' ? true : window.innerWidth >= 1024}>
      <AppSidebar />
      <SidebarInset className="p-0">
            <div className="h-screen flex flex-col">
              {/* Header Unificado */}
              <AutomationHeader
                automation={currentAutomation || null}
                onBack={handleBackClick}
                onSave={handleSave}
                onTest={handleTestAutomation}
                onManualTrigger={() => setManualTriggerDialogOpen(true)}
                onToggleActive={handleToggleActive}
                onValidate={() => {
                  if (currentAutomation) {
                    validateAutomation(currentAutomation, nodes, edges);
                    setValidationPanelOpen(true);
                  }
                }}
                onOpenHistory={() => {
                  setActiveTab('logs'); // Fase 74-03: abre a aba de logs de execução
                }}
                onOpenSettings={handleOpenSettings}
                onDelete={handleDeleteAutomation}
                onEdit={handleOpenSettings}
                onDuplicate={async () => {
                  if (!currentAutomation) return;
                  const newAutomationId = await duplicateAutomation(
                    currentAutomation.id,
                    `${currentAutomation.name} - Cópia`
                  );
                  if (newAutomationId) {
                    navigate(`/app/automations/${newAutomationId}`);
                  }
                }}
                onCreateTemplate={() => {
                  setCreateTemplateDialogOpen(true);
                }}
                onExport={() => {
                  // Exportar automação como JSON
                  if (currentAutomation) {
                    const exportData = exportAutomation(currentAutomation, nodes, edges);
                    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `${currentAutomation.name || 'automation'}.json`;
                    a.click();
                    URL.revokeObjectURL(url);
                    
                    toast({
                      title: 'Exportado',
                      description: 'Automação exportada com sucesso.',
                    });
                  }
                }}
                onImport={async () => {
                  // Criar input de arquivo
                  const input = document.createElement('input');
                  input.type = 'file';
                  input.accept = '.json';
                  input.onchange = async (e) => {
                    const file = (e.target as HTMLInputElement).files?.[0];
                    if (!file) return;
                    try {
                      const text = await file.text();
                      const data = JSON.parse(text);
                      const validation = validateImportData(data);
                      if (!validation.valid) {
                        toast({ title: 'Erro ao importar', description: validation.error, variant: 'destructive' });
                        return;
                      }
                      // Fase 74-05: decide entre import direto e diálogo de mapeamento.
                      await handleImportFile(data as AutomationExportData);
                    } catch (error: any) {
                      toast({ title: 'Erro ao importar', description: error.message, variant: 'destructive' });
                    }
                  };
                  input.click();
                }}
                onUndo={async () => {
                  const previousState = history.undo();
                  if (previousState && applyState) {
                    try {
                      // Aplicar estado anterior ao banco
                      await applyState(previousState.nodes, previousState.edges);
                      // Recarregar nodes e edges após aplicar estado
                      await fetchNodesAndEdges();
                      setHasUnsavedChanges(true);
                      toast({
                        title: 'Desfeito',
                        description: 'Ação desfeita com sucesso.',
                      });
                    } catch (error: any) {
                      toast({
                        title: 'Erro ao desfazer',
                        description: error.message || 'Não foi possível desfazer a ação.',
                        variant: 'destructive',
                      });
                    }
                  } else {
                    toast({
                      title: 'Não é possível desfazer',
                      description: 'Não há ações anteriores para desfazer.',
                      variant: 'default',
                    });
                  }
                }}
                onRedo={async () => {
                  const nextState = history.redo();
                  if (nextState && applyState) {
                    try {
                      // Aplicar próximo estado ao banco
                      await applyState(nextState.nodes, nextState.edges);
                      // Recarregar nodes e edges após aplicar estado
                      await fetchNodesAndEdges();
                      setHasUnsavedChanges(true);
                      toast({
                        title: 'Refeito',
                        description: 'Ação refeita com sucesso.',
                      });
                    } catch (error: any) {
                      toast({
                        title: 'Erro ao refazer',
                        description: error.message || 'Não foi possível refazer a ação.',
                        variant: 'destructive',
                      });
                    }
                  } else {
                    toast({
                      title: 'Não é possível refazer',
                      description: 'Não há ações para refazer.',
                      variant: 'default',
                    });
                  }
                }}
                onCut={async () => {
                  if (selectedNodeIds.size === 0) {
                    toast({
                      title: 'Nenhum nó selecionado',
                      description: 'Selecione pelo menos um nó para recortar.',
                      variant: 'default',
                    });
                    return;
                  }

                  const nodesToCut = nodes.filter(n => selectedNodeIds.has(n.id));
                  const edgesToCut = edges.filter(
                    e => selectedNodeIds.has(e.source_node_id) && selectedNodeIds.has(e.target_node_id)
                  );

                  // Copiar para clipboard
                  copyToClipboard(nodesToCut, edgesToCut);
                  setClipboardNodes(nodesToCut);

                  // Deletar nodes selecionados
                  for (const nodeId of selectedNodeIds) {
                    await deleteNode(nodeId);
                  }

                  // Limpar seleção
                  setSelectedNodeIds(new Set());

                  // Salvar estado no histórico
                  setTimeout(() => {
                    history.saveState(nodesHook.nodes, nodesHook.edges);
                  }, 100);

                  toast({
                    title: 'Recortado',
                    description: `${nodesToCut.length} nó(s) recortado(s).`,
                  });
                }}
                onCopy={() => {
                  if (selectedNodeIds.size === 0) {
                    toast({
                      title: 'Nenhum nó selecionado',
                      description: 'Selecione pelo menos um nó para copiar.',
                      variant: 'default',
                    });
                    return;
                  }

                  const nodesToCopy = nodes.filter(n => selectedNodeIds.has(n.id));
                  const edgesToCopy = edges.filter(
                    e => selectedNodeIds.has(e.source_node_id) && selectedNodeIds.has(e.target_node_id)
                  );

                  // Copiar para clipboard
                  copyToClipboard(nodesToCopy, edgesToCopy);
                  setClipboardNodes(nodesToCopy);

                  toast({
                    title: 'Copiado',
                    description: `${nodesToCopy.length} nó(s) copiado(s).`,
                  });
                }}
                onPaste={async () => {
                  const clipboardData = readFromClipboard();
                  if (!clipboardData || clipboardData.nodes.length === 0) {
                    toast({
                      title: 'Clipboard vazio',
                      description: 'Não há nada para colar.',
                      variant: 'default',
                    });
                    return;
                  }

                  if (!reactFlowInstance) return;

                  // Obter posição do centro da viewport para colar
                  reactFlowInstance.getViewport();
                  const centerPosition = reactFlowInstance.screenToFlowPosition({
                    x: window.innerWidth / 2,
                    y: window.innerHeight / 2,
                  });

                  // Calcular offset baseado no primeiro node
                  const firstNode = clipboardData.nodes[0];
                  const offsetX = centerPosition.x - firstNode.position_x;
                  const offsetY = centerPosition.y - firstNode.position_y;

                  // Criar mapa de IDs antigos para novos
                  const idMap = new Map<string, string>();

                  // Criar novos nodes com IDs regenerados
                  for (const node of clipboardData.nodes) {
                    const newId = crypto.randomUUID();
                    idMap.set(node.id, newId);

                    const newNode = await createNode({
                      automation_id: automationId,
                      node_type: node.node_type,
                      node_subtype: node.node_subtype,
                      label: node.label,
                      config: node.config,
                      position_x: node.position_x + offsetX,
                      position_y: node.position_y + offsetY,
                    });

                    if (newNode) {
                      idMap.set(node.id, newNode.id);
                    }
                  }

                  // Criar novas edges com IDs atualizados
                  for (const edge of clipboardData.edges) {
                    const newSourceId = idMap.get(edge.source_node_id);
                    const newTargetId = idMap.get(edge.target_node_id);

                    if (newSourceId && newTargetId) {
                      await createEdge({
                        automation_id: automationId,
                        source_node_id: newSourceId,
                        target_node_id: newTargetId,
                        source_handle: edge.source_handle || undefined,
                        target_handle: edge.target_handle || undefined,
                        condition_type: edge.condition_type || 'default',
                        label: edge.label,
                      });
                    }
                  }

                  // Recarregar para sincronizar
                  await fetchNodesAndEdges();

                  // Salvar estado no histórico
                  setTimeout(() => {
                    history.saveState(nodesHook.nodes, nodesHook.edges);
                  }, 100);

                  toast({
                    title: 'Colado',
                    description: `${clipboardData.nodes.length} nó(s) colado(s).`,
                  });
                }}
                hasUnsavedChanges={hasUnsavedChanges}
                canUndo={history.canUndo}
                canRedo={history.canRedo}
                canPaste={hasClipboardData()}
                hasSelection={selectedNodeIds.size > 0}
              />

              {/* Fase 77: controles de rascunho/publicação (só com a flag automation_draft_publish ON) */}
              {draftFlag && (
                <DraftPublishControls
                  hasDraft={draftHook.hasDraft}
                  activeVersion={draftHook.activeVersion}
                  isActive={currentAutomation?.is_active ?? false}
                  versions={draftHook.versions}
                  startDraft={draftHook.startDraft}
                  publishDraft={draftHook.publishDraft}
                  revertVersion={draftHook.revertVersion}
                  onReload={fetchNodesAndEdges}
                />
              )}

              {/* Fase 74-05: diálogo de mapeamento de pipeline/stage no import */}
              {importPending && (
                <ImportMappingDialog
                  open={importMappingOpen}
                  onOpenChange={(o) => { setImportMappingOpen(o); if (!o) setImportPending(null); }}
                  pipelineIds={importPending.pipelineIds}
                  stageIds={importPending.stageIds}
                  onConfirm={async (maps) => { const p = importPending; setImportPending(null); if (p) await doImport(p.data, maps); }}
                />
              )}

              {/* Conteúdo Principal */}
              <div className="flex-1 flex overflow-hidden">
                <Tabs
                  value={activeTab}
                  className="flex-1 flex flex-col"
                  onValueChange={(value) => {
                    setActiveTab(value); // Fase 74-03: aba controlada
                    // Salvar viewport quando sair da aba canvas
                    if (value !== 'canvas' && reactFlowInstance) {
                      const viewport = reactFlowInstance.getViewport();
                      setSavedViewport(viewport);
                      // Salvar no localStorage também
                      if (typeof window !== 'undefined') {
                        localStorage.setItem(`automation-viewport-${automationId}`, JSON.stringify(viewport));
                      }
                    }
                    // Não restaurar aqui - deixar o useEffect do AutomationCanvas fazer isso
                  }}
                >
                  {/* Tab Headers */}
                  <div className="border-b px-4 bg-background flex items-center justify-between gap-2">
                    <TabsList>
                      <TabsTrigger value="canvas">Canvas</TabsTrigger>
                      <TabsTrigger value="logs">Logs de Execução</TabsTrigger>
                      <TabsTrigger value="metrics">Métricas</TabsTrigger>
                    </TabsList>
                    {isMobile && (
                      <Button variant="outline" size="sm" onClick={() => setPaletteOpen(true)} className="md:hidden shrink-0">
                        <Blocks className="h-4 w-4 mr-2" />
                        Blocos
                      </Button>
                    )}
                  </div>

                  {/* Tab: Canvas */}
                  <TabsContent value="canvas" className="flex-1 flex flex-col m-0 overflow-hidden">
                    <div className="flex-1 flex overflow-hidden">
                  {/* Palette inline (>=768) */}
                  {!isMobile && (
                    <AutomationSidebar
                      onAddNode={handleAddNode}
                      automationName={currentAutomation?.name}
                      automationDescription={currentAutomation?.description || undefined}
                    />
                  )}
                  {/* Palette mobile: Sheet lateral (<768) */}
                  {isMobile && (
                    <Sheet open={paletteOpen} onOpenChange={setPaletteOpen}>
                      <SheetContent side="left" className="w-[300px] p-0" aria-describedby={undefined}>
                        <SheetTitle className="sr-only">Blocos da automacao</SheetTitle>
                        <AutomationSidebar
                          className="w-full border-r-0"
                          onAddNode={(item) => { handleAddNode(item); setPaletteOpen(false); }}
                          automationName={currentAutomation?.name}
                          automationDescription={currentAutomation?.description || undefined}
                        />
                      </SheetContent>
                    </Sheet>
                  )}

                  {/* Canvas */}
                  <div className="flex-1 relative">
                    <AutomationCanvas
                      automationId={automationId}
                      nodesHook={nodesHook}
                      onNodeClick={handleNodeClick}
                      onAddElement={handleAddElement as (nodeId: string, elementType: string) => void}
                      onTest={handleTestNode}
                      onNodeDuplicate={handleDuplicateNode}
                      onSelectionChange={(selectedIds) => {
                        setSelectedNodeIds(selectedIds);
                      }}
                      onNodeDelete={async (nodeId: string) => {
                        await deleteNode(nodeId);
                        // Recarregar para sincronizar
                        const { nodes: updatedNodes, edges: updatedEdges } = await fetchNodesAndEdges();
                        // Salvar estado no histórico após deletar node
                        if (updatedNodes && updatedEdges) {
                          history.saveState(updatedNodes as unknown as AutomationNode[], updatedEdges as unknown as AutomationEdge[]);
                        }
                      }}
                      onEdgeCreate={async () => {
                        // Recarregar para sincronizar
                        const { nodes: updatedNodes, edges: updatedEdges } = await fetchNodesAndEdges();
                        // Salvar estado no histórico após criar edge
                        if (updatedNodes && updatedEdges) {
                          history.saveState(updatedNodes as unknown as AutomationNode[], updatedEdges as unknown as AutomationEdge[]);
                        }
                      }}
                      onEdgeDelete={async () => {
                        // Recarregar para sincronizar
                        const { nodes: updatedNodes, edges: updatedEdges } = await fetchNodesAndEdges();
                        // Salvar estado no histórico após deletar edge
                        if (updatedNodes && updatedEdges) {
                          history.saveState(updatedNodes as unknown as AutomationNode[], updatedEdges as unknown as AutomationEdge[]);
                        }
                      }}
                      onNodesMoved={async () => {
                        // Recarregar para sincronizar
                        const { nodes: updatedNodes, edges: updatedEdges } = await fetchNodesAndEdges();
                        // Salvar estado no histórico após mover nodes
                        if (updatedNodes && updatedEdges) {
                          history.saveState(updatedNodes as unknown as AutomationNode[], updatedEdges as unknown as AutomationEdge[]);
                        }
                      }}
                      savedViewport={savedViewport}
                      onViewportChange={(viewport) => {
                        // Usar debounce para evitar atualizações excessivas
                        setCurrentZoom(viewport.zoom);
                        // Salvar no localStorage apenas quando necessário
                        if (typeof window !== 'undefined') {
                          localStorage.setItem(`automation-viewport-${automationId}`, JSON.stringify(viewport));
                        }
                        // Atualizar estado apenas se realmente mudou
                        setSavedViewport(prev => {
                          if (!prev || 
                              Math.abs(prev.x - viewport.x) > 1 || 
                              Math.abs(prev.y - viewport.y) > 1 || 
                              Math.abs(prev.zoom - viewport.zoom) > 0.01) {
                            return viewport;
                          }
                          return prev;
                        });
                      }}
                      onReactFlowInstanceReady={(instance) => {
                        setReactFlowInstance(instance);
                        // Atualizar zoom inicial apenas uma vez
                        const viewport = instance.getViewport();
                        setCurrentZoom(viewport.zoom);
                        // Não atualizar savedViewport aqui para evitar conflitos
                      }}
                      onConnectEnd={handleConnectEnd}
                    />
                    
                    {/* Controles de Navegação */}
                    {reactFlowInstance && (
                      <AutomationNavigationControls
                        onNavigateLeft={() => {
                          reactFlowInstance.setCenter(reactFlowInstance.getViewport().x - 200, reactFlowInstance.getViewport().y, { zoom: reactFlowInstance.getZoom() });
                        }}
                        onNavigateRight={() => {
                          reactFlowInstance.setCenter(reactFlowInstance.getViewport().x + 200, reactFlowInstance.getViewport().y, { zoom: reactFlowInstance.getZoom() });
                        }}
                        onZoomOut={() => {
                          reactFlowInstance.zoomOut();
                          setTimeout(() => {
                            const viewport = reactFlowInstance.getViewport();
                            setCurrentZoom(viewport.zoom);
                          }, 100);
                        }}
                        onZoomIn={() => {
                          reactFlowInstance.zoomIn();
                          setTimeout(() => {
                            const viewport = reactFlowInstance.getViewport();
                            setCurrentZoom(viewport.zoom);
                          }, 100);
                        }}
                        onZoomReset={() => {
                          reactFlowInstance.fitView();
                          setTimeout(() => {
                            const viewport = reactFlowInstance.getViewport();
                            setCurrentZoom(viewport.zoom);
                          }, 100);
                        }}
                        currentZoom={currentZoom}
                      />
                    )}
                  </div>

                  {/* Painel de Configuração */}
                  {selectedNode && (
                    <NodeConfigPanel
                      node={selectedNode}
                      onClose={handleCloseConfigPanel}
                      onSave={handleNodeConfigSave}
                      triggerSubtypes={triggerSubtypes}
                      webhookVariables={webhookVariables}
                      nodes={nodes}
                      edges={edges}
                      onChangeSubtype={handleNodeSubtypeChange}
                    />
                  )}

                  {/* Painel de Validação */}
                  {validationPanelOpen && currentAutomation && (
                    <AutomationValidationPanel
                      validation={validateAutomation(currentAutomation, nodes, edges)}
                      onClose={() => setValidationPanelOpen(false)}
                      onNodeClick={(nodeId) => {
                        setSelectedNodeId(nodeId);
                        setValidationPanelOpen(false);
                        // Scroll para o node se necessário
                        setTimeout(() => {
                          const nodeElement = document.querySelector(`[data-id="${nodeId}"]`);
                          if (nodeElement) {
                            nodeElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
                          }
                        }, 100);
                      }}
                    />
                  )}
                </div>
              </TabsContent>

              {/* Tab: Logs */}
              <TabsContent value="logs" className="flex-1 m-0 p-4 overflow-auto">
                <AutomationExecutionLogs automationId={automationId} />
              </TabsContent>

              {/* Tab: Métricas (Fase 74-03) */}
              <TabsContent value="metrics" className="flex-1 m-0 p-4 overflow-auto">
                {automationId && (
                  <AutomationMetricsPanel
                    automationId={automationId}
                    executionCount={currentAutomation?.execution_count}
                    successCount={currentAutomation?.success_count}
                    failureCount={currentAutomation?.failure_count}
                    onSelectNode={() => setActiveTab('canvas')}
                  />
                )}
              </TabsContent>
            </Tabs>
          </div>


          {/* Dialog de Confirmação de Exclusão */}
          <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Excluir Automação</AlertDialogTitle>
                <AlertDialogDescription>
                  Tem certeza que deseja excluir "{currentAutomation?.name}"? Esta ação não pode ser desfeita.
                  Todos os nós, conexões e histórico de execução serão removidos permanentemente.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction
                  onClick={handleConfirmDeleteAutomation}
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                >
                  Excluir
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          {/* Dialog de Teste de Automação */}
          {currentAutomation && (
            <TestAutomationDialog
              open={testDialogOpen}
              onOpenChange={setTestDialogOpen}
              automation={currentAutomation}
              nodes={nodes}
              edges={nodesHook.edges}
              onTest={handleRunTest}
            />
          )}

          {/* Dialog de Trigger Manual */}
          {currentAutomation && (
            <ManualTriggerDialog
              open={manualTriggerDialogOpen}
              onOpenChange={setManualTriggerDialogOpen}
              automation={currentAutomation}
            />
          )}

          {/* Dialog de Configurações da Automação */}
          {currentAutomation && (
            <AutomationSettingsDialog
              open={settingsDialogOpen}
              onOpenChange={setSettingsDialogOpen}
              automation={currentAutomation}
              onSave={handleSaveSettings}
              existingGroups={groupNames}
              showGroupField={groupsEnabled}
            />
          )}

          {/* Dialog de Adicionar Elemento */}
          {selectedNodeForAddElement && (
            <AddElementDialog
              open={addElementDialogOpen}
              onOpenChange={handleCloseAddElementDialog}
              nodeType={selectedNodeForAddElement.nodeType}
              onAdd={handleConfirmAddElement as unknown as (elementType: string, elementSubtype: string, defaultConfig?: Record<string, any>) => void}
            />
          )}

          {/* Dialog de Teste de Node */}
          <TestNodeDialog
            open={testNodeDialogOpen}
            onOpenChange={setTestNodeDialogOpen}
            node={selectedNodeForTest}
            onTest={handleRunNodeTest}
          />

          {/* Dialog de Alterações Não Salvas */}
          <UnsavedChangesDialog
            open={unsavedChangesDialogOpen}
            onOpenChange={setUnsavedChangesDialogOpen}
            onSaveAndExit={handleSaveAndExit}
            onExitWithoutSaving={handleExitWithoutSaving}
          />

          {/* Dialog de Criar Template */}
          {currentAutomation && (
            <CreateTemplateDialog
              open={createTemplateDialogOpen}
              onOpenChange={setCreateTemplateDialogOpen}
              automation={currentAutomation}
              nodes={nodes}
              edges={edges}
              onSuccess={() => {
                toast({
                  title: 'Template criado',
                  description: 'Template salvo com sucesso!',
                });
              }}
            />
          )}
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}

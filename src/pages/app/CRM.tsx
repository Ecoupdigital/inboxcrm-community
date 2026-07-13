/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { AppLayout } from "@/components/layout/AppLayout";
import { EmptyState } from "@/components/shared/EmptyState";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Search,
  Plus,
  MoreVertical,
  Eye,
  Edit,
  Trash2,
  Loader2,
  Workflow,
  CheckSquare,
  Square
} from "lucide-react";
import {
  DndContext,
  DragEndEvent,
  DragOverEvent,
  DragOverlay,
  DragStartEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
} from "@dnd-kit/sortable";
import { useDeals } from "@/hooks/useDeals";
import type { Deal } from "@/hooks/useDeals";
import { useStages } from "@/hooks/useStages";
import { usePipelines } from "@/hooks/usePipelines";
import { useContacts } from "@/hooks/useContacts";
import { useMembers } from "@/hooks/useMembers";
import { useTags, useDealTagMap } from "@/hooks/useTags";
import { DealForm } from "@/components/crm/DealForm";
import { DroppableStage } from "@/components/crm/DroppableStage";
import { DealDetailSheet } from "@/components/crm/DealDetailSheet";
import { PipelineCreateDialog } from "@/components/crm/PipelineCreateDialog";
import { ConversionMetrics } from "@/components/crm/ConversionMetrics";
import { DealImportDialog } from "@/components/crm/DealImportDialog";
import { exportToCsv, exportToXlsx } from "@/lib/export";
import type { ExportRow } from "@/lib/export";
import {
  DropdownMenu as ExportDropdownMenu,
  DropdownMenuContent as ExportDropdownMenuContent,
  DropdownMenuItem as ExportDropdownMenuItem,
  DropdownMenuTrigger as ExportDropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Download, Upload as UploadIcon, MoveRight } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { CrmFilters } from "@/components/crm/CrmFilters";
import { CrmBulkActionsBar } from "@/components/crm/CrmBulkActionsBar";
import { MoveDealsDialog } from "@/components/crm/MoveDealsDialog";
import { CrmFilter, EMPTY_CRM_FILTER, applyCrmFilters } from "@/hooks/useCrmFilters";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useOrganizationContext } from "@/contexts/OrganizationContext";
import { useToast } from "@/hooks/use-toast";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";

const CURRENCY_FORMATTER = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

export default function CRM() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { pipelines, defaultPipeline, loading: pipelinesLoading, fetchPipelines } = usePipelines();
  const [selectedPipelineId, setSelectedPipelineId] = useState<string>("");
  const { stages, loading: stagesLoading } = useStages(selectedPipelineId || defaultPipeline?.id);
  // isDraggingRef: passado ao useDeals para evitar invalidação de realtime durante drag
  const isDraggingRef = useRef<boolean>(false);
  const { deals, loading: dealsLoading, createDeal, updateDeal, deleteDeal, reorderDeals } = useDeals(isDraggingRef);
  // PERF-03 (Fase 79): contatos só são usados pelo DealImportDialog (matching de CSV).
  // Carrega a lista completa SÓ quando o diálogo de import está aberto, em vez de baixar
  // todos os contatos da org a cada abertura do CRM.
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const { contacts } = useContacts({ enabled: importDialogOpen });
  const { members } = useMembers();
  const { tags } = useTags();
  // dealTagMap: Map<deal_id, tag_ids[]> para filtro por tag no CRM
  const { data: dealTagMap } = useDealTagMap();

  // Filtros avançados
  const [crmFilter, setCrmFilter] = useState<CrmFilter>(EMPTY_CRM_FILTER);

  // Seleção múltipla (bulk)
  const [selectedDealIds, setSelectedDealIds] = useState<Set<string>>(new Set());
  // selectionModeEnabled: ligado pelo botão "Selecionar" na toolbar (affordance de entrada)
  // O modo de seleção permanece ativo enquanto selectionModeEnabled=true,
  // independente de quantos deals estão selecionados.
  const [selectionModeEnabled, setSelectionModeEnabled] = useState(false);

  // useCallback: refs estáveis preservam o React.memo do DealCard (Fase 89 / review B1)
  const handleToggleSelect = useCallback((id: string) => {
    setSelectedDealIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const handleExitSelectionMode = () => {
    setSelectionModeEnabled(false);
    setSelectedDealIds(new Set());
  };

  // Fase 89: mover deal individual pra outro pipeline/estágio (card do Kanban + lista)
  const [moveDialogOpen, setMoveDialogOpen] = useState(false);
  const [moveDealIds, setMoveDealIds] = useState<string[]>([]);
  const handleOpenMoveDialog = useCallback((dealId: string) => {
    setMoveDealIds([dealId]);
    setMoveDialogOpen(true);
  }, []);

  // selectionMode: true quando o modo está habilitado explicitamente OU há deals selecionados
  const selectionMode = selectionModeEnabled || selectedDealIds.size > 0;

  const [activeId, setActiveId] = useState<string | null>(null);
  const [detailDealId, setDetailDealId] = useState<string | null>(null);
  const [detailSheetOpen, setDetailSheetOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [viewMode, setViewMode] = useState<"kanban" | "list">("kanban");
  const [dealFormOpen, setDealFormOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [dealToDelete, setDealToDelete] = useState<string | null>(null);
  const [editingDeal, setEditingDeal] = useState<any>(null);
  const [createPipelineOpen, setCreatePipelineOpen] = useState(false);
  const { currentOrganization: currentOrg } = useOrganizationContext();
  const [showLeftShadow, setShowLeftShadow] = useState(false);
  const [showRightShadow, setShowRightShadow] = useState(false);
  const kanbanScrollRef = useRef<HTMLDivElement>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    })
  );

  // Initialize selected pipeline when pipelines load
  useEffect(() => {
    if (pipelines.length > 0 && !selectedPipelineId) {
      const initialPipeline = defaultPipeline || pipelines[0];
      if (initialPipeline) {
        setSelectedPipelineId(initialPipeline.id);
      }
    }
  }, [pipelines, defaultPipeline, selectedPipelineId]);

  // Fase 90.1: o id selecionado fica obsoleto ao trocar de org com o CRM aberto
  // ou ao deletar o pipeline selecionado. Sem este reset, currentPipeline vira
  // undefined e o render quebra em pipeline.name ("Algo deu errado" na org).
  useEffect(() => {
    if (!pipelinesLoading && selectedPipelineId && !pipelines.some(p => p.id === selectedPipelineId)) {
      setSelectedPipelineId('');
    }
  }, [pipelinesLoading, pipelines, selectedPipelineId]);

  // Check horizontal scroll position for shadow indicators
  const checkHorizontalScroll = () => {
    if (!kanbanScrollRef.current) return;
    
    const { scrollLeft, scrollWidth, clientWidth } = kanbanScrollRef.current;
    setShowLeftShadow(scrollLeft > 0);
    setShowRightShadow(scrollLeft < scrollWidth - clientWidth - 1);
  };

  useEffect(() => {
    const scrollElement = kanbanScrollRef.current;
    if (!scrollElement) return;

    checkHorizontalScroll();
    scrollElement.addEventListener('scroll', checkHorizontalScroll);
    
    // Check on resize
    const resizeObserver = new ResizeObserver(checkHorizontalScroll);
    resizeObserver.observe(scrollElement);

    return () => {
      scrollElement.removeEventListener('scroll', checkHorizontalScroll);
      resizeObserver.disconnect();
    };
  }, [stages.length]);

  const breadcrumbs = [
    { title: "Dashboard", href: "/app" },
    { title: "CRM" },
  ];

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(event.active.id as string);
    isDraggingRef.current = true;
  };

  const handleDragOver = (_event: DragOverEvent) => {
    // Sem acao no drag over (so feedback visual do dnd-kit). NAO logar aqui: o
    // handler dispara a cada pixel do drag e o console.log derrubava a perf do
    // kanban em dev (PERF-005).
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveId(null);
    isDraggingRef.current = false;

    if (!over) return;

    const activeId = active.id as string;
    const overId = over.id as string;

    const activeDeal = deals.find((d) => d.id === activeId);
    if (!activeDeal) return;

    const isOverStage = stages.some((s) => s.id === overId);
    const overDeal = isOverStage ? null : deals.find((d) => d.id === overId);
    const targetStageId = isOverStage ? overId : (overDeal?.stage_id ?? activeDeal.stage_id);

    try {
      if (targetStageId !== activeDeal.stage_id) {
        // Moving to a different column: assign position at the end of target column
        const targetDeals = (dealsByStage.get(targetStageId) || []) as typeof deals;
        const maxPos = targetDeals.reduce((m, d) => Math.max(m, d.position ?? 0), 0);
        await reorderDeals([{ id: activeId, position: maxPos + 1, stage_id: targetStageId }]);
        toast({ title: "Deal movido com sucesso", description: `"${activeDeal.title}" foi movido para a nova etapa.` });
      } else if (overDeal && overDeal.id !== activeId) {
        // Reordering within the same column
        const colDeals = ((dealsByStage.get(targetStageId) || []) as typeof deals).slice();
        const oldIndex = colDeals.findIndex((d) => d.id === activeId);
        const newIndex = colDeals.findIndex((d) => d.id === overId);
        if (oldIndex === -1 || newIndex === -1) return;
        const reordered = arrayMove(colDeals, oldIndex, newIndex);
        const updates = reordered.map((d, i) => ({ id: d.id, position: i }));
        await reorderDeals(updates);
      }
      // else: dropped on same stage header with no target deal change — no-op
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Erro ao mover deal",
        description: error instanceof Error ? error.message : "Não foi possível mover o deal.",
      });
    }
  };

  const handleCreateDeal = async (dealData: any) => {
    if (!currentOrg) return;
    
    const currentPipeline = selectedPipelineId 
      ? pipelines.find(p => p.id === selectedPipelineId)
      : defaultPipeline;
    
    if (!currentPipeline) return;
    
    try {
      await createDeal({
        ...dealData,
        org_id: currentOrg.id,
        pipeline_id: currentPipeline.id,
      });
      
      toast({
        title: "Deal criado",
        description: "A oportunidade foi criada com sucesso.",
      });
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Erro ao criar deal",
        description: error instanceof Error ? error.message : "Ocorreu um erro inesperado.",
      });
      throw error;
    }
  };

  const handleEditDeal = useCallback((deal: Deal) => {
    setEditingDeal(deal);
    setDealFormOpen(true);
  }, []);

  const handleDeleteDeal = useCallback((dealId: string) => {
    setDealToDelete(dealId);
    setDeleteConfirmOpen(true);
  }, []);

  const handleViewDealDetail = useCallback((dealId: string) => {
    setDetailDealId(dealId);
    setDetailSheetOpen(true);
  }, []);

  const handleExportDeals = async (format: 'csv' | 'xlsx') => {
    const pipelineId = selectedPipelineId || defaultPipeline?.id;
    const visibleDeals = deals.filter((d) => d.pipeline_id === pipelineId);
    const rows: ExportRow[] = visibleDeals.map((d) => ({
      'Título': d.title,
      'Valor': d.value ?? 0,
      'Contato': d.contacts_crmecoup?.name ?? d.contacts_crmecoup?.email ?? '',
      'Estágio': stages.find((s) => s.id === d.stage_id)?.name ?? '',
      'Desfecho': d.outcome ?? 'open',
      'Responsável': members.find((m) => m.user_id === d.assignee_id)?.nome ?? '',
      'Criado em': new Date(d.created_at).toLocaleDateString('pt-BR'),
    }));
    const fileName = `deals_${new Date().toISOString().split('T')[0]}`;
    if (format === 'xlsx') {
      await exportToXlsx(rows, fileName, 'Deals');
    } else {
      exportToCsv(rows, fileName);
    }
  };

  const handleUpdateDeal = async (dealData: any) => {
    if (!editingDeal) return;
    
    try {
      await updateDeal(editingDeal.id, dealData);
      setEditingDeal(null);
      
      toast({
        title: "Deal atualizado",
        description: "As informações da oportunidade foram atualizadas.",
      });
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Erro ao atualizar deal",
        description: error instanceof Error ? error.message : "Ocorreu um erro inesperado.",
      });
      throw error;
    }
  };

  const confirmDeleteDeal = async () => {
    if (!dealToDelete) return;
    
    try {
      await deleteDeal(dealToDelete);
      
      toast({
        title: "Deal excluído",
        description: "A oportunidade foi removida com sucesso.",
      });
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Erro ao excluir deal",
        description: error instanceof Error ? error.message : "Ocorreu um erro inesperado.",
      });
    } finally {
      setDeleteConfirmOpen(false);
      setDealToDelete(null);
    }
  };

  const debouncedSearch = useDebouncedValue(searchTerm, 200);

  const dealsByStage = useMemo(() => {
    const pipelineId = selectedPipelineId || defaultPipeline?.id;
    const map = new Map();
    if (!pipelineId) return map;
    const searchLower = debouncedSearch.toLowerCase();
    // Aplicar filtros avançados ANTES da busca textual
    const filteredDeals = applyCrmFilters(deals, crmFilter, dealTagMap);
    for (const deal of filteredDeals) {
      if (deal.pipeline_id !== pipelineId) continue;
      if (debouncedSearch) {
        const matchesSearch =
          deal.title?.toLowerCase().includes(searchLower) ||
          (deal as any).contacts_crmecoup?.name?.toLowerCase().includes(searchLower) ||
          (deal as any).contacts_crmecoup?.email?.toLowerCase().includes(searchLower) ||
          deal.intent?.toLowerCase().includes(searchLower);
        if (!matchesSearch) continue;
      }
      const list = map.get(deal.stage_id) || [];
      list.push(deal);
      map.set(deal.stage_id, list);
    }
    return map;
  }, [deals, selectedPipelineId, defaultPipeline?.id, debouncedSearch, crmFilter, dealTagMap]);

  // Fase 89.1: ids de TODOS os deals visíveis do pipeline atual (pós-filtros/busca).
  // Base do "Selecionar todos" (Kanban e lista compartilham).
  const visiblePipelineDealIds = useMemo(() => {
    const ids: string[] = [];
    for (const list of dealsByStage.values()) {
      for (const d of list) ids.push(d.id);
    }
    return ids;
  }, [dealsByStage]);

  const allVisibleSelected =
    visiblePipelineDealIds.length > 0 &&
    visiblePipelineDealIds.every((id) => selectedDealIds.has(id));

  const handleSelectAllVisible = useCallback(() => {
    setSelectedDealIds((prev) => {
      const allIds = visiblePipelineDealIds;
      const allSelected = allIds.length > 0 && allIds.every((id) => prev.has(id));
      return allSelected ? new Set() : new Set(allIds);
    });
  }, [visiblePipelineDealIds]);

  const activeDeal = activeId ? deals.find(deal => deal.id === activeId) : null;

  const loading = pipelinesLoading || stagesLoading || dealsLoading;

  // Get current pipeline for display
  const currentPipeline = selectedPipelineId 
    ? pipelines.find(p => p.id === selectedPipelineId)
    : defaultPipeline;

  if (loading) {
    return (
      <AppLayout breadcrumbs={breadcrumbs}>
        <div className="flex items-center justify-center h-64">
          <Loader2 className="w-8 h-8 animate-spin" />
        </div>
      </AppLayout>
    );
  }

  if (!defaultPipeline) {
    return (
      <AppLayout breadcrumbs={breadcrumbs}>
        <EmptyState
          data-testid="crm-empty-state"
          icon={Workflow}
          title="Nenhum pipeline encontrado"
          description="Crie seu primeiro pipeline para começar a organizar negócios no CRM."
          action={{
            label: 'Criar pipeline',
            icon: Plus,
            onClick: () => setCreatePipelineOpen(true),
          }}
          secondaryAction={{
            label: 'Configurar pipelines',
            onClick: () => navigate('/app/settings/pipelines'),
          }}
        />
        <PipelineCreateDialog
          open={createPipelineOpen}
          onOpenChange={setCreatePipelineOpen}
          onPipelineCreated={() => { setCreatePipelineOpen(false); fetchPipelines(); }}
        />
      </AppLayout>
    );
  }

  const renderCRMContent = (pipeline: any) => {
    // Fase 90.1: guarda defensiva — pipeline pode ser undefined por 1 render
    // durante troca de org / exclusão do pipeline selecionado.
    if (!pipeline) return null;
    if (viewMode === "list") {
      return (
        <div className="space-y-4 sm:space-y-6 min-w-0 overflow-hidden">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="text-xl sm:text-2xl font-semibold text-foreground tracking-tight">CRM / Lista</h1>
              <p className="text-muted-foreground text-sm">Gerencie suas oportunidades de venda</p>
            </div>
            <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
              <ConversionMetrics deals={deals} stages={stages} pipelineId={pipeline.id} />
              <Button
                variant={selectionMode ? "default" : "outline"}
                size="sm"
                data-testid="crm-select-mode-toggle"
                onClick={() => selectionMode ? handleExitSelectionMode() : setSelectionModeEnabled(true)}
                aria-pressed={selectionMode}
              >
                {selectionMode
                  ? <><CheckSquare className="w-4 h-4 mr-1" /><span className="hidden sm:inline">Cancelar seleção</span></>
                  : <><Square className="w-4 h-4 mr-1" /><span className="hidden sm:inline">Selecionar</span></>
                }
              </Button>
              {selectionMode && (
                <Button
                  variant="outline"
                  size="sm"
                  data-testid="crm-select-all"
                  onClick={handleSelectAllVisible}
                  disabled={visiblePipelineDealIds.length === 0}
                >
                  {allVisibleSelected ? 'Desmarcar todos' : `Selecionar todos (${visiblePipelineDealIds.length})`}
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                data-testid="import-deals"
                onClick={() => setImportDialogOpen(true)}
              >
                <UploadIcon className="w-4 h-4 mr-1" />
                <span className="hidden sm:inline">Importar</span>
              </Button>
              <ExportDropdownMenu>
                <ExportDropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" data-testid="export-deals">
                    <Download className="w-4 h-4 mr-1" />
                    <span className="hidden sm:inline">Exportar</span>
                  </Button>
                </ExportDropdownMenuTrigger>
                <ExportDropdownMenuContent align="end">
                  <ExportDropdownMenuItem onClick={() => handleExportDeals('csv')}>
                    Exportar CSV
                  </ExportDropdownMenuItem>
                  <ExportDropdownMenuItem onClick={() => handleExportDeals('xlsx')}>
                    Exportar XLSX
                  </ExportDropdownMenuItem>
                </ExportDropdownMenuContent>
              </ExportDropdownMenu>
              <Button variant="outline" size="sm" className="sm:h-9 sm:px-4 sm:py-2" onClick={() => setViewMode("kanban")}>
                Kanban
              </Button>
              <Button size="sm" className="sm:h-9 sm:px-4 sm:py-2" onClick={() => setDealFormOpen(true)}>
                <Plus className="w-4 h-4 mr-1 sm:mr-2" />
                <span className="hidden sm:inline">Novo </span>Deal
              </Button>
            </div>
          </div>

          {/* Busca + Filtros */}
          <div className="flex items-center gap-2 sm:gap-4">
            <div className="relative flex-1 sm:max-w-sm">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                placeholder="Buscar deals..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-9"
              />
            </div>
            <CrmFilters
              filter={crmFilter}
              onChange={setCrmFilter}
              members={members}
              tags={tags}
            />
          </div>

          {/* Lista de Deals */}
          <Card variant="hud">
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-border/60">
                      {/* Fase 89.1: seleção na lista — header marca/desmarca todos os visíveis */}
                      <th className="p-4 w-10">
                        <Checkbox
                          checked={allVisibleSelected}
                          onCheckedChange={handleSelectAllVisible}
                          aria-label="Selecionar todos os deals visíveis"
                          data-testid="crm-list-select-all"
                        />
                      </th>
                      <th className="text-left p-4 font-medium text-[11px] uppercase tracking-[0.1em] text-muted-foreground">deal</th>
                      <th className="text-left p-4 font-medium text-[11px] uppercase tracking-[0.1em] text-muted-foreground">valor</th>
                      <th className="text-left p-4 font-medium text-[11px] uppercase tracking-[0.1em] text-muted-foreground">contato</th>
                      <th className="text-left p-4 font-medium text-[11px] uppercase tracking-[0.1em] text-muted-foreground">stage</th>
                      <th className="text-left p-4 font-medium text-[11px] uppercase tracking-[0.1em] text-muted-foreground">ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {applyCrmFilters(deals, crmFilter, dealTagMap)
                      .filter(deal => {
                        // Filter by current pipeline
                        const currentPipelineForFilter = selectedPipelineId
                          ? pipelines.find(p => p.id === selectedPipelineId)
                          : defaultPipeline;

                        const pipelineMatch = deal.pipeline_id === currentPipelineForFilter?.id;

                        // Filter by search term
                        const searchMatch = searchTerm === "" ||
                          deal.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
                          (deal as any).contacts_crmecoup?.name?.toLowerCase().includes(searchTerm.toLowerCase());

                        return pipelineMatch && searchMatch;
                      })
                      .map((deal) => (
                        <tr key={deal.id} className="border-b border-border hover:bg-muted/50 cursor-pointer" onClick={() => handleViewDealDetail(deal.id)}>
                          {/* Fase 89.1: checkbox por linha (não abre o detalhe ao clicar) */}
                          <td className="p-4 w-10" onClick={(e) => e.stopPropagation()}>
                            <Checkbox
                              checked={selectedDealIds.has(deal.id)}
                              onCheckedChange={() => handleToggleSelect(deal.id)}
                              aria-label={`Selecionar deal ${deal.title}`}
                            />
                          </td>
                          <td className="p-4">
                            <div>
                              <div className="font-medium">{deal.title}</div>
                              <div className="text-sm text-muted-foreground">
                                Criado em {new Date(deal.created_at).toLocaleDateString('pt-BR')}
                              </div>
                            </div>
                          </td>
                          <td className="p-4">
                            <span className="font-mono tabular-nums text-sm">
                              {deal.value ? CURRENCY_FORMATTER.format(deal.value) : '-'}
                            </span>
                          </td>
                          <td className="p-4">
                            {(deal as any).contacts_crmecoup?.name || (deal as any).contacts_crmecoup?.email || 'Sem contato'}
                          </td>
                          <td className="p-4">
                            <Badge variant="secondary">
                              {stages.find(s => s.id === deal.stage_id)?.name}
                            </Badge>
                          </td>
                          <td className="p-4">
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="sm">
                                  <MoreVertical className="w-4 h-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem onClick={(e) => { e.stopPropagation(); handleEditDeal(deal); }}>
                                  <Edit className="mr-2 h-4 w-4" />
                                  Editar
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={(e) => { e.stopPropagation(); handleViewDealDetail(deal.id); }}>
                                  <Eye className="mr-2 h-4 w-4" />
                                  Ver Detalhes
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={(e) => { e.stopPropagation(); handleOpenMoveDialog(deal.id); }}>
                                  <MoveRight className="mr-2 h-4 w-4" />
                                  Mover para...
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={(e) => { e.stopPropagation(); handleDeleteDeal(deal.id); }}
                                  className="text-destructive"
                                >
                                  <Trash2 className="mr-2 h-4 w-4" />
                                  Excluir
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          {/* Fase 89.1: barra de ações em massa também na visão lista (antes só no Kanban) */}
          <CrmBulkActionsBar
            selectedIds={[...selectedDealIds]}
            onClear={handleExitSelectionMode}
            stages={stages}
            members={members}
            tags={tags}
            currentPipelineId={selectedPipelineId || defaultPipeline?.id}
          />
        </div>
      );
    }

    // Kanban mode
    return (
      <DndContext
        sensors={sensors}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
      >
        <div className="h-[calc(100vh-120px)] flex flex-col min-w-0 overflow-hidden">
          {/* Área Fixa - Header e Filtros */}
          <div className="flex-shrink-0 space-y-4 sm:space-y-6 pb-4 sm:pb-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h1 className="text-xl sm:text-2xl font-semibold text-foreground tracking-tight">
                  CRM / <span className="text-primary">{pipeline.name}</span>
                </h1>
                <p className="text-muted-foreground text-sm">Gerencie suas oportunidades de venda</p>
              </div>
              <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
                <ConversionMetrics deals={deals} stages={stages} pipelineId={pipeline.id} />
                <Button
                  variant={selectionMode ? "default" : "outline"}
                  size="sm"
                  data-testid="crm-select-mode-toggle"
                  onClick={() => selectionMode ? handleExitSelectionMode() : setSelectionModeEnabled(true)}
                  aria-pressed={selectionMode}
                >
                  {selectionMode
                    ? <><CheckSquare className="w-4 h-4 mr-1" /><span className="hidden sm:inline">Cancelar seleção</span></>
                    : <><Square className="w-4 h-4 mr-1" /><span className="hidden sm:inline">Selecionar</span></>
                  }
                </Button>
                {selectionMode && (
                  <Button
                    variant="outline"
                    size="sm"
                    data-testid="crm-select-all"
                    onClick={handleSelectAllVisible}
                    disabled={visiblePipelineDealIds.length === 0}
                  >
                    {allVisibleSelected ? 'Desmarcar todos' : `Selecionar todos (${visiblePipelineDealIds.length})`}
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  data-testid="import-deals"
                  onClick={() => setImportDialogOpen(true)}
                >
                  <UploadIcon className="w-4 h-4 mr-1" />
                  <span className="hidden sm:inline">Importar</span>
                </Button>
                <ExportDropdownMenu>
                  <ExportDropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm" data-testid="export-deals">
                      <Download className="w-4 h-4 mr-1" />
                      <span className="hidden sm:inline">Exportar</span>
                    </Button>
                  </ExportDropdownMenuTrigger>
                  <ExportDropdownMenuContent align="end">
                    <ExportDropdownMenuItem onClick={() => handleExportDeals('csv')}>
                      Exportar CSV
                    </ExportDropdownMenuItem>
                    <ExportDropdownMenuItem onClick={() => handleExportDeals('xlsx')}>
                      Exportar XLSX
                    </ExportDropdownMenuItem>
                  </ExportDropdownMenuContent>
                </ExportDropdownMenu>
                <Button variant="outline" size="sm" className="sm:h-9 sm:px-4 sm:py-2" onClick={() => setViewMode("list")}>
                  Lista
                </Button>
                <Button size="sm" className="sm:h-9 sm:px-4 sm:py-2" onClick={() => setDealFormOpen(true)}>
                  <Plus className="w-4 h-4 mr-1 sm:mr-2" />
                  <span className="hidden sm:inline">Novo </span>Deal
                </Button>
              </div>
            </div>

            {/* Busca + Filtros */}
            <div className="flex items-center gap-2 sm:gap-4">
              <div className="relative flex-1 sm:max-w-sm">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input
                  placeholder="Buscar deals..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-9"
                />
              </div>
              <CrmFilters
                filter={crmFilter}
                onChange={setCrmFilter}
                members={members}
                tags={tags}
              />
            </div>
          </div>

          {/* Área Scrollável - Kanban Board */}
          <div className="flex-1 min-h-0 overflow-hidden relative">
            <div
              ref={kanbanScrollRef}
              className="h-full overflow-x-auto overflow-y-hidden scrollbar-thin scrollbar-thumb-gray-300 scrollbar-track-transparent"
            >
              <div className="flex gap-4 sm:gap-6 h-full pb-4 min-w-max">
                {stages.map((stage) => {
                  const stageDeals = dealsByStage.get(stage.id) || [];
                  const stageSum = stageDeals.reduce((acc: number, d: Deal) => acc + (d.value || 0), 0);
                  return (
                    <DroppableStage
                      key={stage.id}
                      stage={stage}
                      deals={stageDeals}
                      onEditDeal={handleEditDeal}
                      onDeleteDeal={handleDeleteDeal}
                      onViewDealDetail={handleViewDealDetail}
                      onMoveDeal={handleOpenMoveDialog}
                      valueSum={stageSum}
                      selectionMode={selectionMode}
                      selectedIds={selectedDealIds}
                      onToggleSelect={handleToggleSelect}
                    />
                  );
                })}
              </div>
            </div>
            
            {/* Indicadores visuais de scroll horizontal */}
            {showLeftShadow && (
              <div className="absolute left-0 top-0 bottom-0 w-4 bg-gradient-to-r from-background/80 to-transparent pointer-events-none z-10" />
            )}
            {showRightShadow && (
              <div className="absolute right-0 top-0 bottom-0 w-4 bg-gradient-to-l from-background/80 to-transparent pointer-events-none z-10" />
            )}
          </div>
        </div>

        <DragOverlay>
          {activeDeal ? (
            <Card variant="hud" className="w-72 sm:w-80 shadow-medium rotate-2 border-primary/50">
              <CardContent className="p-4">
                <h4 className="font-medium text-foreground mb-1 tracking-tight">
                  {activeDeal.title}
                </h4>
                <div className="font-mono text-sm text-foreground tabular-nums">
                  {activeDeal.value
                    ? CURRENCY_FORMATTER.format(activeDeal.value)
                    : 'R$ 0,00'
                  }
                </div>
              </CardContent>
            </Card>
          ) : null}
        </DragOverlay>

        {/* Barra de bulk actions */}
        <CrmBulkActionsBar
          selectedIds={[...selectedDealIds]}
          onClear={handleExitSelectionMode}
          stages={stages}
          members={members}
          tags={tags}
          currentPipelineId={selectedPipelineId || defaultPipeline?.id}
        />
      </DndContext>
    );
  };

  // Main render with tabs for multiple pipelines
  if (pipelines.length > 1) {
    const activeTabValue = selectedPipelineId || defaultPipeline?.id || pipelines[0]?.id;
    
    return (
      <AppLayout breadcrumbs={breadcrumbs}>
        <Tabs
          value={activeTabValue}
          onValueChange={setSelectedPipelineId}
          className="space-y-4 sm:space-y-6 min-w-0 overflow-hidden"
        >
          <TabsList className={`grid w-full overflow-x-auto ${pipelines.length === 2 ? 'grid-cols-2' : pipelines.length === 3 ? 'grid-cols-3' : pipelines.length === 4 ? 'grid-cols-4' : 'grid-cols-5'}`}>
            {pipelines.map((pipeline) => (
              <TabsTrigger key={pipeline.id} value={pipeline.id} className="flex items-center gap-1 px-2 sm:px-3 min-w-0">
                <span className="truncate text-xs sm:text-sm">{pipeline.name}</span>
                {pipeline.is_default && <Badge variant="secondary" className="text-xs hidden sm:inline-flex">Padrão</Badge>}
              </TabsTrigger>
            ))}
          </TabsList>

          {pipelines.map((pipeline) => (
            <TabsContent key={pipeline.id} value={pipeline.id} className="mt-6">
              {renderCRMContent(pipeline)}
            </TabsContent>
          ))}
        </Tabs>

        <DealForm
          open={dealFormOpen}
          onOpenChange={(open) => {
            setDealFormOpen(open);
            if (!open) setEditingDeal(null);
          }}
          onSubmit={editingDeal ? handleUpdateDeal : handleCreateDeal}
          deal={editingDeal}
          stages={stages}
          orgId={currentOrg?.id || ''}
          pipelineId={currentPipeline?.id || ''}
        />

        <DealDetailSheet
          dealId={detailDealId}
          open={detailSheetOpen}
          onOpenChange={(open) => {
            setDetailSheetOpen(open);
            if (!open) setDetailDealId(null);
          }}
        />

        <MoveDealsDialog
          open={moveDialogOpen}
          onOpenChange={setMoveDialogOpen}
          dealIds={moveDealIds}
          currentPipelineId={selectedPipelineId || defaultPipeline?.id}
        />

        <DealImportDialog
          open={importDialogOpen}
          onOpenChange={setImportDialogOpen}
          orgId={currentOrg?.id || ''}
          pipelineId={currentPipeline?.id || ''}
          stages={stages}
          contacts={contacts.map((c) => ({ id: c.id, name: c.name, email: c.email, phone: c.phone }))}
          onImported={() => {}}
        />

        <AlertDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle className="tracking-tight">Excluir deal?</AlertDialogTitle>
              <AlertDialogDescription>
                Esta ação não pode ser desfeita. O deal será removido permanentemente dos servidores.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel onClick={() => setDealToDelete(null)}>Cancelar</AlertDialogCancel>
              <AlertDialogAction
                onClick={confirmDeleteDeal}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                Excluir
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </AppLayout>
    );
  }

  // Single pipeline - no tabs needed
  return (
    <AppLayout breadcrumbs={breadcrumbs}>
      {renderCRMContent(currentPipeline)}

      <DealForm
        open={dealFormOpen}
        onOpenChange={(open) => {
          setDealFormOpen(open);
          if (!open) setEditingDeal(null);
        }}
        onSubmit={editingDeal ? handleUpdateDeal : handleCreateDeal}
        deal={editingDeal}
        stages={stages}
        orgId={currentOrg?.id || ''}
        pipelineId={currentPipeline?.id || ''}
      />

      <DealDetailSheet
        dealId={detailDealId}
        open={detailSheetOpen}
        onOpenChange={(open) => {
          setDetailSheetOpen(open);
          if (!open) setDetailDealId(null);
        }}
      />

      <MoveDealsDialog
        open={moveDialogOpen}
        onOpenChange={setMoveDialogOpen}
        dealIds={moveDealIds}
        currentPipelineId={selectedPipelineId || defaultPipeline?.id}
      />

      <DealImportDialog
        open={importDialogOpen}
        onOpenChange={setImportDialogOpen}
        orgId={currentOrg?.id || ''}
        pipelineId={currentPipeline?.id || ''}
        stages={stages}
        contacts={contacts.map((c) => ({ id: c.id, name: c.name, email: c.email, phone: c.phone }))}
        onImported={() => {}}
      />

      <AlertDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="tracking-tight">Excluir deal?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação não pode ser desfeita. O deal será removido permanentemente dos servidores.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setDealToDelete(null)}>cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDeleteDeal}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppLayout>
  );
}
import React, { useState, useRef } from 'react';
import { useToast } from '@/hooks/use-toast';
import { buildToolsBundle, parseToolsImport } from '@/lib/ai-export-import';
import { downloadBlob } from '@/lib/export';
import { AppLayout } from '@/components/layout/AppLayout';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import {
  Wrench,
  Plus,
  Edit,
  Trash2,
  Copy,
  Play,
  Power,
  PowerOff,
  Download,
  Upload,
  MoreVertical,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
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
import {
  useCustomTools,
  useDeleteTool,
  useDuplicateTool,
  useToggleToolActive,
  type CustomTool,
} from '@/hooks/useCustomTools';
import { CreateCustomToolDialog } from '@/components/custom-tools/CreateCustomToolDialog';
import { EditCustomToolDialog } from '@/components/custom-tools/EditCustomToolDialog';
import { TestToolDialog } from '@/components/custom-tools/TestToolDialog';
import { formatDistanceToNow } from 'date-fns';
import { ptBR } from 'date-fns/locale';

export default function CustomToolsBuilder() {
  const { tools, loading, createTool } = useCustomTools();
  const { toast } = useToast();
  const importInputRef = useRef<HTMLInputElement>(null);

  // Fase 75-05: export de custom tools para JSON portável (entre orgs do reseller)
  const handleExportTools = () => {
    const bundle = buildToolsBundle(
      (tools || []).map((t) => ({
        name: t.name,
        display_name: t.display_name,
        description: t.description ?? '',
        category: t.category ?? 'custom',
        input_schema: t.input_schema,
        code: (t as { code?: string }).code,
        http_config: (t as { http_config?: unknown }).http_config,
      })),
      new Date().toISOString(),
    );
    downloadBlob(
      new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' }),
      `custom-tools-${Date.now()}.json`,
    );
  };

  // Fase 75-05: import de custom tools de um JSON (dedup por nome)
  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const text = await file.text();
      const existingNames = (tools || []).map((t) => t.name);
      const result = parseToolsImport(text, existingNames);
      if (!result.ok) {
        toast({ title: 'Import falhou', description: result.error, variant: 'destructive' });
      } else {
        let created = 0;
        for (const t of result.tools) {
          const ok = await createTool(t as unknown as Parameters<typeof createTool>[0]);
          if (ok) created++;
        }
        toast({
          title: 'Tools importadas',
          description: `${created} criada(s)${result.skippedExisting.length ? `, ${result.skippedExisting.length} já existiam` : ''}.`,
        });
      }
    }
    if (importInputRef.current) importInputRef.current.value = '';
  };

  const duplicateMutation = useDuplicateTool();
  const deleteMutation = useDeleteTool();
  const toggleMutation = useToggleToolActive();
  const [selectedCategory] = useState<string>('all');
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [selectedTool, setSelectedTool] = useState<CustomTool | null>(null);
  const [deleteCandidate, setDeleteCandidate] = useState<CustomTool | null>(null);
  const [testTool, setTestTool] = useState<CustomTool | null>(null);

  const filteredTools = selectedCategory === 'all'
    ? tools
    : tools.filter(t => t.category === selectedCategory);

  const stats = {
    total: tools.length,
    active: tools.filter(t => t.is_active).length,
    custom: tools.filter(t => t.category === 'custom').length,
    integration: tools.filter(t => t.category === 'integration').length,
  };

  const getCategoryTokenClasses = (category: string) => {
    switch (category) {
      case 'custom':
        return 'bg-primary/15 text-primary-accessible border border-primary/30';
      case 'integration':
        return 'bg-info/15 text-info border border-info/30';
      case 'data':
        return 'bg-success/15 text-success border border-success/30';
      case 'utility':
        return 'bg-warning/15 text-warning border border-warning/30';
      default:
        return 'bg-muted text-muted-foreground border border-border/40';
    }
  };

  return (
    <TooltipProvider delayDuration={200}>
    <>
    <AppLayout title="custom tools">
      <div className="flex-1 space-y-6 p-8">
        {/* Header */}
        <div>
          <div className="flex items-center gap-3 mb-2">
            <Wrench className="h-6 w-6 text-primary" />
            <h1 className="text-[28px] leading-tight tracking-tight text-foreground">
              custom tools builder
            </h1>
          </div>
          <p className="text-sm text-muted-foreground tracking-tight">
            Crie ferramentas customizadas visualmente sem escrever código
          </p>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <Card variant="hud" className="border-t-2 border-t-primary">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <span className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">total de tools</span>
              <Wrench className="h-4 w-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-mono tabular-nums text-foreground">{stats.total}</div>
              <p className="text-[11px] font-mono text-muted-foreground">
                {stats.active} ativas
              </p>
            </CardContent>
          </Card>

          <Card variant="hud" className="border-t-2 border-t-primary">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <span className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">custom</span>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-mono tabular-nums text-foreground">{stats.custom}</div>
            </CardContent>
          </Card>

          <Card variant="hud" className="border-t-2 border-t-info">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <span className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">integrações</span>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-mono tabular-nums text-foreground">{stats.integration}</div>
            </CardContent>
          </Card>

          <Card variant="hud" className="border-t-2 border-t-warning">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <span className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">outras</span>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-mono tabular-nums text-foreground">
                {tools.filter(t => t.category === 'data' || t.category === 'utility').length}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Actions */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Button
              onClick={() => setCreateDialogOpen(true)}
              className="gap-2"
            >
              <Plus className="h-4 w-4" />
              nova tool
            </Button>
            <input
              ref={importInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={handleImportFile}
            />
            <Button variant="outline" className="gap-2" onClick={() => importInputRef.current?.click()}>
              <Upload className="h-4 w-4" />
              importar
            </Button>
            <Button variant="outline" className="gap-2" onClick={handleExportTools} disabled={!tools?.length}>
              <Download className="h-4 w-4" />
              exportar
            </Button>
          </div>

          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleExportTools} disabled={!tools?.length}>
              templates
            </Button>
          </div>
        </div>

        {/* Create Dialog */}
        <CreateCustomToolDialog
          open={createDialogOpen}
          onOpenChange={setCreateDialogOpen}
        />

        {/* Edit Dialog */}
        <EditCustomToolDialog
          open={editDialogOpen}
          onOpenChange={setEditDialogOpen}
          tool={selectedTool}
        />

        {/* Tools List */}
        <Card variant="hud">
          <CardHeader>
            <div className="text-base tracking-tight">minhas custom tools</div>
            <p className="text-xs text-muted-foreground font-mono">
              // tools criadas visualmente e disponiveis para uso pelos ai agents
            </p>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="text-center py-8 text-muted-foreground font-mono text-sm">
                // carregando tools...
              </div>
            ) : tools.length === 0 ? (
              <div className="text-center py-12 space-y-3">
                <Wrench className="h-12 w-12 mx-auto text-muted-foreground mb-2" />
                <div className="text-sm font-mono text-muted-foreground">
                  // nenhuma custom tool criada
                </div>
                <p className="text-sm text-muted-foreground">
                  crie sua primeira tool customizada para estender as capacidades da ia
                </p>
                <div className="pt-2">
                  <Button onClick={() => setCreateDialogOpen(true)} className="gap-2">
                    <Plus className="h-4 w-4" />
                    criar primeira tool
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredTools.map((tool) => (
                  <div
                    key={tool.id}
                    className="flex items-center justify-between gap-2 p-4 border border-border/50 rounded-md bg-card/40 hover:bg-accent/40 hover:border-primary/40 transition-colors"
                  >
                    <div className="flex items-center gap-4 flex-1 min-w-0">
                      {/* Icon & Name */}
                      <div className="w-11 h-11 rounded-md bg-muted/60 border border-border/60 flex items-center justify-center shrink-0">
                        <Wrench className="h-5 w-5 text-primary" />
                      </div>

                      <div className="flex-1 space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-foreground tracking-tight truncate overflow-hidden text-ellipsis">{tool.display_name}</h4>
                          <span className={`badge-uppercase ${getCategoryTokenClasses(tool.category)}`}>
                            {tool.category}
                          </span>
                          {!tool.is_active && (
                            <span className="badge-uppercase bg-muted text-muted-foreground border border-border/40">
                              inativa
                            </span>
                          )}
                          {tool.is_system_tool && (
                            <span className="badge-uppercase bg-info/15 text-info border border-info/30">
                              sistema
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground truncate overflow-hidden text-ellipsis">
                          {tool.description || <span className="font-mono">// sem descricao</span>}
                        </p>
                        <div className="flex items-center gap-x-3 gap-y-1 flex-wrap text-[11px] text-muted-foreground font-mono tabular-nums">
                          <span className="truncate overflow-hidden text-ellipsis max-w-[160px]">nome: {tool.name}</span>
                          <span className="hidden sm:inline">•</span>
                          <span>steps: {tool.steps.length}</span>
                          <span className="hidden sm:inline">•</span>
                          <span>execucoes: {tool.execution_count}</span>
                          {tool.last_executed_at && (
                            <>
                              <span className="hidden sm:inline">•</span>
                              <span className="truncate overflow-hidden text-ellipsis max-w-[200px]">
                                ultimo uso: {formatDistanceToNow(new Date(tool.last_executed_at), {
                                  addSuffix: true,
                                  locale: ptBR,
                                })}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Actions — desktop: botões inline */}
                    <div className="hidden sm:flex items-center gap-1 shrink-0">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setTestTool(tool)}
                        className="gap-2"
                        aria-label="testar tool"
                      >
                        <Play className="h-4 w-4" />
                        testar
                      </Button>

                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setSelectedTool(tool);
                          setEditDialogOpen(true);
                        }}
                        className="gap-2"
                        aria-label="editar tool"
                      >
                        <Edit className="h-4 w-4" />
                        editar
                      </Button>

                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => duplicateMutation.mutate(tool.id)}
                            disabled={duplicateMutation.isPending}
                            className="gap-2"
                            aria-label="duplicar tool"
                          >
                            <Copy className="h-4 w-4" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>duplicar</TooltipContent>
                      </Tooltip>

                      {!tool.is_system_tool && (
                        <>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  toggleMutation.mutate({
                                    toolId: tool.id,
                                    is_active: !tool.is_active,
                                  })
                                }
                                disabled={toggleMutation.isPending}
                                className="gap-2"
                                aria-label={tool.is_active ? 'desativar tool' : 'ativar tool'}
                              >
                                {tool.is_active ? (
                                  <PowerOff className="h-4 w-4" />
                                ) : (
                                  <Power className="h-4 w-4" />
                                )}
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>{tool.is_active ? 'desativar' : 'ativar'}</TooltipContent>
                          </Tooltip>

                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setDeleteCandidate(tool)}
                                disabled={deleteMutation.isPending}
                                className="gap-2 text-destructive hover:text-destructive hover:bg-destructive/10"
                                aria-label="excluir tool"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>excluir</TooltipContent>
                          </Tooltip>
                        </>
                      )}
                    </div>

                    {/* Actions — mobile: kebab menu */}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="sm:hidden shrink-0"
                          aria-label="ações da tool"
                        >
                          <MoreVertical className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => setTestTool(tool)}>
                          <Play className="h-4 w-4 mr-2" />
                          testar
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => {
                            setSelectedTool(tool);
                            setEditDialogOpen(true);
                          }}
                        >
                          <Edit className="h-4 w-4 mr-2" />
                          editar
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => duplicateMutation.mutate(tool.id)}
                          disabled={duplicateMutation.isPending}
                        >
                          <Copy className="h-4 w-4 mr-2" />
                          duplicar
                        </DropdownMenuItem>
                        {!tool.is_system_tool && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onClick={() =>
                                toggleMutation.mutate({
                                  toolId: tool.id,
                                  is_active: !tool.is_active,
                                })
                              }
                              disabled={toggleMutation.isPending}
                            >
                              {tool.is_active ? (
                                <>
                                  <PowerOff className="h-4 w-4 mr-2" />
                                  desativar
                                </>
                              ) : (
                                <>
                                  <Power className="h-4 w-4 mr-2" />
                                  ativar
                                </>
                              )}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              className="text-destructive focus:text-destructive"
                              onClick={() => setDeleteCandidate(tool)}
                              disabled={deleteMutation.isPending}
                            >
                              <Trash2 className="h-4 w-4 mr-2" />
                              excluir
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </AppLayout>

    {/* Test Tool Dialog — Fase 50-03 (CTQ50-03) resolve UX-001 */}
    {testTool && (
      <TestToolDialog
        open={!!testTool}
        onOpenChange={(open) => {
          if (!open) setTestTool(null);
        }}
        tool={testTool}
      />
    )}

    {/* Confirmacao de exclusao — substitui window.confirm */}
    <AlertDialog
      open={!!deleteCandidate}
      onOpenChange={(open) => {
        if (!open) setDeleteCandidate(null);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            excluir "{deleteCandidate?.display_name}"?
          </AlertDialogTitle>
          <AlertDialogDescription>
            acao irreversivel. as execucoes historicas dessa tool serao removidas
            em cascata. essa operacao nao pode ser desfeita.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleteMutation.isPending}>
            cancelar
          </AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            disabled={deleteMutation.isPending}
            onClick={() => {
              if (deleteCandidate) {
                deleteMutation.mutate(deleteCandidate.id, {
                  onSettled: () => setDeleteCandidate(null),
                });
              }
            }}
          >
            excluir
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
    </TooltipProvider>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Upload } from 'lucide-react';
import type { TriggerType } from '@/types/automation';
import { extractPipelineStageRefs, type AutomationExportData } from '@/lib/automation/importExport';
import { preflightImport, isImportableExportData, type ImportPreflightResult } from '@/lib/automation/importFlow';
import { TRIGGER_NODES, filterCatalogItemsByFlags } from '@/lib/automation/nodeTypes';
import { useAutomationTemplates } from '@/hooks/useAutomationTemplates';
import { ImportMappingDialog } from '@/components/automations/ImportMappingDialog';
import { TemplateGalleryGrid } from './TemplateGalleryGrid';

interface CreateAutomationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (data: { name: string; description?: string; trigger_type: TriggerType }) => void;
  /** Instala um AutomationExportData (seed, meu template ou JSON importado) como automação
   *  NOVA pelo caminho limpo de ids preservados (Automations.tsx). */
  onInstallExport: (
    data: AutomationExportData,
    opts?: { maps?: { pipelineMap: Record<string, string>; stageMap: Record<string, string> } },
  ) => Promise<void>;
}

type WizardTab = 'blank' | 'template' | 'import';

// Fase 107-04b: catálogo é a fonte, nunca mais um array hardcoded — deal_outcome (O3) e
// futuros gatilhos entram sozinhos no wizard. Gatilhos com featureFlag ficam ocultos até
// alguém ligar o gate (nenhum tem flag hoje).
const triggerOptions = filterCatalogItemsByFlags(TRIGGER_NODES, () => false).map((t) => ({
  value: t.subtype as TriggerType,
  label: t.label,
  description: t.description,
}));

export function CreateAutomationDialog({
  open,
  onOpenChange,
  onCreate,
  onInstallExport,
}: CreateAutomationDialogProps) {
  const [activeTab, setActiveTab] = useState<WizardTab>('blank');
  const [installing, setInstalling] = useState(false);

  // ---- Modo Em branco ----
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [triggerType, setTriggerType] = useState<TriggerType>('new_message');
  const selectedTrigger = useMemo(
    () => triggerOptions.find((opt) => opt.value === triggerType),
    [triggerType],
  );

  // ---- Modo Modelo: seeds hardcoded + "Meus templates" do banco ----
  const { templates, loading: loadingTemplates, fetchTemplates, incrementUsage } = useAutomationTemplates();
  const fetchedTemplatesRef = useRef(false);
  useEffect(() => {
    if (open && activeTab === 'template' && !fetchedTemplatesRef.current) {
      fetchedTemplatesRef.current = true;
      fetchTemplates();
    }
  }, [open, activeTab, fetchTemplates]);
  // Os 2 seeds legados da migration original têm shape incompatível — filtro graceful,
  // sem TypeError (isImportableExportData nunca lança).
  const usableTemplates = useMemo(
    () => templates.filter((t) => isImportableExportData(t.template_data)),
    [templates],
  );

  // ---- Modo Importar ----
  const [importState, setImportState] = useState<{ raw: AutomationExportData; preflight: ImportPreflightResult } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [mappingOpen, setMappingOpen] = useState(false);
  const [mappingRefs, setMappingRefs] = useState<{ pipelineIds: string[]; stageIds: string[] }>({ pipelineIds: [], stageIds: [] });

  const resetForm = () => {
    setName('');
    setDescription('');
    setTriggerType('new_message');
    setActiveTab('blank');
    setImportState(null);
    setImportError(null);
    fetchedTemplatesRef.current = false;
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) resetForm();
    onOpenChange(next);
  };

  const handleCreate = () => {
    if (!name.trim()) return;
    onCreate({
      name: name.trim(),
      description: description.trim() || undefined,
      trigger_type: triggerType,
    });
    resetForm();
    onOpenChange(false);
  };

  const runInstall = async (
    data: AutomationExportData,
    maps?: { pipelineMap: Record<string, string>; stageMap: Record<string, string> },
  ) => {
    setInstalling(true);
    try {
      await onInstallExport(data, maps ? { maps } : undefined);
      handleOpenChange(false);
    } finally {
      setInstalling(false);
    }
  };

  const handleUseMyTemplate = async (templateId: string, data: AutomationExportData) => {
    setInstalling(true);
    try {
      await incrementUsage(templateId);
      await onInstallExport(data);
      handleOpenChange(false);
    } finally {
      setInstalling(false);
    }
  };

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // permite re-selecionar o mesmo arquivo depois de um erro
    if (!file) return;
    setImportError(null);
    setImportState(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      setImportError('Arquivo não é um JSON válido.');
      return;
    }
    const pf = preflightImport(parsed);
    if (!pf.ok) {
      setImportError(pf.structuralError ?? 'Arquivo não tem o formato de automação exportada.');
      return;
    }
    setImportState({ raw: parsed as AutomationExportData, preflight: pf });
  };

  const handleImportConfirm = async () => {
    if (!importState) return;
    const data = importState.raw;
    const { pipelineIds, stageIds } = extractPipelineStageRefs(data);
    if (pipelineIds.length > 0 || stageIds.length > 0) {
      setMappingRefs({ pipelineIds, stageIds });
      setMappingOpen(true);
    } else {
      await runInstall(data);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Criar nova automação</DialogTitle>
            <DialogDescription>
              Comece do zero, use um modelo pronto ou importe um arquivo .json exportado.
            </DialogDescription>
          </DialogHeader>

          <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as WizardTab)}>
            <TabsList className="grid w-full grid-cols-3">
              <TabsTrigger value="blank">Em branco</TabsTrigger>
              <TabsTrigger value="template">Modelo</TabsTrigger>
              <TabsTrigger value="import">Importar</TabsTrigger>
            </TabsList>

            <TabsContent value="blank" className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="name">Nome *</Label>
                <Input
                  id="name"
                  placeholder="Ex: Auto-resposta fora do horário"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoFocus
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="description">Descrição</Label>
                <Textarea
                  id="description"
                  placeholder="Descreva o que esta automação faz..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="trigger">Gatilho Inicial *</Label>
                <Select value={triggerType} onValueChange={(v) => setTriggerType(v as TriggerType)}>
                  <SelectTrigger id="trigger">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {triggerOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        <div className="flex flex-col">
                          <span className="font-medium">{option.label}</span>
                          <span className="text-xs text-muted-foreground">{option.description}</span>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {selectedTrigger && (
                  <p className="text-xs text-muted-foreground">{selectedTrigger.description}</p>
                )}
              </div>
            </TabsContent>

            <TabsContent value="template" className="py-4">
              <div className="space-y-6 max-h-[60vh] overflow-y-auto pr-2">
                <div className="space-y-3">
                  <h4 className="text-sm font-semibold">Modelos prontos</h4>
                  <TemplateGalleryGrid
                    busy={installing}
                    onInstall={(t) => runInstall(t.data)}
                  />
                </div>

                <div className="space-y-3">
                  <h4 className="text-sm font-semibold">Meus templates</h4>
                  {loadingTemplates ? (
                    <p className="text-sm text-muted-foreground">Carregando seus templates...</p>
                  ) : usableTemplates.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      Você ainda não salvou templates. No editor: menu da automação, Salvar como template.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {usableTemplates.map((t) => (
                        <div key={t.id} className="flex items-center justify-between rounded-md border p-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-medium text-sm truncate">{t.name}</span>
                              {t.category && (
                                <Badge variant="outline" className="text-xs shrink-0">{t.category}</Badge>
                              )}
                            </div>
                            <p className="text-xs text-muted-foreground">{t.usage_count || 0} uso(s)</p>
                          </div>
                          <Button
                            size="sm"
                            disabled={installing}
                            onClick={() => handleUseMyTemplate(t.id, t.template_data as unknown as AutomationExportData)}
                          >
                            Usar
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                  {templates.length > usableTemplates.length && (
                    <p className="text-xs text-muted-foreground">
                      {templates.length - usableTemplates.length} template(s) em formato antigo incompatível não são exibidos.
                    </p>
                  )}
                </div>
              </div>
            </TabsContent>

            <TabsContent value="import" className="space-y-4 py-4">
              <div>
                <label htmlFor="wizard-import-input">
                  <Button variant="outline" asChild>
                    <span>
                      <Upload className="h-4 w-4 mr-2" />
                      Escolher arquivo .json
                    </span>
                  </Button>
                </label>
                <input
                  id="wizard-import-input"
                  data-testid="wizard-import-file"
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={handleImportFileChange}
                />
              </div>

              {importError && <p className="text-sm text-destructive">{importError}</p>}

              {importState && (
                <div className="rounded-md border p-4 space-y-1 text-sm">
                  <p><span className="text-muted-foreground">Nome:</span> {importState.raw.automation.name}</p>
                  <p><span className="text-muted-foreground">Gatilho:</span> {importState.raw.automation.trigger_type}</p>
                  <p>{importState.preflight.nodeCount} nó(s), {importState.preflight.edgeCount} conexão(ões)</p>
                  {importState.preflight.unknownSubtypes.length > 0 && (
                    <p className="text-amber-600 dark:text-amber-400">
                      Nós desconhecidos nesta versão: {importState.preflight.unknownSubtypes.join(', ')}. Serão importados, mas podem não executar.
                    </p>
                  )}
                  {importState.preflight.errors.length > 0 && (
                    <p className="text-muted-foreground">
                      {importState.preflight.errors.length} campo(s) para preencher depois de importar (a automação é criada inativa).
                    </p>
                  )}
                  <p className="text-muted-foreground">
                    Referências de canais, tags, campanhas e usuários de outra conta não são mapeadas (limitação conhecida); pipelines e estágios sim.
                  </p>
                </div>
              )}

              <div className="flex justify-end">
                <Button onClick={handleImportConfirm} disabled={!importState || installing}>
                  Importar automação
                </Button>
              </div>
            </TabsContent>
          </Tabs>

          {activeTab === 'blank' && (
            <DialogFooter>
              <Button variant="outline" onClick={() => handleOpenChange(false)}>
                Cancelar
              </Button>
              <Button onClick={handleCreate} disabled={!name.trim()}>
                Criar Automação
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>

      {importState && (
        <ImportMappingDialog
          open={mappingOpen}
          onOpenChange={setMappingOpen}
          pipelineIds={mappingRefs.pipelineIds}
          stageIds={mappingRefs.stageIds}
          onConfirm={(maps) => runInstall(importState.raw, maps)}
        />
      )}
    </>
  );
}

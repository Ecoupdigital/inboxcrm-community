import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  Hash,
  DollarSign,
  CalendarDays,
  Upload,
  FileText,
  Trash2,
  Paperclip,
  Loader2,
  Trophy,
  XCircle,
  RotateCcw,
  Download,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { DealPipelineProgress } from "./DealPipelineProgress";
import { DealProductsSection } from "./DealProductsSection";
import { DealHistoryTimeline } from "./DealHistoryTimeline";
import { DealActivitiesSection } from "./DealActivitiesSection";
import { useDealAttachments } from "@/hooks/useDealAttachments";
import type { DealDetail, DealStage, DealActivity } from "@/hooks/useDealDetail";

interface DealDetailInfoPanelProps {
  deal: DealDetail | null;
  pipelineStages: DealStage[];
  activities: DealActivity[];
  loading: boolean;
  saving: boolean;
  onUpdateDeal: (updates: Partial<Pick<DealDetail, "title" | "value" | "stage_id" | "assignee_id">>) => Promise<void>;
  onMoveToStage: (stageId: string) => Promise<void>;
  onShowToast: (title: string, description?: string, variant?: "default" | "destructive") => void;
  onMarkOutcome?: (mode: "won" | "lost" | "open") => void;
}

export function DealDetailInfoPanel({
  deal,
  pipelineStages,
  activities,
  loading,
  saving,
  onUpdateDeal,
  onMoveToStage,
  onShowToast,
  onMarkOutcome,
}: DealDetailInfoPanelProps) {
  const [editingValue, setEditingValue] = useState(false);
  const [valueInput, setValueInput] = useState("");
  const [uploadingFiles, setUploadingFiles] = useState(false);

  const { items: attachments, loading: attLoading, upload, remove, getSignedUrl } = useDealAttachments(deal?.id ?? null);


  const formatCurrency = (value: number | null) => {
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
    }).format(value ?? 0);
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  };

  const handleStageChange = async (stageId: string) => {
    if (!deal || stageId === deal.stage_id) return;
    try {
      await onMoveToStage(stageId);
      onShowToast("Etapa atualizada", "O deal foi movido para a nova etapa.");
    } catch (err) {
      onShowToast(
        "Erro ao mover",
        err instanceof Error ? err.message : "Tente novamente.",
        "destructive"
      );
    }
  };

  const handleValueSave = async () => {
    const numericValue = parseFloat(valueInput.replace(",", "."));
    if (isNaN(numericValue)) {
      onShowToast("Valor invalido", "Insira um valor numerico valido.", "destructive");
      return;
    }
    try {
      await onUpdateDeal({ value: numericValue });
      setEditingValue(false);
      onShowToast("Valor atualizado");
    } catch (err) {
      onShowToast(
        "Erro ao salvar",
        err instanceof Error ? err.message : "Tente novamente.",
        "destructive"
      );
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setUploadingFiles(true);
    try {
      await Promise.all(Array.from(files).map(f => upload(f)));
      onShowToast("Arquivo adicionado", `${files.length} arquivo(s) anexado(s).`);
    } catch (err) {
      onShowToast(
        "Erro ao enviar arquivo",
        err instanceof Error ? err.message : "Tente novamente.",
        "destructive"
      );
    } finally {
      setUploadingFiles(false);
      e.target.value = "";
    }
  };

  const removeAttachment = async (id: string) => {
    const att = attachments.find(a => a.id === id);
    if (!att) return;
    try {
      await remove(att);
      onShowToast("Arquivo removido");
    } catch (err) {
      onShowToast(
        "Erro ao remover arquivo",
        err instanceof Error ? err.message : "Tente novamente.",
        "destructive"
      );
    }
  };

  const handleDownload = async (att: (typeof attachments)[number]) => {
    try {
      const url = await getSignedUrl(att);
      window.open(url, "_blank");
    } catch (err) {
      onShowToast(
        "Erro ao baixar arquivo",
        err instanceof Error ? err.message : "Tente novamente.",
        "destructive"
      );
    }
  };

  const formatFileSize = (bytes: number | null): string => {
    if (bytes === null || bytes === undefined) return "—";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  // Loading state
  if (loading) {
    return (
      <div className="space-y-6 p-4 md:p-6">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[1, 2, 3].map(i => (
            <Skeleton key={i} className="h-24 rounded-lg" />
          ))}
        </div>
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!deal) {
    return (
      <div className="flex items-center justify-center h-full text-muted-foreground">
        <p className="text-sm">Deal não encontrado</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 p-4 md:p-6 overflow-y-auto h-full">
      {/* Desfecho: botões Won/Lost ou badge de estado */}
      {deal.outcome === "open" || !deal.outcome ? (
        <div className="flex items-center gap-2">
          <Button
            variant="default"
            size="sm"
            className="gap-1.5 bg-green-600 hover:bg-green-700 text-white"
            onClick={() => onMarkOutcome?.("won")}
          >
            <Trophy className="w-3.5 h-3.5" />
            Marcar ganho
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 text-destructive border-destructive/40 hover:bg-destructive/10"
            onClick={() => onMarkOutcome?.("lost")}
          >
            <XCircle className="w-3.5 h-3.5" />
            Marcar perda
          </Button>
        </div>
      ) : deal.outcome === "won" ? (
        <div className="flex items-center gap-3">
          <Badge className="bg-green-100 text-green-800 border-green-200 gap-1.5 text-sm py-1 px-3">
            <Trophy className="w-3.5 h-3.5" />
            Ganho
          </Badge>
          <Button
            variant="ghost"
            size="sm"
            className="gap-1.5 text-muted-foreground"
            onClick={() => onMarkOutcome?.("open")}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reabrir
          </Button>
        </div>
      ) : (
        <div className="flex items-center gap-3">
          <Badge variant="destructive" className="gap-1.5 text-sm py-1 px-3">
            <XCircle className="w-3.5 h-3.5" />
            Perdido
          </Badge>
          <Button
            variant="ghost"
            size="sm"
            className="gap-1.5 text-muted-foreground"
            onClick={() => onMarkOutcome?.("open")}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reabrir
          </Button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {/* Number */}
        <Card variant="hud" className="border-t-2 border-t-primary">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-1 text-muted-foreground">
              <Hash className="w-3.5 h-3.5" />
              <span className="text-[10px] font-semibold uppercase tracking-[0.12em]">
                numero
              </span>
            </div>
            <p className="font-mono text-lg tabular-nums text-foreground">
              #{deal.id.substring(0, 8).toUpperCase()}
            </p>
          </CardContent>
        </Card>

        {/* Value */}
        <Card variant="hud" className="border-t-2 border-t-primary">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-1 text-muted-foreground">
              <DollarSign className="w-3.5 h-3.5" />
              <span className="text-[10px] font-semibold uppercase tracking-[0.12em]">
                valor total
              </span>
            </div>
            {editingValue ? (
              <div className="flex items-center gap-2">
                <Input
                  type="text"
                  value={valueInput}
                  onChange={e => setValueInput(e.target.value)}
                  className="h-8 text-sm font-mono tabular-nums"
                  placeholder="0,00"
                  autoFocus
                  onKeyDown={e => {
                    if (e.key === "Enter") handleValueSave();
                    if (e.key === "Escape") setEditingValue(false);
                  }}
                  disabled={saving}
                />
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={handleValueSave}
                  disabled={saving}
                  className="h-8"
                >
                  {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : "ok"}
                </Button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setValueInput(String(deal.value ?? 0));
                  setEditingValue(true);
                }}
                className="font-mono text-lg tabular-nums text-foreground hover:text-primary transition-colors text-left w-full"
                aria-label="editar valor do deal"
              >
                {formatCurrency(deal.value)}
              </button>
            )}
          </CardContent>
        </Card>

        {/* Created At */}
        <Card variant="hud" className="border-t-2 border-t-primary">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-1 text-muted-foreground">
              <CalendarDays className="w-3.5 h-3.5" />
              <span className="text-[10px] font-semibold uppercase tracking-[0.12em]">
                criado em
              </span>
            </div>
            <p className="font-mono text-lg tabular-nums text-foreground">{formatDate(deal.created_at)}</p>
          </CardContent>
        </Card>
      </div>

      {/* Pipeline Progress */}
      <Card variant="hud">
        <CardContent className="p-4">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              progresso no pipeline
            </h3>
            {deal.pipeline && (
              <span className="text-xs text-muted-foreground font-mono">
                {deal.pipeline.name}
              </span>
            )}
          </div>
          <DealPipelineProgress
            stages={pipelineStages}
            currentStageId={deal.stage_id}
            onStageClick={handleStageChange}
            disabled={saving}
          />
        </CardContent>
      </Card>

      {/* Sub-tabs */}
      <Tabs defaultValue="products" className="w-full">
        <TabsList className="grid w-full grid-cols-5 h-9">
          <TabsTrigger value="products" className="text-xs">
            Produtos
          </TabsTrigger>
          <TabsTrigger value="custom-fields" className="text-xs">
            Campos
          </TabsTrigger>
          <TabsTrigger value="attachments" className="text-xs">
            Anexos
          </TabsTrigger>
          <TabsTrigger value="history" className="text-xs">
            Histórico
          </TabsTrigger>
          <TabsTrigger value="activities" className="text-xs">
            Atividades
          </TabsTrigger>
        </TabsList>

        {/* Products tab */}
        <TabsContent value="products" className="mt-4">
          <DealProductsSection
            dealId={deal.id}
            dealValue={deal.value}
            onValueChange={async (value) => {
              try {
                await onUpdateDeal({ value });
                onShowToast("Valor do deal atualizado");
              } catch (err) {
                onShowToast(
                  "Erro ao atualizar valor",
                  err instanceof Error ? err.message : "Tente novamente.",
                  "destructive"
                );
              }
            }}
            disabled={saving}
          />

        </TabsContent>

        {/* Custom fields tab */}
        <TabsContent value="custom-fields" className="mt-4">
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground text-center py-8">
              Campos adicionais do deal podem ser configurados nas configurações do pipeline.
            </p>
          </div>
        </TabsContent>

        {/* Attachments tab */}
        <TabsContent value="attachments" className="mt-4 space-y-4">
          {/* Upload area */}
          <label
            htmlFor="file-upload"
            className={cn(
              "flex flex-col items-center justify-center py-8 border-2 border-dashed rounded-lg cursor-pointer",
              "border-border hover:border-primary/50 hover:bg-muted/30 transition-colors",
              uploadingFiles && "opacity-60 pointer-events-none"
            )}
          >
            {uploadingFiles ? (
              <>
                <Loader2 className="w-8 h-8 text-muted-foreground mb-2 animate-spin" />
                <span className="text-sm text-muted-foreground">Enviando...</span>
              </>
            ) : (
              <>
                <Upload className="w-8 h-8 text-muted-foreground mb-2" />
                <span className="text-sm text-muted-foreground">
                  Clique ou arraste arquivos aqui
                </span>
                <span className="text-xs text-muted-foreground mt-1">
                  PDF, imagens, documentos
                </span>
              </>
            )}
            <input
              id="file-upload"
              type="file"
              multiple
              className="hidden"
              onChange={handleFileUpload}
              accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.gif,.txt"
              disabled={uploadingFiles}
            />
          </label>

          {/* File list */}
          {attLoading ? (
            <div className="flex items-center justify-center py-4 text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin mr-2" />
              <span className="text-sm">Carregando anexos...</span>
            </div>
          ) : attachments.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-4 text-muted-foreground">
              <Paperclip className="w-8 h-8 mb-2 opacity-50" />
              <p className="text-sm font-mono">// nenhum anexo</p>
            </div>
          ) : (
            <div className="space-y-2">
              {attachments.map(att => (
                <div
                  key={att.id}
                  className="flex items-center gap-3 p-3 rounded-lg border hover:bg-muted/30 transition-colors group"
                >
                  <FileText className="w-8 h-8 text-muted-foreground shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{att.file_name}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatFileSize(att.file_size_bytes)} - {formatDate(att.created_at)}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground hover:text-primary shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
                    onClick={() => handleDownload(att)}
                    aria-label={`Baixar arquivo ${att.file_name}`}
                  >
                    <Download className="w-4 h-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground hover:text-destructive shrink-0"
                    onClick={() => removeAttachment(att.id)}
                    aria-label={`Remover arquivo ${att.file_name}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        {/* History tab */}
        <TabsContent value="history" className="mt-4">
          <DealHistoryTimeline activities={activities} loading={loading} />
        </TabsContent>

        {/* Activities tab */}
        <TabsContent value="activities" className="mt-4">
          <DealActivitiesSection dealId={deal.id} disabled={saving} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

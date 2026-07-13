import { useState } from "react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { AlertCircle, RefreshCcw } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useDealDetail } from "@/hooks/useDealDetail";
import { DealDetailLeadPanel } from "./DealDetailLeadPanel";
import { DealDetailInfoPanel } from "./DealDetailInfoPanel";
import { DealOutcomeDialog } from "./DealOutcomeDialog";

interface DealDetailSheetProps {
  dealId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function DealDetailSheet({
  dealId,
  open,
  onOpenChange,
}: DealDetailSheetProps) {
  const { toast } = useToast();
  const [outcomeMode, setOutcomeMode] = useState<"won" | "lost" | null>(null);
  const {
    deal,
    tags,
    allTags,
    pipelineStages,
    activities,
    loading,
    error,
    saving,
    fetchDeal,
    updateDeal,
    updateContact,
    addTag,
    removeTag,
    moveDealToStage,
    setOutcome,
  } = useDealDetail(open ? dealId : null);

  const showToast = (
    title: string,
    description?: string,
    variant?: "default" | "destructive"
  ) => {
    toast({
      title,
      description,
      variant: variant || "default",
    });
  };

  // Error state
  if (open && error && !loading) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="right"
          className="w-full p-0 overflow-hidden"
          style={{ maxWidth: "85vw" }}
        >
          <SheetHeader className="sr-only">
            <SheetTitle>Erro ao carregar deal</SheetTitle>
            <SheetDescription>Ocorreu um erro ao carregar os detalhes do deal.</SheetDescription>
          </SheetHeader>
          <div className="flex flex-col items-center justify-center h-full gap-4 p-6">
            <AlertCircle className="w-12 h-12 text-destructive" />
            <h3 className="text-lg font-semibold text-foreground">
              Erro ao carregar deal
            </h3>
            <p className="text-sm text-muted-foreground text-center max-w-md">
              {error}
            </p>
            <Button onClick={fetchDeal} variant="outline">
              <RefreshCcw className="w-4 h-4 mr-2" />
              Tentar novamente
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    );
  }

  // Loading skeleton state
  if (open && loading && !deal) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="right"
          className="w-full p-0 overflow-hidden"
          style={{ maxWidth: "85vw" }}
        >
          <SheetHeader className="sr-only">
            <SheetTitle>Carregando deal</SheetTitle>
            <SheetDescription>Carregando detalhes do deal...</SheetDescription>
          </SheetHeader>
          <div className="flex flex-col md:flex-row h-full">
            {/* Left panel skeleton */}
            <div className="w-full md:w-2/5 border-b md:border-b-0 md:border-r p-6 space-y-6">
              <div className="flex flex-col items-center gap-4">
                <Skeleton className="w-20 h-20 rounded-full" />
                <Skeleton className="h-6 w-40" />
                <Skeleton className="h-4 w-32" />
              </div>
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-40 w-full" />
            </div>
            {/* Right panel skeleton */}
            <div className="flex-1 p-6 space-y-6">
              <div className="grid grid-cols-3 gap-4">
                <Skeleton className="h-24 rounded-lg" />
                <Skeleton className="h-24 rounded-lg" />
                <Skeleton className="h-24 rounded-lg" />
              </div>
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-64 w-full" />
            </div>
          </div>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full p-0 overflow-hidden"
          style={{ maxWidth: "85vw" }}
      >
        <SheetHeader className="sr-only">
          <SheetTitle>
            {deal?.title || "Detalhes do Deal"}
          </SheetTitle>
          <SheetDescription>
            Visualize e edite os detalhes do deal e informações do contato.
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-col md:flex-row h-full">
          {/* Left Panel: Lead/Contact data (~40%) */}
          <div className="w-full md:w-2/5 border-b md:border-b-0 md:border-r border-border/60 bg-muted/30 overflow-hidden">
            <DealDetailLeadPanel
              deal={deal}
              tags={tags}
              allTags={allTags}
              loading={loading}
              saving={saving}
              onUpdateContact={updateContact}
              onAddTag={addTag}
              onRemoveTag={removeTag}
              onShowToast={showToast}
            />
          </div>

          {/* Right Panel: Deal information (~60%) */}
          <div className="flex-1 overflow-hidden">
            <DealDetailInfoPanel
              deal={deal}
              pipelineStages={pipelineStages}
              activities={activities}
              loading={loading}
              saving={saving}
              onUpdateDeal={updateDeal}
              onMoveToStage={moveDealToStage}
              onShowToast={showToast}
              onMarkOutcome={(mode) => {
                if (mode === "open") {
                  setOutcome("open");
                } else {
                  setOutcomeMode(mode);
                }
              }}
            />
          </div>
        </div>

        {deal && (
          <DealOutcomeDialog
            open={!!outcomeMode}
            onOpenChange={(o) => { if (!o) setOutcomeMode(null); }}
            dealId={deal.id}
            dealTitle={deal.title}
            mode={outcomeMode ?? "won"}
            onConfirmed={fetchDeal}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

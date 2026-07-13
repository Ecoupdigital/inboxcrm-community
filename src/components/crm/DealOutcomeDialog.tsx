import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Loader2, Trophy, XCircle } from "lucide-react";
import { useLossReasons } from "@/hooks/useLossReasons";
import { useDeals } from "@/hooks/useDeals";
import { useToast } from "@/hooks/use-toast";

interface DealOutcomeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dealId: string;
  dealTitle: string;
  mode: "won" | "lost";
  onConfirmed?: () => void;
}

export function DealOutcomeDialog({
  open,
  onOpenChange,
  dealId,
  dealTitle,
  mode,
  onConfirmed,
}: DealOutcomeDialogProps) {
  const { lossReasons, loading: reasonsLoading } = useLossReasons();
  const { setDealOutcome } = useDeals();
  const { toast } = useToast();
  const [selectedReasonId, setSelectedReasonId] = useState<string>("");
  const [confirming, setConfirming] = useState(false);

  const hasRequiredReason = lossReasons.some((r) => r.is_required);
  const disableConfirm =
    mode === "lost" &&
    lossReasons.length > 0 &&
    hasRequiredReason &&
    !selectedReasonId;

  const handleConfirm = async () => {
    setConfirming(true);
    try {
      await setDealOutcome(
        dealId,
        mode,
        mode === "lost" ? (selectedReasonId || null) : null
      );
      toast({
        title: `Deal marcado como ${mode === "won" ? "ganho" : "perdido"}`,
        description: `"${dealTitle}" foi atualizado com sucesso.`,
      });
      onOpenChange(false);
      onConfirmed?.();
    } catch (err) {
      toast({
        title: "Erro ao atualizar desfecho",
        description: err instanceof Error ? err.message : "Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setConfirming(false);
    }
  };

  const handleOpenChange = (next: boolean) => {
    if (!confirming) {
      setSelectedReasonId("");
      onOpenChange(next);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent data-testid="deal-outcome-dialog" className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {mode === "won" ? (
              <>
                <Trophy className="w-5 h-5 text-green-500" />
                Marcar como Ganho
              </>
            ) : (
              <>
                <XCircle className="w-5 h-5 text-destructive" />
                Marcar como Perdido
              </>
            )}
          </DialogTitle>
        </DialogHeader>

        <div className="py-2 space-y-4">
          <p className="text-sm text-muted-foreground">
            {mode === "won" ? (
              <>
                Tem certeza que deseja marcar{" "}
                <span className="font-medium text-foreground">"{dealTitle}"</span> como{" "}
                <span className="text-green-600 font-medium">ganho</span>?
              </>
            ) : (
              <>
                Tem certeza que deseja marcar{" "}
                <span className="font-medium text-foreground">"{dealTitle}"</span> como{" "}
                <span className="text-destructive font-medium">perdido</span>?
              </>
            )}
          </p>

          {mode === "lost" && (
            <div className="space-y-2">
              <Label htmlFor="loss-reason">
                Motivo de perda
                {hasRequiredReason && lossReasons.length > 0 && (
                  <span className="text-destructive ml-1">*</span>
                )}
              </Label>

              {reasonsLoading ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Carregando motivos...
                </div>
              ) : lossReasons.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Nenhum motivo configurado. Configure em{" "}
                  <span className="font-medium">Settings &gt; Motivos de perda</span>.
                </p>
              ) : (
                <Select
                  value={selectedReasonId}
                  onValueChange={setSelectedReasonId}
                >
                  <SelectTrigger id="loss-reason" className="w-full">
                    <SelectValue placeholder="Selecione um motivo (opcional)" />
                  </SelectTrigger>
                  <SelectContent>
                    {lossReasons.map((reason) => (
                      <SelectItem key={reason.id} value={reason.id}>
                        {reason.name}
                        {reason.is_required && (
                          <span className="text-destructive ml-1">*</span>
                        )}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              {hasRequiredReason && lossReasons.length > 0 && !selectedReasonId && (
                <p className="text-xs text-muted-foreground">
                  Selecione um motivo para continuar (obrigatório).
                </p>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={confirming}
          >
            Cancelar
          </Button>
          <Button
            data-testid="confirm-outcome"
            onClick={handleConfirm}
            disabled={confirming || disableConfirm}
            variant={mode === "won" ? "default" : "destructive"}
          >
            {confirming && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            {mode === "won" ? "Confirmar ganho" : "Confirmar perda"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * MoveDealsDialog — move 1..N deals para um estágio de QUALQUER pipeline (Fase 89).
 *
 * Caso de uso: migrar leads de um pipeline antigo pro novo (em massa via barra de
 * seleção do CRM) ou mover um deal individual (menu do card / lista). Cascata:
 * escolhe o pipeline destino → estágios recarregam → escolhe o estágio → mover.
 */
import { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Loader2, MoveRight } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { usePipelines } from '@/hooks/usePipelines';
import { useStages } from '@/hooks/useStages';
import { useDeals } from '@/hooks/useDeals';

interface MoveDealsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Deals a mover (1 = individual, N = em massa). */
  dealIds: string[];
  /** Pipeline atual (pré-seleciona a cascata; opcional). */
  currentPipelineId?: string;
  /** Chamado após mover com sucesso (ex: limpar seleção). */
  onMoved?: () => void;
}

export function MoveDealsDialog({
  open,
  onOpenChange,
  dealIds,
  currentPipelineId,
  onMoved,
}: MoveDealsDialogProps) {
  const { toast } = useToast();
  const { pipelines } = usePipelines();
  const { moveDealsToPipeline } = useDeals();

  const [pipelineId, setPipelineId] = useState<string>('');
  const [stageId, setStageId] = useState<string>('');
  const [moving, setMoving] = useState(false);

  // Estágios do pipeline DESTINO (cascata).
  const { stages: targetStages, loading: stagesLoading } = useStages(pipelineId || undefined);

  // Ao abrir, pré-seleciona o pipeline atual e zera o estágio.
  useEffect(() => {
    if (open) {
      setPipelineId(currentPipelineId || '');
      setStageId('');
    }
  }, [open, currentPipelineId]);

  const handlePipelineChange = (v: string) => {
    setPipelineId(v);
    setStageId(''); // pipeline mudou → estágio antigo não vale mais
  };

  const handleMove = async () => {
    if (!pipelineId || !stageId || dealIds.length === 0) return;
    setMoving(true);
    try {
      await moveDealsToPipeline(dealIds, pipelineId, stageId);
      const pName = pipelines.find((p) => p.id === pipelineId)?.name ?? 'pipeline';
      const sName = targetStages.find((s) => s.id === stageId)?.name ?? 'estágio';
      toast({
        title: `${dealIds.length} deal(s) movidos`,
        description: `Agora em "${pName}" → "${sName}".`,
      });
      onOpenChange(false);
      onMoved?.();
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Erro ao mover deals',
        description: String(err),
      });
    } finally {
      setMoving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle>
            Mover {dealIds.length === 1 ? 'deal' : `${dealIds.length} deals`}
          </DialogTitle>
          <DialogDescription>
            Escolha o pipeline e o estágio de destino. Funciona entre pipelines diferentes.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Pipeline de destino</Label>
            <Select value={pipelineId} onValueChange={handlePipelineChange}>
              <SelectTrigger data-testid="move-deals-pipeline">
                <SelectValue placeholder="Selecione o pipeline" />
              </SelectTrigger>
              <SelectContent>
                {pipelines.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                    {p.id === currentPipelineId ? ' (atual)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>Estágio de destino</Label>
            <Select value={stageId} onValueChange={setStageId} disabled={!pipelineId || stagesLoading}>
              <SelectTrigger data-testid="move-deals-stage">
                <SelectValue placeholder={stagesLoading ? 'Carregando...' : 'Selecione o estágio'} />
              </SelectTrigger>
              <SelectContent>
                {targetStages.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {pipelineId && !stagesLoading && targetStages.length === 0 && (
              <p className="text-xs text-muted-foreground">
                Este pipeline não tem estágios. Crie um estágio nele primeiro.
              </p>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={moving}>
            Cancelar
          </Button>
          <Button
            onClick={handleMove}
            disabled={!pipelineId || !stageId || moving}
            data-testid="move-deals-confirm"
          >
            {moving ? (
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            ) : (
              <MoveRight className="w-4 h-4 mr-2" />
            )}
            Mover
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

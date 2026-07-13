import { useMemo, useState } from 'react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { usePipelines } from '@/hooks/usePipelines';
import { useStages } from '@/hooks/useStages';

interface ImportMappingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** pipeline_ids de origem (de outra org) referenciados pela automação importada. */
  pipelineIds: string[];
  /** stage_ids de origem referenciados. */
  stageIds: string[];
  /** Confirma com os mapas origem->destino. Refs deixadas em branco viram unmappedRefs. */
  onConfirm: (maps: { pipelineMap: Record<string, string>; stageMap: Record<string, string> }) => void;
}

const SKIP = '__skip__';
const short = (id: string) => (id.length > 12 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id);

/**
 * Fase 74-05: diálogo de mapeamento de import. Quando uma automação exportada referencia
 * pipelines/stages de OUTRA org, o usuário mapeia cada referência para um pipeline/stage do
 * destino. Referências não mapeadas são preservadas como unmappedRefs (avisadas no toast).
 */
export function ImportMappingDialog({
  open, onOpenChange, pipelineIds, stageIds, onConfirm,
}: ImportMappingDialogProps) {
  const { pipelines } = usePipelines();
  const { stages } = useStages(); // todos os stages da org (sem filtro de pipeline)
  const [pipeMap, setPipeMap] = useState<Record<string, string>>({});
  const [stageMap, setStageMap] = useState<Record<string, string>>({});

  const stagesByPipeline = useMemo(() => {
    const byId = new Map(pipelines.map((p) => [p.id, p.name]));
    return stages.map((s) => ({ ...s, pipelineName: byId.get(s.pipeline_id) ?? '—' }));
  }, [stages, pipelines]);

  const buildAndConfirm = () => {
    const pipelineMap: Record<string, string> = {};
    const sMap: Record<string, string> = {};
    for (const [src, dst] of Object.entries(pipeMap)) if (dst && dst !== SKIP) pipelineMap[src] = dst;
    for (const [src, dst] of Object.entries(stageMap)) if (dst && dst !== SKIP) sMap[src] = dst;
    onConfirm({ pipelineMap, stageMap: sMap });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Mapear pipelines e estágios</DialogTitle>
          <DialogDescription>
            Esta automação referencia pipelines/estágios de outra conta. Escolha os equivalentes nesta organização. O que ficar em branco será importado sem referência.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 max-h-[50vh] overflow-y-auto pr-1">
          {pipelineIds.length > 0 && (
            <div className="space-y-2">
              <Label className="text-xs uppercase text-muted-foreground">Pipelines</Label>
              {pipelineIds.map((src) => (
                <div key={src} className="flex items-center gap-2">
                  <code className="text-xs text-muted-foreground w-28 shrink-0" title={src}>{short(src)}</code>
                  <Select value={pipeMap[src] ?? ''} onValueChange={(v) => setPipeMap((m) => ({ ...m, [src]: v }))}>
                    <SelectTrigger className="flex-1"><SelectValue placeholder="Selecionar pipeline…" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={SKIP}>Não mapear</SelectItem>
                      {pipelines.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>
          )}

          {stageIds.length > 0 && (
            <div className="space-y-2">
              <Label className="text-xs uppercase text-muted-foreground">Estágios</Label>
              {stageIds.map((src) => (
                <div key={src} className="flex items-center gap-2">
                  <code className="text-xs text-muted-foreground w-28 shrink-0" title={src}>{short(src)}</code>
                  <Select value={stageMap[src] ?? ''} onValueChange={(v) => setStageMap((m) => ({ ...m, [src]: v }))}>
                    <SelectTrigger className="flex-1"><SelectValue placeholder="Selecionar estágio…" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={SKIP}>Não mapear</SelectItem>
                      {stagesByPipeline.map((s) => (
                        <SelectItem key={s.id} value={s.id}>{s.name} <span className="text-muted-foreground">· {s.pipelineName}</span></SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button onClick={buildAndConfirm}>Importar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

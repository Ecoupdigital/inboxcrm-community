import { useState } from 'react';
import { FileEdit, Upload, History, Loader2, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger,
} from '@/components/ui/sheet';
import { useToast } from '@/hooks/use-toast';
import type { AutomationVersion } from '@/hooks/useAutomationDraft';

interface DraftPublishControlsProps {
  hasDraft: boolean;
  activeVersion: number;
  isActive: boolean;
  versions: AutomationVersion[];
  startDraft: () => Promise<boolean>;
  publishDraft: () => Promise<number | null>;
  revertVersion: (version: number) => Promise<boolean>;
  /** Recarrega o canvas após troca de modo/versão (fetchNodesAndEdges). */
  onReload: () => Promise<unknown> | void;
}

/**
 * Fase 77: controles de rascunho/publicação de automações. Renderizado SOMENTE quando a
 * flag `automation_draft_publish` está ON (o pai gateia). Backward-compat: sem flag, nada disso aparece.
 */
export function DraftPublishControls({
  hasDraft, activeVersion, isActive, versions,
  startDraft, publishDraft, revertVersion, onReload,
}: DraftPublishControlsProps) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [confirmRevert, setConfirmRevert] = useState<number | null>(null);

  const handleStart = async () => {
    setBusy(true);
    const ok = await startDraft();
    if (ok) { await onReload(); toast({ title: 'Rascunho criado', description: 'Edite à vontade e publique quando terminar.' }); }
    else toast({ title: 'Erro ao criar rascunho', variant: 'destructive' });
    setBusy(false);
  };

  const handlePublish = async () => {
    setBusy(true);
    const v = await publishDraft();
    setConfirmPublish(false);
    if (v != null) { await onReload(); toast({ title: `Publicado como v${v}`, description: 'As execuções passam a usar a nova versão.' }); }
    else toast({ title: 'Erro ao publicar', variant: 'destructive' });
    setBusy(false);
  };

  const handleRevert = async (version: number) => {
    setBusy(true);
    const ok = await revertVersion(version);
    setConfirmRevert(null);
    if (ok) { await onReload(); toast({ title: `Revertido para v${version}` }); }
    else toast({ title: 'Erro ao reverter', variant: 'destructive' });
    setBusy(false);
  };

  return (
    <div className="flex items-center gap-2 border-b bg-muted/30 px-4 py-2">
      {hasDraft ? (
        <>
          <Badge variant="outline" className="border-amber-500 text-amber-600 dark:text-amber-400">
            <FileEdit className="h-3 w-3 mr-1" /> Rascunho não publicado
          </Badge>
          <span className="text-xs text-muted-foreground">Editando rascunho · ativo é v{activeVersion}</span>
          <div className="ml-auto flex items-center gap-2">
            <Button size="sm" onClick={() => setConfirmPublish(true)} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Upload className="h-4 w-4 mr-1" />} Publicar
            </Button>
            <VersionsSheet versions={versions} onRevert={(v) => setConfirmRevert(v)} busy={busy} />
          </div>
        </>
      ) : (
        <>
          <span className="text-xs text-muted-foreground">
            Editando a versão ativa (v{activeVersion}){isActive ? ' · automação no ar' : ''}
          </span>
          <div className="ml-auto flex items-center gap-2">
            {isActive && (
              <Button size="sm" variant="outline" onClick={handleStart} disabled={busy}>
                {busy ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <FileEdit className="h-4 w-4 mr-1" />} Criar rascunho para editar
              </Button>
            )}
            {versions.length > 0 && (
              <VersionsSheet versions={versions} onRevert={(v) => setConfirmRevert(v)} busy={busy} />
            )}
          </div>
        </>
      )}

      <AlertDialog open={confirmPublish} onOpenChange={setConfirmPublish}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Publicar rascunho?</AlertDialogTitle>
            <AlertDialogDescription>
              Publicar substitui a versão ativa v{activeVersion} pela v{activeVersion + 1}. As execuções passam a usar a nova versão imediatamente.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handlePublish} disabled={busy}>Publicar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmRevert != null} onOpenChange={(o) => !o && setConfirmRevert(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reverter para v{confirmRevert}?</AlertDialogTitle>
            <AlertDialogDescription>
              Reverter substitui o fluxo ativo atual pelo conteúdo da v{confirmRevert}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => confirmRevert != null && handleRevert(confirmRevert)} disabled={busy}>Reverter</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function VersionsSheet({ versions, onRevert, busy }: { versions: AutomationVersion[]; onRevert: (v: number) => void; busy: boolean }) {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button size="sm" variant="ghost"><History className="h-4 w-4 mr-1" /> Versões</Button>
      </SheetTrigger>
      <SheetContent>
        <SheetHeader><SheetTitle>Histórico de versões</SheetTitle></SheetHeader>
        <div className="mt-4 space-y-2">
          {versions.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhuma versão publicada ainda.</p>
          ) : (
            versions.map((v) => (
              <div key={v.id} className="flex items-center justify-between rounded-md border p-3">
                <div className="text-sm">
                  <div className="font-medium">v{v.version}</div>
                  <div className="text-xs text-muted-foreground">{new Date(v.published_at).toLocaleString('pt-BR')}</div>
                </div>
                <Button size="sm" variant="outline" onClick={() => onRevert(v.version)} disabled={busy}>
                  <RotateCcw className="h-4 w-4 mr-1" /> Reverter
                </Button>
              </div>
            ))
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

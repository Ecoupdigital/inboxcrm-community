import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AppLayout } from '@/components/layout/AppLayout';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { RefreshCcw, Loader2, FileText, Eye, Plus, Copy, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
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
  useGupshupTemplates,
  syncGupshupTemplates,
  deleteGupshupTemplate,
  type GupshupTemplate,
} from '@/hooks/useGupshupTemplates';
import { useToast } from '@/hooks/use-toast';
import {
  extractParamCount,
  extractTemplateBody,
} from '@/lib/gupshup-utils';

const STATUS_VARIANTS: Record<string, string> = {
  APPROVED: 'bg-green-500/10 text-green-700 border-green-200',
  PENDING: 'bg-yellow-500/10 text-yellow-700 border-yellow-200',
  REJECTED: 'bg-red-500/10 text-red-700 border-red-200',
  DISABLED: 'bg-gray-500/10 text-gray-700 border-gray-200',
  PAUSED: 'bg-orange-500/10 text-orange-700 border-orange-200',
  FLAGGED: 'bg-orange-500/10 text-orange-700 border-orange-200',
};

/** Renderiza o corpo com {{N}} destacado (mesma linguagem visual do picker de envio). */
function renderBodyPreview(body: string) {
  const parts = body.split(/(\{\{\d+\}\})/g);
  return parts.map((part, idx) => {
    const m = part.match(/^\{\{(\d+)\}\}$/);
    if (!m) return <span key={idx}>{part}</span>;
    return (
      <span
        key={idx}
        className="inline-flex items-center justify-center min-w-[1.15rem] h-[1.15rem] rounded-full bg-amber-500/25 text-amber-700 dark:text-amber-300 px-1 text-xs font-semibold align-middle"
      >
        {m[1]}
      </span>
    );
  });
}

export default function GupshupTemplates() {
  const { channelId } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { data: templates, isLoading, refetch } = useGupshupTemplates(channelId ?? null);
  const [search, setSearch] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [preview, setPreview] = useState<GupshupTemplate | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const list = templates || [];
  const filtered = list.filter((t) => t.name.toLowerCase().includes(search.toLowerCase()));
  const confirmDeleteTarget = list.find((t) => t.id === confirmDeleteId) || null;

  async function handleSync() {
    if (!channelId) return;
    setSyncing(true);
    try {
      const r = await syncGupshupTemplates(channelId);
      await refetch();
      toast({
        title: 'Templates sincronizados',
        description: `${r?.synced ?? 0} sincronizados, ${r?.skipped ?? 0} ignorados`,
      });
    } catch (e) {
      toast({ title: 'Erro ao sincronizar', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setSyncing(false);
    }
  }

  async function handleDelete() {
    if (!channelId || !confirmDeleteTarget) return;
    setDeletingId(confirmDeleteTarget.id);
    try {
      await deleteGupshupTemplate(channelId, confirmDeleteTarget.id);
      toast({ title: 'Template excluído' });
      setConfirmDeleteId(null);
      await refetch();
    } catch (e) {
      toast({ title: 'Erro ao excluir template', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <AppLayout title="Templates WhatsApp (Gupshup)">
      <div className="space-y-6">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-[28px] tracking-tight">Templates do canal</h1>
            <p className="text-sm text-muted-foreground">
              Crie, duplique, exclua e sincronize os templates aprovados deste canal Gupshup.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button onClick={() => navigate(`/app/channels/whatsapp-gupshup/${channelId}/templates/new`)}>
              <Plus className="w-4 h-4 mr-2" /> Criar template
            </Button>
            <Button onClick={handleSync} disabled={syncing} variant="outline">
              {syncing ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <RefreshCcw className="w-4 h-4 mr-2" />}
              Sincronizar agora
            </Button>
          </div>
        </div>

        <Input
          placeholder="Buscar por nome..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-sm"
        />

        {isLoading ? (
          <div className="flex items-center justify-center h-64"><Loader2 className="w-8 h-8 animate-spin" /></div>
        ) : filtered.length === 0 ? (
          <Card>
            <CardContent className="p-12 text-center text-muted-foreground">
              Nenhum template encontrado. Clique em "Sincronizar agora" para puxar do Gupshup, ou "Criar template".
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4">
            {filtered.map((t) => {
              const paramCount = extractParamCount(t.components_json);
              return (
                <Card key={t.id}>
                  <CardContent className="p-4 flex items-start justify-between gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <FileText className="w-4 h-4 text-muted-foreground shrink-0" />
                        <span className="font-mono font-medium truncate">{t.name}</span>
                        <Badge variant="outline">{t.language}</Badge>
                        <Badge variant="outline">{t.category.toLowerCase()}</Badge>
                        <Badge variant="outline" className={STATUS_VARIANTS[t.status]}>{t.status}</Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {paramCount} variável(is) · sincronizado {new Date(t.last_synced_at).toLocaleString('pt-BR')}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                      <Button variant="outline" size="sm" onClick={() => setPreview(t)}>
                        <Eye className="w-3.5 h-3.5 mr-1.5" /> Ver
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          navigate(`/app/channels/whatsapp-gupshup/${channelId}/templates/duplicate/${t.id}`)
                        }
                      >
                        <Copy className="w-3.5 h-3.5 mr-1.5" /> Duplicar
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        onClick={() => setConfirmDeleteId(t.id)}
                      >
                        <Trash2 className="w-3.5 h-3.5 mr-1.5" /> Excluir
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}

        {/* Preview */}
        <Dialog open={!!preview} onOpenChange={() => setPreview(null)}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>{preview?.name} ({preview?.language})</DialogTitle>
            </DialogHeader>
            {preview && (
              <div className="space-y-3 text-sm">
                <div className="flex flex-wrap gap-2">
                  <Badge variant="outline">{preview.category.toLowerCase()}</Badge>
                  <Badge variant="outline" className={STATUS_VARIANTS[preview.status]}>{preview.status}</Badge>
                </div>
                <div className="rounded-md border bg-muted/40 p-3 whitespace-pre-wrap leading-relaxed">
                  {(() => {
                    const body = extractTemplateBody(preview.components_json);
                    return body
                      ? renderBodyPreview(body)
                      : <span className="text-muted-foreground">Sem corpo de texto legível neste template.</span>;
                  })()}
                </div>
              </div>
            )}
          </DialogContent>
        </Dialog>

        {/* Confirmar exclusão */}
        <AlertDialog open={!!confirmDeleteId} onOpenChange={(open) => !open && setConfirmDeleteId(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Excluir template?</AlertDialogTitle>
              <AlertDialogDescription>
                O template será apagado no Gupshup e não poderá mais ser enviado. O nome de um template
                aprovado fica bloqueado por ~30 dias na Meta após a exclusão.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={!!deletingId}>Cancelar</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleDelete}
                disabled={!!deletingId}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                {deletingId ? 'Excluindo...' : 'Excluir'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </AppLayout>
  );
}

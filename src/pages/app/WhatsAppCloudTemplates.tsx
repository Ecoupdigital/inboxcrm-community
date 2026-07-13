import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AppLayout } from '@/components/layout/AppLayout';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { RefreshCcw, Loader2, FileText, Eye, Plus, Pencil, Trash2, Copy } from 'lucide-react';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useWhatsAppCloudTemplates, WaclTemplate } from '@/hooks/useWhatsAppCloudTemplates';
import { useWhatsAppCloudTemplateDrafts } from '@/hooks/useWhatsAppCloudTemplateDrafts';
import { useWhatsAppCloud } from '@/hooks/useWhatsAppCloud';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';

const STATUS_VARIANTS: Record<string, string> = {
  APPROVED: 'bg-green-500/10 text-green-700 border-green-200',
  PENDING: 'bg-yellow-500/10 text-yellow-700 border-yellow-200',
  REJECTED: 'bg-red-500/10 text-red-700 border-red-200',
  DISABLED: 'bg-gray-500/10 text-gray-700 border-gray-200',
  PAUSED: 'bg-orange-500/10 text-orange-700 border-orange-200',
};

const EDITABLE_STATUSES = ['APPROVED', 'REJECTED', 'PAUSED'];

export default function WhatsAppCloudTemplates() {
  const { channelId } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { templates, loading, refetch } = useWhatsAppCloudTemplates(channelId);
  const { drafts, loading: loadingDrafts, deleteDraft } = useWhatsAppCloudTemplateDrafts(channelId);
  const { syncTemplates } = useWhatsAppCloud();
  const [search, setSearch] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [preview, setPreview] = useState<WaclTemplate | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteDraftId, setConfirmDeleteDraftId] = useState<string | null>(null);
  const [deletingDraftId, setDeletingDraftId] = useState<string | null>(null);

  const filtered = templates.filter(t => t.name.toLowerCase().includes(search.toLowerCase()));
  const confirmDeleteTarget = templates.find((t) => t.id === confirmDeleteId) || null;

  async function handleSync() {
    if (!channelId) return;
    setSyncing(true);
    await syncTemplates(channelId);
    await refetch();
    setSyncing(false);
  }

  async function handleDelete() {
    if (!channelId || !confirmDeleteTarget) return;
    setDeletingId(confirmDeleteTarget.id);
    try {
      const { data, error } = await supabase.functions.invoke('whatsapp-cloud-template-manage', {
        body: { action: 'delete', channel_id: channelId, template_id: confirmDeleteTarget.id },
      });
      if (error) throw error;
      const result = data as { success?: boolean; error?: string } | null;
      if (result?.error) throw new Error(result.error);
      toast({ title: 'Template excluído' });
      setConfirmDeleteId(null);
      await refetch();
    } catch (err) {
      // FunctionsHttpError esconde o body do 4xx/5xx; ler o JSON real (padrão do repo).
      let message = err instanceof Error ? err.message : String(err);
      try {
        const ctx = (err as { context?: { json?: () => Promise<{ error?: string }> } }).context;
        if (ctx && typeof ctx.json === 'function') {
          const body = await ctx.json();
          if (body?.error) message = body.error;
        }
      } catch {
        // mantém a mensagem padrão
      }
      toast({ title: 'Erro ao excluir template', description: message, variant: 'destructive' });
    } finally {
      setDeletingId(null);
    }
  }

  async function handleDeleteDraft() {
    if (!confirmDeleteDraftId) return;
    setDeletingDraftId(confirmDeleteDraftId);
    try {
      await deleteDraft(confirmDeleteDraftId);
      toast({ title: 'Rascunho excluído' });
      setConfirmDeleteDraftId(null);
    } catch (err) {
      toast({
        title: 'Erro ao excluir rascunho',
        description: err instanceof Error ? err.message : String(err),
        variant: 'destructive',
      });
    } finally {
      setDeletingDraftId(null);
    }
  }

  return (
    <AppLayout title="Templates WhatsApp Oficial">
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-[28px] tracking-tight">Templates do canal</h1>
            <p className="text-sm text-muted-foreground">Crie, edite e sincronize os templates Meta deste canal.</p>
          </div>
          <div className="flex items-center gap-2">
            <Button onClick={() => navigate(`/app/channels/whatsapp-cloud/${channelId}/templates/new`)}>
              <Plus className="w-4 h-4 mr-2" /> Criar template
            </Button>
            <Button onClick={handleSync} disabled={syncing} variant="outline">
              {syncing ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <RefreshCcw className="w-4 h-4 mr-2" />}
              Sincronizar agora
            </Button>
          </div>
        </div>

        <Tabs defaultValue="templates" className="space-y-4">
          <TabsList>
            <TabsTrigger value="templates">Templates</TabsTrigger>
            <TabsTrigger value="rascunhos">
              Rascunhos{drafts.length > 0 ? ` (${drafts.length})` : ''}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="templates" className="space-y-4">
            <Input placeholder="Buscar por nome..." value={search} onChange={(e) => setSearch(e.target.value)} className="max-w-sm" />

            {loading ? (
              <div className="flex items-center justify-center h-64"><Loader2 className="w-8 h-8 animate-spin" /></div>
            ) : filtered.length === 0 ? (
              <Card><CardContent className="p-12 text-center text-muted-foreground">Nenhum template encontrado.</CardContent></Card>
            ) : (
              <div className="grid gap-4">
                {filtered.map(t => (
                  <Card key={t.id}>
                    <CardContent className="p-4 flex items-start justify-between gap-4">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <FileText className="w-4 h-4 text-muted-foreground" />
                          <span className="font-mono font-medium">{t.name}</span>
                          <Badge variant="outline">{t.language}</Badge>
                          <Badge variant="outline">{t.category}</Badge>
                          <Badge variant="outline" className={STATUS_VARIANTS[t.status]}>{t.status}</Badge>
                        </div>
                        {t.rejection_reason && (
                          <p className="text-xs text-destructive whitespace-pre-wrap">Motivo Meta: {t.rejection_reason}</p>
                        )}
                        <p className="text-xs text-muted-foreground">
                          {t.variable_count} variavel(is) | atualizado {new Date(t.updated_at).toLocaleString('pt-BR')}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Button variant="outline" size="sm" onClick={() => setPreview(t)}>
                          <Eye className="w-3.5 h-3.5 mr-1.5" /> Ver
                        </Button>
                        {EDITABLE_STATUSES.includes(t.status) && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => navigate(`/app/channels/whatsapp-cloud/${channelId}/templates/edit/${t.id}`)}
                          >
                            <Pencil className="w-3.5 h-3.5 mr-1.5" /> Editar
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => navigate(`/app/channels/whatsapp-cloud/${channelId}/templates/duplicate/${t.id}`)}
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
                ))}
              </div>
            )}
          </TabsContent>

          <TabsContent value="rascunhos" className="space-y-4">
            {loadingDrafts ? (
              <div className="flex items-center justify-center h-32"><Loader2 className="w-8 h-8 animate-spin" /></div>
            ) : drafts.length === 0 ? (
              <Card><CardContent className="p-12 text-center text-muted-foreground">Nenhum rascunho salvo.</CardContent></Card>
            ) : (
              <div className="grid gap-4">
                {drafts.map((d) => (
                  <Card key={d.id}>
                    <CardContent className="p-4 flex items-start justify-between gap-4">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <FileText className="w-4 h-4 text-muted-foreground" />
                          <span className="font-mono font-medium">{d.name || '(rascunho sem nome)'}</span>
                          <Badge variant="outline">{d.language}</Badge>
                          <Badge variant="outline">{d.category}</Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          atualizado {new Date(d.updated_at).toLocaleString('pt-BR')}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => navigate(`/app/channels/whatsapp-cloud/${channelId}/templates/new?draftId=${d.id}`)}
                        >
                          Carregar
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          onClick={() => setConfirmDeleteDraftId(d.id)}
                        >
                          <Trash2 className="w-3.5 h-3.5 mr-1.5" /> Excluir
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </TabsContent>
        </Tabs>

        <Dialog open={!!preview} onOpenChange={() => setPreview(null)}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>{preview?.name} ({preview?.language})</DialogTitle>
            </DialogHeader>
            {preview && (
              <div className="space-y-3 text-sm">
                {preview.components.map((c, i) => (
                  <div key={i} className="border rounded p-3 bg-muted/40">
                    <div className="text-xs font-mono text-muted-foreground mb-1">// {c.type} {c.format ? `(${c.format})` : ''}</div>
                    <div className="whitespace-pre-wrap">{c.text || JSON.stringify(c, null, 2)}</div>
                  </div>
                ))}
                {preview.variable_names?.length > 0 && (
                  <div>
                    <div className="text-xs text-muted-foreground mb-1">Variaveis:</div>
                    <div className="flex flex-wrap gap-1">
                      {preview.variable_names.map(v => <Badge key={v} variant="secondary">{`{{${v}}}`}</Badge>)}
                    </div>
                  </div>
                )}
              </div>
            )}
          </DialogContent>
        </Dialog>

        <AlertDialog open={!!confirmDeleteId} onOpenChange={(open) => !open && setConfirmDeleteId(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Excluir template?</AlertDialogTitle>
              <AlertDialogDescription>
                O template será apagado na Meta e não poderá ser usado em envios. O nome de um template aprovado
                fica bloqueado por 30 dias após a exclusão.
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

        <AlertDialog open={!!confirmDeleteDraftId} onOpenChange={(open) => !open && setConfirmDeleteDraftId(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Excluir rascunho?</AlertDialogTitle>
              <AlertDialogDescription>
                O rascunho será apagado e não poderá ser recuperado.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={!!deletingDraftId}>Cancelar</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleDeleteDraft}
                disabled={!!deletingDraftId}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                {deletingDraftId ? 'Excluindo...' : 'Excluir'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </AppLayout>
  );
}

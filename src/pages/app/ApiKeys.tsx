import { useState } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog';
import { Key, Plus, Trash2, Copy, Webhook } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { useApiKeys } from '@/hooks/useApiKeys';
import { useOrgWebhooks, WEBHOOK_EVENTS } from '@/hooks/useOrgWebhooks';
import { useToast } from '@/hooks/use-toast';

/**
 * Fase 76-08 (UI): gerenciamento de API keys da API pública REST + webhooks de saída.
 */
export default function ApiKeys() {
  const { keys, loading, createKey, revokeKey } = useApiKeys();
  const { webhooks, loading: whLoading, createWebhook, toggleWebhook, deleteWebhook } = useOrgWebhooks();
  const { toast } = useToast();
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [whUrl, setWhUrl] = useState('');
  const [whEvent, setWhEvent] = useState<string>(WEBHOOK_EVENTS[0]);
  const [whSaving, setWhSaving] = useState(false);

  const handleCreateWebhook = async () => {
    const url = whUrl.trim();
    if (!/^https:\/\/.+/i.test(url)) {
      toast({ title: 'URL inválida', description: 'Use uma URL https:// pública.', variant: 'destructive' });
      return;
    }
    setWhSaving(true);
    const ok = await createWebhook(url, whEvent);
    setWhSaving(false);
    if (ok) { setWhUrl(''); toast({ title: 'Webhook adicionado' }); }
    else toast({ title: 'Erro ao adicionar webhook', variant: 'destructive' });
  };

  const handleCreate = async () => {
    if (!name.trim()) {
      toast({ title: 'Informe um nome', variant: 'destructive' });
      return;
    }
    setCreating(true);
    const k = await createKey(name.trim());
    setCreating(false);
    if (k) {
      setNewKey(k);
      setName('');
    } else {
      toast({ title: 'Erro ao gerar a key', variant: 'destructive' });
    }
  };

  const copy = (s: string) => {
    navigator.clipboard?.writeText(s).then(() => toast({ title: 'Copiado' })).catch(() => {});
  };

  return (
    <AppLayout title="API pública">
      <div className="space-y-6 max-w-3xl">
        <Card variant="hud">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base"><Key className="h-5 w-5" /> API keys</CardTitle>
            <p className="text-xs text-muted-foreground font-mono">
              // Use no header: Authorization: Bearer &lt;key&gt;. Endpoints: GET /public-api/contacts, /public-api/deals
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex gap-2">
              <Input placeholder="Nome da key (ex: integração ERP)" value={name} onChange={(e) => setName(e.target.value)} />
              <Button onClick={handleCreate} disabled={creating}>
                <Plus className="h-4 w-4 mr-2" /> Gerar
              </Button>
            </div>

            <div className="space-y-2">
              {loading ? (
                <div className="text-sm text-muted-foreground">Carregando...</div>
              ) : keys.length === 0 ? (
                <div className="text-sm text-muted-foreground text-center py-6">Nenhuma API key. Gere a primeira acima.</div>
              ) : (
                keys.map((k) => (
                  <div key={k.id} className="flex items-center justify-between rounded-md border p-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate">{k.name}</div>
                      <div className="text-xs text-muted-foreground font-mono">
                        {k.key_prefix}••• · {k.scopes.join(', ')}
                        {k.last_used_at && ` · último uso ${new Date(k.last_used_at).toLocaleDateString('pt-BR')}`}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {k.is_active ? <Badge variant="outline" className="text-success">Ativa</Badge> : <Badge variant="secondary">Revogada</Badge>}
                      {k.is_active && (
                        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={async () => {
                          if (await revokeKey(k.id)) toast({ title: 'Key revogada' });
                        }} aria-label="Revogar">
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        <Card variant="hud">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base"><Webhook className="h-5 w-5" /> Webhooks de saída</CardTitle>
            <p className="text-xs text-muted-foreground font-mono">
              // POST https em cada evento. Payload: {'{ event, org_id, data, sent_at }'}. Header X-Webhook-Event.
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input placeholder="https://seu-endpoint.com/webhook" value={whUrl} onChange={(e) => setWhUrl(e.target.value)} className="flex-1" />
              <Select value={whEvent} onValueChange={setWhEvent}>
                <SelectTrigger className="sm:w-56"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {WEBHOOK_EVENTS.map((ev) => <SelectItem key={ev} value={ev}>{ev}</SelectItem>)}
                </SelectContent>
              </Select>
              <Button onClick={handleCreateWebhook} disabled={whSaving}>
                <Plus className="h-4 w-4 mr-2" /> Adicionar
              </Button>
            </div>

            <div className="space-y-2">
              {whLoading ? (
                <div className="text-sm text-muted-foreground">Carregando...</div>
              ) : webhooks.length === 0 ? (
                <div className="text-sm text-muted-foreground text-center py-6">Nenhum webhook. Adicione um endpoint acima.</div>
              ) : (
                webhooks.map((w) => (
                  <div key={w.id} className="flex items-center justify-between rounded-md border p-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate">{w.url}</div>
                      <div className="text-xs text-muted-foreground font-mono">{w.event}</div>
                    </div>
                    <div className="flex items-center gap-3">
                      <Switch checked={w.is_active} onCheckedChange={(v) => toggleWebhook(w.id, v)} aria-label="Ativar webhook" />
                      <Button variant="ghost" size="icon" className="h-8 w-8" onClick={async () => {
                        if (await deleteWebhook(w.id)) toast({ title: 'Webhook removido' });
                      }} aria-label="Remover">
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Key gerada — exibida UMA vez */}
      <Dialog open={!!newKey} onOpenChange={(o) => !o && setNewKey(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>API key gerada</DialogTitle>
            <DialogDescription>Copie agora — ela não será exibida novamente.</DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2">
            <Input readOnly value={newKey ?? ''} className="font-mono text-xs" />
            <Button variant="outline" size="icon" onClick={() => newKey && copy(newKey)}><Copy className="h-4 w-4" /></Button>
          </div>
          <DialogFooter>
            <Button onClick={() => setNewKey(null)}>Entendi</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}

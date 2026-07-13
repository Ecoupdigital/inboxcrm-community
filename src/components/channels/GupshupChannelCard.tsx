import { useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Phone, CheckCircle2, RefreshCcw, Settings, FileText, Loader2 } from 'lucide-react';
import { type Channel } from '@/hooks/useChannels';
import { syncGupshupTemplates } from '@/hooks/useGupshupTemplates';
import { useToast } from '@/hooks/use-toast';
import { useNavigate } from 'react-router-dom';

interface Props {
  channel: Channel;
  onToggleStatus: (id: string, isActive: boolean) => Promise<void>;
  onEdit: (channel: Channel) => void;
  onDelete: (id: string) => void;
}

interface GupshupConfigJson {
  app_name?: string;
  phone_number?: string;
  app_id?: string;
}

export function GupshupChannelCard({ channel, onToggleStatus, onEdit, onDelete }: Props) {
  const [syncing, setSyncing] = useState(false);
  const cfg = (channel.config_json || {}) as GupshupConfigJson;
  const { toast } = useToast();
  const navigate = useNavigate();

  async function handleSync() {
    setSyncing(true);
    try {
      const r = await syncGupshupTemplates(channel.id);
      toast({
        title: 'Templates sincronizados',
        description: `${r?.synced ?? 0} sincronizados, ${r?.skipped ?? 0} ignorados`,
      });
    } catch (e) {
      toast({
        title: 'Erro ao sincronizar',
        description: (e as Error).message,
        variant: 'destructive',
      });
    } finally {
      setSyncing(false);
    }
  }

  return (
    <Card variant="hud">
      <CardContent className="p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-green-600 shrink-0" />
              <span className="text-sm font-mono text-muted-foreground">// WhatsApp Oficial (Gupshup)</span>
            </div>
            <h3 className="text-base font-semibold truncate">
              {channel.name || cfg.app_name || 'WhatsApp Gupshup'}
            </h3>
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Phone className="w-3.5 h-3.5" />
              <span>{cfg.phone_number || '—'}</span>
            </div>
          </div>
          <Switch
            checked={channel.is_active}
            onCheckedChange={(v) => onToggleStatus(channel.id, v)}
            aria-label={channel.is_active ? 'desativar canal' : 'ativar canal'}
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <Badge variant="outline">Gupshup BSP</Badge>
          {cfg.app_name && <Badge variant="outline">app: {cfg.app_name}</Badge>}
        </div>

        <div className="flex flex-wrap gap-2 pt-2 border-t">
          <Button size="sm" variant="outline" onClick={handleSync} disabled={syncing}>
            {syncing ? (
              <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
            ) : (
              <RefreshCcw className="w-3.5 h-3.5 mr-1.5" />
            )}
            Sync templates
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigate(`/app/channels/whatsapp-gupshup/${channel.id}/templates`)}
          >
            <FileText className="w-3.5 h-3.5 mr-1.5" /> Templates
          </Button>
          <Button size="sm" variant="outline" onClick={() => onEdit(channel)}>
            <Settings className="w-3.5 h-3.5 mr-1.5" /> Configurar
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => onDelete(channel.id)}
            className="text-destructive hover:text-destructive"
          >
            Remover
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

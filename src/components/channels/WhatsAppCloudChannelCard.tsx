import { useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Phone, CheckCircle2, RefreshCcw, Power, FileText, Loader2 } from 'lucide-react';
import { type Channel } from '@/hooks/useChannels';
import { useWhatsAppCloud } from '@/hooks/useWhatsAppCloud';
import { useNavigate } from 'react-router-dom';

interface Props {
  channel: Channel;
  onToggleStatus: (id: string, isActive: boolean) => Promise<void>;
  onReconnect: (channel: Channel) => void;
  onDelete: (id: string) => void;
}

interface ChannelConfigJson {
  verified_name?: string;
  display_phone_number?: string;
  quality_rating?: string;
  messaging_limit_tier?: string;
  subscribe_error?: string | null;
}

const QUALITY_COLORS: Record<string, string> = {
  GREEN: 'bg-green-500/10 text-green-700 border-green-200',
  YELLOW: 'bg-yellow-500/10 text-yellow-700 border-yellow-200',
  RED: 'bg-red-500/10 text-red-700 border-red-200',
  UNKNOWN: 'bg-muted text-muted-foreground border-border',
};

const TIER_LABELS: Record<string, string> = {
  TIER_1K: '1K conversas/24h',
  TIER_10K: '10K conversas/24h',
  TIER_100K: '100K conversas/24h',
  TIER_UNLIMITED: 'Ilimitado',
};

export function WhatsAppCloudChannelCard({ channel, onToggleStatus, onReconnect, onDelete }: Props) {
  const [syncing, setSyncing] = useState(false);
  const cfg = (channel.config_json || {}) as ChannelConfigJson;
  const { syncTemplates } = useWhatsAppCloud();
  const navigate = useNavigate();

  async function handleSync() {
    setSyncing(true);
    await syncTemplates(channel.id);
    setSyncing(false);
  }

  const qualityKey = cfg.quality_rating || 'UNKNOWN';
  const qualityClass = QUALITY_COLORS[qualityKey] ?? QUALITY_COLORS.UNKNOWN;

  return (
    <Card variant="hud">
      <CardContent className="p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-green-600 shrink-0" />
              <span className="text-sm font-mono text-muted-foreground">// WhatsApp Oficial</span>
            </div>
            <h3 className="text-base font-semibold truncate">
              {cfg.verified_name || 'WhatsApp Oficial'}
            </h3>
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Phone className="w-3.5 h-3.5" />
              <span>{cfg.display_phone_number || '—'}</span>
            </div>
          </div>
          <Switch
            checked={channel.is_active}
            onCheckedChange={(v) => onToggleStatus(channel.id, v)}
            aria-label={channel.is_active ? 'desativar canal' : 'ativar canal'}
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <Badge variant="outline" className={qualityClass}>
            Qualidade: {qualityKey}
          </Badge>
          <Badge variant="outline">
            {TIER_LABELS[cfg.messaging_limit_tier ?? ''] ?? cfg.messaging_limit_tier ?? '—'}
          </Badge>
          {cfg.subscribe_error && (
            <Badge variant="destructive">Webhook nao registrado</Badge>
          )}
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
            onClick={() => navigate(`/app/channels/whatsapp-cloud/${channel.id}/templates`)}
          >
            <FileText className="w-3.5 h-3.5 mr-1.5" /> Templates
          </Button>
          <Button size="sm" variant="outline" onClick={() => onReconnect(channel)}>
            <Power className="w-3.5 h-3.5 mr-1.5" /> Reconectar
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

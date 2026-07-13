import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { StatusDot } from '@/components/ui/status-dot';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { MessageSquare, Mail, Phone, MoreHorizontal, Settings, Trash2, Instagram, RefreshCw, Unplug, Download } from 'lucide-react';
import { Channel } from '@/hooks/useChannels';

interface ChannelCardProps {
  channel: Channel;
  onEdit: (channel: Channel) => void;
  onDelete: (id: string) => void;
  onToggleStatus: (id: string, status: boolean) => void;
  onReconnect?: (channel: Channel) => void;
  onDisconnect?: (channel: Channel) => void;
  onImportHistory?: (channel: Channel) => void;
}

const getChannelIcon = (type: string) => {
  switch (type.toLowerCase()) {
    case 'whatsapp':
      return <MessageSquare className="h-5 w-5 text-success" />;
    case 'instagram':
    case 'ig':
      return <Instagram className="h-5 w-5 text-info" />;
    case 'email':
      return <Mail className="h-5 w-5 text-info" />;
    case 'sms':
      return <Phone className="h-5 w-5 text-primary" />;
    default:
      return <MessageSquare className="h-5 w-5 text-muted-foreground" />;
  }
};

export function ChannelCard({ channel, onEdit, onDelete, onToggleStatus, onReconnect, onDisconnect, onImportHistory }: ChannelCardProps) {
  const isUazApi = channel.provider === 'UazAPI' && channel.type === 'whatsapp';
  const connectionStatus = (channel.config_json as Record<string, unknown>)?.connection_status as string | undefined;

  // Para canais UazAPI, usar connection_status real; para outros, usar is_active
  const statusVariant: 'connected' | 'disconnected' | 'error' | 'warning' = isUazApi && connectionStatus
    ? connectionStatus === 'connected' ? 'connected'
      : connectionStatus === 'connecting' ? 'warning'
      : 'disconnected'
    : channel.is_active ? 'connected' : 'disconnected';

  const statusLabel = isUazApi && connectionStatus
    ? connectionStatus === 'connected' ? 'conectado'
      : connectionStatus === 'connecting' ? 'conectando...'
      : 'desconectado'
    : channel.is_active ? 'conectado' : 'desconectado';

  const showReconnectButton = isUazApi && connectionStatus === 'disconnected';
  const showDisconnectOption = isUazApi && connectionStatus === 'connected';

  return (
    <Card variant="hud" className="transition-colors hover:border-primary/40">
      <CardContent className="p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-md bg-muted/40 border border-border/60 flex items-center justify-center shrink-0">
              {getChannelIcon(channel.type)}
            </div>
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground font-mono">
                {channel.type}
              </div>
              <div className="text-base text-foreground tracking-tight truncate">
                {(isUazApi && (channel.config_json as Record<string, unknown>)?.instance_name as string) || channel.provider}
              </div>
            </div>
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" aria-label="mais opcoes">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => onEdit(channel)}>
                <Settings className="h-4 w-4 mr-2" />
                configurar
              </DropdownMenuItem>
              {showDisconnectOption && onImportHistory && (
                <DropdownMenuItem
                  onClick={() => onImportHistory(channel)}
                 
                >
                  <Download className="h-4 w-4 mr-2" />
                  importar historico
                </DropdownMenuItem>
              )}
              {showDisconnectOption && onDisconnect && (
                <DropdownMenuItem
                  onClick={() => onDisconnect(channel)}
                  className="text-warning focus:text-warning"
                >
                  <Unplug className="h-4 w-4 mr-2" />
                  desconectar
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => onDelete(channel.id)}
                className="text-destructive focus:text-destructive"
              >
                <Trash2 className="h-4 w-4 mr-2" />
                remover
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div className="flex items-center justify-between gap-3 pt-1">
          <StatusDot status={statusVariant} size="sm" label={statusLabel} pulse={statusVariant === 'connected'} />

          <div className="flex items-center gap-2">
            {showReconnectButton && onReconnect ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => onReconnect(channel)}
                className="h-7 text-xs"
              >
                <RefreshCw className="h-3 w-3 mr-1" />
                reconectar
              </Button>
            ) : (
              <>
                <label
                  htmlFor={`channel-${channel.id}`}
                  className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground cursor-pointer"
                >
                  {channel.is_active ? 'ativo' : 'inativo'}
                </label>
                <Switch
                  id={`channel-${channel.id}`}
                  checked={channel.is_active}
                  onCheckedChange={(checked) => onToggleStatus(channel.id, checked)}
                  aria-label={channel.is_active ? 'desativar canal' : 'ativar canal'}
                />
              </>
            )}
          </div>
        </div>

        <div className="border-t border-border/50 pt-3 text-[11px] font-mono tabular-nums text-muted-foreground space-y-1">
          <div>criado: {new Date(channel.created_at).toLocaleDateString('pt-BR')}</div>
          {isUazApi && (channel.config_json as Record<string, unknown>)?.instance_name && (
            <div>instância: {(channel.config_json as Record<string, unknown>).instance_name as string}</div>
          )}
          {channel.config_json && Object.keys(channel.config_json).length > 0 && !isUazApi && (
            <div>
              config: {Object.keys(channel.config_json).length} parâmetros
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

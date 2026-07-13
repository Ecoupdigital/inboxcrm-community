import React, { useState } from 'react';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { StatusDot } from '@/components/ui/status-dot';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu';
import {
  MoreHorizontal,
  Play,
  Pause,
  Square,
  Edit,
  Trash2,
  BarChart3,
  Clock,
  Users,
  CheckCircle,
  XCircle,
  Eye,
  MessageSquare,
  Copy
} from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import type { Campaign } from '@/types/campaigns';
import { CAMPAIGN_STATUS_CONFIG } from '@/types/campaigns';
import { PermissionButton } from '@/components/permissions/PermissionGuard';

interface CampaignCardProps {
  campaign: Campaign;
  onEdit: (campaign: Campaign) => void;
  onDelete: (campaign: Campaign) => void;
  onStart: (campaign: Campaign) => void;
  onPause: (campaign: Campaign) => void;
  onResume: (campaign: Campaign) => void;
  onCancel: (campaign: Campaign) => void;
  onViewStats: (campaign: Campaign) => void;
  onClone?: (campaign: Campaign) => void;
}

type StatusDotVariant = 'connected' | 'disconnected' | 'error' | 'warning' | 'info' | 'neutral';

const STATUS_DOT_MAP: Record<string, StatusDotVariant> = {
  running: 'connected',
  starting: 'warning',
  paused: 'warning',
  scheduled: 'info',
  draft: 'neutral',
  completed: 'info',
  cancelled: 'error',
};

export const CampaignCard = React.memo(function CampaignCard({
  campaign,
  onEdit,
  onDelete,
  onStart,
  onPause,
  onResume,
  onCancel,
  onViewStats,
  onClone,
}: CampaignCardProps) {
  const [isLoading, setIsLoading] = useState(false);

  const statusConfig = CAMPAIGN_STATUS_CONFIG[campaign.status];

  const handleAction = async (action: () => void | Promise<void>) => {
    setIsLoading(true);
    try {
      await action();
    } finally {
      setIsLoading(false);
    }
  };

  const formatDate = (dateString?: string) => {
    if (!dateString) return 'não definido';
    return formatDistanceToNow(new Date(dateString), {
      addSuffix: true,
      locale: ptBR
    });
  };

  const getProgressPercentage = () => {
    if (campaign.total_contacts === 0) return 0;
    return Math.round((campaign.sent_count / campaign.total_contacts) * 100);
  };

  const canStart = campaign.status === 'draft' || campaign.status === 'scheduled';
  const canPause = campaign.status === 'running';
  const canResume = campaign.status === 'paused';
  const canCancel = ['running', 'starting', 'paused', 'scheduled'].includes(campaign.status);
  const canEdit = campaign.status === 'draft' || campaign.status === 'scheduled';

  const statusVariant = STATUS_DOT_MAP[campaign.status] || 'neutral';

  return (
    <Card variant="hud" className="transition-colors hover:border-primary/40">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="text-base text-foreground tracking-tight truncate">
                {campaign.name}
              </div>
              {/* Fase 27-07: badge "Template" */}
              {campaign.is_template && (
                <span
                  className="text-[9px] uppercase tracking-[0.12em] font-mono px-1.5 py-0.5 rounded border border-primary/40 bg-primary/10 text-primary-accessible"
                >
                  template
                </span>
              )}
            </div>
            {campaign.description && (
              <p className="text-xs text-muted-foreground line-clamp-2 font-mono">
                {campaign.description}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <StatusDot
              status={statusVariant}
              size="sm"
              label={(statusConfig?.label || campaign.status).toLowerCase()}
              pulse={campaign.status === 'running'}
            />

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" disabled={isLoading} aria-label="mais opcoes">
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {canStart && (
                  <PermissionButton permission="campaigns.send">
                    <DropdownMenuItem onClick={() => handleAction(() => onStart(campaign))}>
                      <Play className="h-4 w-4 mr-2" />
                      iniciar
                    </DropdownMenuItem>
                  </PermissionButton>
                )}

                {canPause && (
                  <PermissionButton permission="campaigns.pause">
                    <DropdownMenuItem onClick={() => handleAction(() => onPause(campaign))}>
                      <Pause className="h-4 w-4 mr-2" />
                      pausar
                    </DropdownMenuItem>
                  </PermissionButton>
                )}

                {canResume && (
                  <PermissionButton permission="campaigns.resume">
                    <DropdownMenuItem onClick={() => handleAction(() => onResume(campaign))}>
                      <Play className="h-4 w-4 mr-2" />
                      retomar
                    </DropdownMenuItem>
                  </PermissionButton>
                )}

                {canCancel && (
                  <PermissionButton permission="campaigns.edit">
                    <DropdownMenuItem
                      onClick={() => handleAction(() => onCancel(campaign))}
                      className="text-destructive focus:text-destructive"
                    >
                      <Square className="h-4 w-4 mr-2" />
                      cancelar
                    </DropdownMenuItem>
                  </PermissionButton>
                )}

                <PermissionButton permission="campaigns.stats">
                  <DropdownMenuItem onClick={() => onViewStats(campaign)}>
                    <BarChart3 className="h-4 w-4 mr-2" />
                    estatisticas
                  </DropdownMenuItem>
                </PermissionButton>

                {canEdit && (
                  <PermissionButton permission="campaigns.edit">
                    <DropdownMenuItem onClick={() => onEdit(campaign)}>
                      <Edit className="h-4 w-4 mr-2" />
                      editar
                    </DropdownMenuItem>
                  </PermissionButton>
                )}

                {onClone && (
                  <PermissionButton permission="campaigns.edit">
                    <DropdownMenuItem onClick={() => handleAction(() => onClone(campaign))}>
                      <Copy className="h-4 w-4 mr-2" />
                      duplicar
                    </DropdownMenuItem>
                  </PermissionButton>
                )}

                <PermissionButton permission="campaigns.delete">
                  <DropdownMenuItem
                    onClick={() => onDelete(campaign)}
                    className="text-destructive focus:text-destructive"
                  >
                    <Trash2 className="h-4 w-4 mr-2" />
                    excluir
                  </DropdownMenuItem>
                </PermissionButton>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Informações do canal */}
        <div className="flex items-center gap-2 text-xs font-mono text-muted-foreground">
          <span>canal:</span>
          <span className="badge-uppercase bg-muted text-muted-foreground border border-border/40">
            {campaign.channels_crmecoup ?
              `${campaign.channels_crmecoup.type} / ${campaign.channels_crmecoup.provider}` :
              'canal não encontrado'
            }
          </span>
        </div>

        {/* Agendamento */}
        {campaign.scheduled_at && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground font-mono">
            <Clock className="h-3.5 w-3.5" />
            <span>agendada: {formatDate(campaign.scheduled_at)}</span>
          </div>
        )}

        {/* Progresso */}
        {campaign.status === 'running' && (
          <div className="space-y-2">
            <div className="flex justify-between text-[11px] font-mono tabular-nums text-muted-foreground">
              <span className="uppercase tracking-[0.12em]">progresso</span>
              <span>{campaign.sent_count} / {campaign.total_contacts} ({getProgressPercentage()}%)</span>
            </div>
            <div className="w-full bg-muted rounded-full h-1.5 overflow-hidden border border-border/40">
              <div
                className="bg-primary h-full transition-all duration-300 shadow-[0_0_8px_hsl(var(--primary)/0.4)]"
                style={{ width: `${getProgressPercentage()}%` }}
              />
            </div>
          </div>
        )}

        {/* Estatísticas */}
        <div className="grid grid-cols-2 gap-3 text-sm">
          <div className="flex items-center gap-2 min-w-0">
            <Users className="h-4 w-4 text-muted-foreground shrink-0" />
            <div className="min-w-0">
              <div className="font-mono tabular-nums text-foreground">{campaign.total_contacts}</div>
              <div className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground truncate">total</div>
            </div>
          </div>

          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle className="h-4 w-4 text-success shrink-0" />
            <div className="min-w-0">
              <div className="font-mono tabular-nums text-foreground">{campaign.sent_count}</div>
              <div className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground truncate">enviadas</div>
            </div>
          </div>

          <div className="flex items-center gap-2 min-w-0">
            <Eye className="h-4 w-4 text-info shrink-0" />
            <div className="min-w-0">
              <div className="font-mono tabular-nums text-foreground">{campaign.read_count}</div>
              <div className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground truncate">lidas</div>
            </div>
          </div>

          <div className="flex items-center gap-2 min-w-0">
            <MessageSquare className="h-4 w-4 text-primary shrink-0" />
            <div className="min-w-0">
              <div className="font-mono tabular-nums text-foreground">{campaign.replied_count}</div>
              <div className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground truncate">respondidas</div>
            </div>
          </div>
        </div>

        {/* Delay configurado */}
        <div className="flex items-center gap-2 text-xs text-muted-foreground font-mono tabular-nums">
          <Clock className="h-3.5 w-3.5" />
          <span>
            delay: {campaign.delay_min_seconds}s - {campaign.delay_max_seconds}s
          </span>
        </div>

        {/* Erros */}
        {campaign.failed_count > 0 && (
          <div className="flex items-center gap-2 text-xs text-destructive font-mono">
            <XCircle className="h-3.5 w-3.5" />
            <span><span className="tabular-nums">{campaign.failed_count}</span> falhas</span>
          </div>
        )}

        {/* Timestamps */}
        <div className="text-[10px] text-muted-foreground space-y-0.5 font-mono pt-2 border-t border-border/40">
          <div>criada: {formatDate(campaign.created_at)}</div>
          {campaign.started_at && (
            <div>iniciada: {formatDate(campaign.started_at)}</div>
          )}
          {campaign.completed_at && (
            <div>concluida: {formatDate(campaign.completed_at)}</div>
          )}
        </div>
      </CardContent>
    </Card>
  );
});

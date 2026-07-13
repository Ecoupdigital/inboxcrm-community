/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Loader2, Users, Phone } from 'lucide-react';
import { useCampaignRecipients } from '@/hooks/useCampaignRecipients';

// Mapeamento de status para variante de badge e label legivel
const STATUS_CONFIG: Record<string, { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline' | 'success' | 'info' }> = {
  queued:    { label: 'aguardando', variant: 'outline' },
  sending:   { label: 'enviando',   variant: 'secondary' },
  sent:      { label: 'enviada',    variant: 'success' },
  delivered: { label: 'entregue',   variant: 'success' },
  read:      { label: 'lida',       variant: 'info' },
  failed:    { label: 'falha',      variant: 'destructive' },
  cancelled: { label: 'cancelada',  variant: 'outline' },
};

const STATUS_OPTIONS = [
  { value: '__all__', label: 'Todos os status' },
  { value: 'queued',    label: 'Aguardando' },
  { value: 'sending',   label: 'Enviando' },
  { value: 'sent',      label: 'Enviada' },
  { value: 'delivered', label: 'Entregue' },
  { value: 'read',      label: 'Lida' },
  { value: 'failed',    label: 'Falha' },
  { value: 'cancelled', label: 'Cancelada' },
];

interface CampaignRecipientsTabProps {
  campaignId: string;
}

export function CampaignRecipientsTab({ campaignId }: CampaignRecipientsTabProps) {
  const {
    recipients,
    loading,
    error,
    statusFilter,
    setStatusFilter,
    hasMore,
    loadMore,
    reload,
  } = useCampaignRecipients(campaignId);

  const handleStatusChange = (value: string) => {
    setStatusFilter(value === '__all__' ? null : value);
  };

  const statusCfg = (status: string) =>
    STATUS_CONFIG[status] ?? { label: status, variant: 'outline' as const };

  return (
    <div className="space-y-4">
      {/* Filtro de status */}
      <div className="flex items-center gap-3">
        <Select
          value={statusFilter ?? '__all__'}
          onValueChange={handleStatusChange}
        >
          <SelectTrigger className="w-48 h-8 text-xs font-mono" aria-label="filtrar por status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUS_OPTIONS.map(opt => (
              <SelectItem key={opt.value} value={opt.value} className="text-xs font-mono">
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Button
          variant="ghost"
          size="sm"
          onClick={reload}
          disabled={loading}
          className="text-xs font-mono text-muted-foreground h-8 px-2"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'atualizar'}
        </Button>
      </div>

      {/* Erro */}
      {error && (
        <div className="rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-xs text-destructive font-mono">
          {error}
          <Button variant="link" size="sm" onClick={reload} className="ml-2 h-auto p-0 text-destructive text-xs">
            tentar novamente
          </Button>
        </div>
      )}

      {/* Loading inicial */}
      {loading && recipients.length === 0 && (
        <div className="flex items-center justify-center py-12 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin mr-2" />
          <span className="text-xs font-mono">carregando destinatarios...</span>
        </div>
      )}

      {/* Empty state */}
      {!loading && !error && recipients.length === 0 && (
        <div className="flex flex-col items-center justify-center py-12 text-muted-foreground gap-3">
          <Users className="h-8 w-8 opacity-40" />
          <div className="text-center">
            <p className="text-sm font-mono">nenhum destinatario encontrado</p>
            {statusFilter && (
              <p className="text-xs font-mono text-muted-foreground mt-1">
                nenhuma mensagem com status &ldquo;{statusCfg(statusFilter).label}&rdquo;
              </p>
            )}
          </div>
        </div>
      )}

      {/* Tabela (desktop) / Cards (mobile) */}
      {recipients.length > 0 && (
        <>
          {/* Desktop: tabela */}
          <div className="hidden md:block overflow-x-auto rounded-md border border-border/40">
            <table className="w-full text-xs font-mono">
              <thead>
                <tr className="border-b border-border/40 bg-muted/40">
                  <th className="text-left px-4 py-2.5 text-[10px] uppercase tracking-[0.12em] text-muted-foreground font-medium">
                    contato
                  </th>
                  <th className="text-left px-4 py-2.5 text-[10px] uppercase tracking-[0.12em] text-muted-foreground font-medium">
                    telefone
                  </th>
                  <th className="text-left px-4 py-2.5 text-[10px] uppercase tracking-[0.12em] text-muted-foreground font-medium">
                    status
                  </th>
                  <th className="text-left px-4 py-2.5 text-[10px] uppercase tracking-[0.12em] text-muted-foreground font-medium">
                    detalhe
                  </th>
                </tr>
              </thead>
              <tbody>
                {recipients.map(r => {
                  const cfg = statusCfg(r.status);
                  return (
                    <tr key={r.message_id} className="border-b border-border/20 hover:bg-muted/20 transition-colors">
                      <td className="px-4 py-3 text-foreground">
                        {r.contact_name ?? <span className="text-muted-foreground italic">sem nome</span>}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground tabular-nums">
                        {r.contact_phone ?? '-'}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={cfg.variant as any} className="text-[10px] uppercase tracking-[0.08em]">
                          {cfg.label}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        {r.error_text ? (
                          <span className="text-destructive text-[10px] font-mono line-clamp-2">
                            {r.error_text}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">-</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile: cards empilhados */}
          <div className="md:hidden space-y-2">
            {recipients.map(r => {
              const cfg = statusCfg(r.status);
              return (
                <div
                  key={r.message_id}
                  className="rounded-md border border-border/40 bg-card px-4 py-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="text-sm text-foreground font-mono truncate">
                        {r.contact_name ?? <span className="italic text-muted-foreground">sem nome</span>}
                      </div>
                      {r.contact_phone && (
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground font-mono">
                          <Phone className="h-3 w-3 shrink-0" />
                          <span className="tabular-nums">{r.contact_phone}</span>
                        </div>
                      )}
                    </div>
                    <Badge variant={cfg.variant as any} className="text-[10px] uppercase tracking-[0.08em] shrink-0">
                      {cfg.label}
                    </Badge>
                  </div>
                  {r.error_text && (
                    <div className="text-[10px] text-destructive font-mono border-t border-destructive/20 pt-2">
                      {r.error_text}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Carregar mais */}
          {hasMore && (
            <div className="flex justify-center pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={loadMore}
                disabled={loading}
                className="text-xs font-mono"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin mr-2" />
                    carregando...
                  </>
                ) : (
                  'carregar mais'
                )}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

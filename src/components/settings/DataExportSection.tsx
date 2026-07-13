/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
/**
 * Seção de export de dados LGPD (Art. 18 — portabilidade).
 *
 * Visível apenas pra owner/admin da org. Permite solicitar export async:
 * - botão 'solicitar nova exportacao' (desabilitado se ha job pending)
 * - lista dos 20 jobs mais recentes com status visual
 * - download via URL assinada 24h quando status='ready'
 *
 * Integra com /export-org-data (enfileira) + export_jobs_crmecoup (polling).
 *
 * Ref: WL-21-06, RESEARCH 2.5
 */

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useExportJobs, useRequestExport } from '@/hooks/useExportMyData';
import { usePermissions } from '@/hooks/usePermissions';
import { Download, Loader2, AlertCircle, CheckCircle2, ShieldAlert, Clock } from 'lucide-react';
import { toast } from 'sonner';
import { formatDistance } from 'date-fns';
import { ptBR } from 'date-fns/locale';

function formatBytes(n: number | null): string {
  if (!n) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function statusLabel(s: string): string {
  switch (s) {
    case 'queued': return 'na fila';
    case 'processing': return 'processando';
    case 'ready': return 'pronto';
    case 'failed': return 'falhou';
    case 'expired': return 'expirado';
    default: return s;
  }
}

function statusIcon(s: string) {
  if (s === 'ready') return <CheckCircle2 className="h-4 w-4 text-success" />;
  if (s === 'failed') return <AlertCircle className="h-4 w-4 text-destructive" />;
  if (s === 'expired') return <Clock className="h-4 w-4 text-muted-foreground" />;
  if (s === 'queued' || s === 'processing') return <Loader2 className="h-4 w-4 animate-spin text-primary" />;
  return null;
}

export function DataExportSection() {
  const { isAdmin, isOwner } = usePermissions();
  const { data: jobs, isLoading } = useExportJobs();
  const requestExport = useRequestExport();

  // Role check local (servidor tambem enforca via checkOrgAccess + role)
  if (!isAdmin && !isOwner) {
    return (
      <Card variant="hud">
        <CardHeader>
          <CardTitle className="tracking-tight flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-warning" />
            Exportar meus dados (LGPD)
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Alert>
            <AlertDescription className="text-sm text-muted-foreground">
              // Apenas owner/admin da organização podem solicitar export de dados.
            </AlertDescription>
          </Alert>
        </CardContent>
      </Card>
    );
  }

  const hasPending = jobs?.some(j => j.status === 'queued' || j.status === 'processing');
  const isSubmitting = requestExport.isPending;

  const handleRequest = async () => {
    try {
      const result = await requestExport.mutateAsync();
      if (result?.status === 'queued') {
        toast.success('Exportação enfileirada', {
          description: 'O zip ficará pronto em até 2 minutos. O histórico abaixo atualiza automaticamente.',
        });
      } else {
        toast.info('Exportação já em processamento', {
          description: result?.message || 'Aguarde a conclusão antes de solicitar outro.',
        });
      }
    } catch (e: any) {
      const msg = e?.message || 'erro desconhecido';
      toast.error('falha ao solicitar', { description: msg });
    }
  };

  return (
    <Card variant="hud">
      <CardHeader>
        <CardTitle className="tracking-tight">Exportar meus dados (LGPD)</CardTitle>
        <CardDescription>
          // Baixe uma cópia completa dos dados desta organização em formato JSON.
          conforme art. 18 da lgpd (direito de portabilidade). link assinado valido por 24h.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-3">
          <Button
            onClick={handleRequest}
            disabled={isSubmitting || hasPending}
           
          >
            {(isSubmitting || hasPending) && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {hasPending ? 'processando...' : 'solicitar nova exportação'}
          </Button>
          {hasPending && (
            <span className="text-xs text-muted-foreground font-mono">
              // Já existe um job em andamento — aguarde concluir
            </span>
          )}
        </div>

        {isLoading && (
          <div className="text-sm text-muted-foreground font-mono">// Carregando histórico...</div>
        )}

        <div className="space-y-2">
          {jobs?.map(job => (
            <div
              key={job.id}
              className="flex items-center justify-between border border-border/60 bg-card/40 rounded-md p-3 gap-3"
            >
              <div className="space-y-1 min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  {statusIcon(job.status)}
                  <Badge variant="outline" className="uppercase tracking-wider text-[10px] font-mono">
                    {statusLabel(job.status)}
                  </Badge>
                  <span className="text-xs font-mono text-muted-foreground tabular-nums">
                    {formatDistance(new Date(job.created_at), new Date(), {
                      addSuffix: true,
                      locale: ptBR,
                    })}
                  </span>
                  {job.file_size_bytes ? (
                    <span className="text-xs font-mono text-muted-foreground tabular-nums">
                      {formatBytes(job.file_size_bytes)}
                    </span>
                  ) : null}
                </div>

                {job.status === 'ready' && job.expires_at && (
                  <div className="text-[11px] text-muted-foreground font-mono">
                    // link expira {formatDistance(new Date(job.expires_at), new Date(), {
                      addSuffix: true,
                      locale: ptBR,
                    })}
                  </div>
                )}

                {job.error && (
                  <div className="text-xs text-destructive font-mono">
                    erro: {job.error}
                  </div>
                )}
              </div>

              {job.status === 'ready' && job.download_url && (
                job.expires_at && new Date(job.expires_at) < new Date() ? (
                  <Badge variant="outline" className="text-muted-foreground text-[10px] font-mono shrink-0">
                    link expirado
                  </Badge>
                ) : (
                  <Button asChild size="sm" variant="outline" className="shrink-0">
                    <a
                      href={job.download_url}
                      download
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Download className="mr-2 h-4 w-4" /> baixar zip
                    </a>
                  </Button>
                )
              )}
            </div>
          ))}
          {jobs?.length === 0 && (
            <div className="text-sm text-muted-foreground font-mono py-4">
              // nenhuma exportacao solicitada ainda. clique no botao acima.
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

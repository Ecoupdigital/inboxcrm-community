/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import {
  Zap,
  Plus,
  Search,
  Play,
  Pause,
  Square,
  Trash2,
  Eye,
  Loader2,
  Rocket,
  Clock,
  CheckCircle,
  XCircle,
} from 'lucide-react';
import { useBoosts, type Boost } from '@/hooks/useBoosts';
import { useCampaignsRealtime } from '@/hooks/useCampaignsRealtime';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { CreateBoostWizard } from '@/components/boosts/CreateBoostWizard';
import { BoostDetailDialog } from '@/components/boosts/BoostDetailDialog';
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

const statusConfig: Record<string, { label: string; color: string; icon: React.ComponentType<any> }> = {
  draft: { label: 'Rascunho', color: 'bg-muted text-muted-foreground border border-border/40', icon: Clock },
  running: { label: 'Executando', color: 'bg-info/15 text-info border border-info/30', icon: Play },
  paused: { label: 'Pausado', color: 'bg-warning/15 text-warning border border-warning/30', icon: Pause },
  completed: { label: 'Concluído', color: 'bg-success/15 text-success border border-success/30', icon: CheckCircle },
  failed: { label: 'Falhou', color: 'bg-destructive/15 text-destructive border border-destructive/30', icon: XCircle },
  cancelled: { label: 'Cancelado', color: 'bg-muted text-muted-foreground border border-border/40', icon: Square },
};

export default function Boosts() {
  const { boosts, loading, startBoost, pauseBoost, resumeBoost, cancelBoost, deleteBoost, fetchBoosts, getBoostLeads } = useBoosts();
  const { currentOrganization } = useOrganizationContext();
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 200);

  // 73-006: Realtime — atualiza lista ao receber UPDATEs de boosts_crmecoup
  useCampaignsRealtime(currentOrganization?.id, fetchBoosts, 'boosts_crmecoup');
  const [showWizard, setShowWizard] = useState(false);
  const [selectedBoost, setSelectedBoost] = useState<Boost | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<string | null>(null);

  const filtered = boosts.filter(b =>
    b.name.toLowerCase().includes(debouncedSearch.toLowerCase()) ||
    (b.description || '').toLowerCase().includes(debouncedSearch.toLowerCase())
  );

  const getProgress = (b: Boost) => b.total_leads > 0 ? (b.processed_leads / b.total_leads) * 100 : 0;

  return (
    <AppLayout title="Impulsos">
      <div className="space-y-6">
        {/* Header */}
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-[28px] leading-tight tracking-tight text-foreground">Impulsos</h1>
            <p className="text-sm text-muted-foreground mt-1 tracking-tight">
              Gerencie seus impulsos de automação, acompanhe o progresso dos leads em tempo real
            </p>
          </div>
          <Button onClick={() => setShowWizard(true)}>
            <Plus className="w-4 h-4 mr-2" />
            Criar impulso
          </Button>
        </div>

        {/* Search */}
        <div className="flex items-center gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              placeholder="> pesquisar impulsos..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          {filtered.length > 0 && (
            <span className="text-[11px] text-muted-foreground font-mono tabular-nums uppercase tracking-[0.12em]">
              {filtered.length} resultado(s)
            </span>
          )}
        </div>

        {/* Content */}
        {loading ? (
          <div className="flex items-center justify-center py-24">
            <Loader2 className="w-8 h-8 animate-spin text-primary" />
          </div>
        ) : filtered.length === 0 ? (
          <Card variant="hud">
            <CardContent className="text-center py-24 space-y-3">
              <Rocket className="w-16 h-16 mx-auto mb-4 text-muted-foreground/50" />
              <div className="text-sm font-mono text-muted-foreground">// Nenhum impulso encontrado</div>
              <p className="text-sm text-muted-foreground">
                Crie seu primeiro impulso para executar automações em massa com seus leads
              </p>
              <div className="pt-2">
                <Button onClick={() => setShowWizard(true)}>
                  <Plus className="w-4 h-4 mr-2" />
                  Criar impulso
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4">
            {filtered.map(boost => {
              const status = statusConfig[boost.status] || statusConfig.draft;
              const StatusIcon = status.icon;
              const progress = getProgress(boost);

              return (
                <Card key={boost.id} variant="hud" className="transition-colors hover:border-primary/40">
                  <CardContent className="p-6">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-4 flex-1 min-w-0">
                        <div className="w-10 h-10 bg-primary/10 rounded-md border border-primary/20 flex items-center justify-center flex-shrink-0">
                          <Zap className="w-5 h-5 text-primary" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-foreground tracking-tight truncate">{boost.name}</h3>
                            <span className={`badge-uppercase inline-flex items-center gap-1 ${status.color}`}>
                              <StatusIcon className="w-3 h-3" />
                              {status.label}
                            </span>
                          </div>
                          {boost.description && (
                            <p className="text-xs text-muted-foreground truncate mt-0.5 font-mono">{boost.description}</p>
                          )}
                          <div className="flex items-center gap-4 mt-2 text-[11px] text-muted-foreground font-mono tabular-nums">
                            {boost.automation_name && (
                              <span className="flex items-center gap-1">
                                <Zap className="w-3 h-3" />
                                {boost.automation_name}
                              </span>
                            )}
                            <span>{boost.total_leads} leads</span>
                            <span className="text-success">{boost.successful_leads} sucesso</span>
                            {boost.failed_leads > 0 && (
                              <span className="text-destructive">{boost.failed_leads} falhas</span>
                            )}
                          </div>
                          {boost.status === 'running' && (
                            <div className="mt-2 max-w-md">
                              <Progress value={progress} className="h-1.5" />
                              <span className="text-[11px] text-muted-foreground mt-1 font-mono tabular-nums">
                                {boost.processed_leads}/{boost.total_leads} processados ({progress.toFixed(0)}%)
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 flex-shrink-0 ml-4">
                        <Button variant="ghost" size="icon" onClick={() => setSelectedBoost(boost)} aria-label="ver detalhes">
                          <Eye className="w-4 h-4" />
                        </Button>
                        {boost.status === 'draft' && (
                          <Button variant="ghost" size="icon" onClick={() => startBoost(boost.id)} aria-label="iniciar impulso">
                            <Play className="w-4 h-4 text-success" />
                          </Button>
                        )}
                        {boost.status === 'running' && (
                          <Button variant="ghost" size="icon" onClick={() => pauseBoost(boost.id)} aria-label="pausar impulso">
                            <Pause className="w-4 h-4 text-warning" />
                          </Button>
                        )}
                        {boost.status === 'paused' && (
                          <Button variant="ghost" size="icon" onClick={() => resumeBoost(boost.id)} aria-label="retomar impulso">
                            <Play className="w-4 h-4 text-success" />
                          </Button>
                        )}
                        {(boost.status === 'running' || boost.status === 'paused' || boost.status === 'draft') && (
                          <Button variant="ghost" size="icon" onClick={() => setCancelTarget(boost.id)} aria-label="cancelar impulso">
                            <Square className="w-4 h-4 text-destructive" />
                          </Button>
                        )}
                        {(boost.status === 'draft' || boost.status === 'completed' || boost.status === 'failed' || boost.status === 'cancelled') && (
                          <Button variant="ghost" size="icon" onClick={() => setDeleteTarget(boost.id)} aria-label="remover impulso">
                            <Trash2 className="w-4 h-4 text-destructive" />
                          </Button>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Create Wizard */}
      <CreateBoostWizard
        open={showWizard}
        onClose={() => setShowWizard(false)}
        onCreated={() => fetchBoosts()}
      />

      {/* Detail Dialog */}
      {selectedBoost && (
        <BoostDetailDialog
          boost={selectedBoost}
          open={!!selectedBoost}
          onClose={() => setSelectedBoost(null)}
          getBoostLeads={getBoostLeads}
        />
      )}

      {/* Cancel Confirmation */}
      <AlertDialog open={!!cancelTarget} onOpenChange={() => setCancelTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="tracking-tight">Cancelar impulso?</AlertDialogTitle>
            <AlertDialogDescription>
              O impulso será interrompido e os leads pendentes serão descartados. Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (cancelTarget) cancelBoost(cancelTarget);
                setCancelTarget(null);
              }}
            >
              Cancelar impulso
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Confirmation */}
      <AlertDialog open={!!deleteTarget} onOpenChange={() => setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="tracking-tight">Remover impulso?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação não pode ser desfeita. Todos os dados de progresso serão perdidos.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (deleteTarget) deleteBoost(deleteTarget);
                setDeleteTarget(null);
              }}
            >
              Remover
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppLayout>
  );
}

import { useState, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { 
  Select, 
  SelectContent, 
  SelectItem, 
  SelectTrigger, 
  SelectValue 
} from '@/components/ui/select';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle 
} from '@/components/ui/dialog';
import { 
  Card,
  CardContent,
  CardHeader
} from '@/components/ui/card';
import {
  Plus,
  Search,
  BarChart3,
  MessageSquare,
  CheckCircle,
  XCircle,
  TrendingUp,
  ShieldOff,
  Download,
  Loader2
} from 'lucide-react';
import { useCampaignRecipients } from '@/hooks/useCampaignRecipients';
import { useCampaignsRealtime } from '@/hooks/useCampaignsRealtime';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { AppLayout } from '@/components/layout/AppLayout';
import { CampaignCard } from '@/components/campaigns/CampaignCard';
import { CampaignForm } from '@/components/campaigns/CampaignForm';
import { SuppressionManager } from '@/components/campaigns/SuppressionManager';
import { CampaignRecipientsTab } from '@/components/campaigns/CampaignRecipientsTab';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { useCampaigns } from '@/hooks/useCampaigns';
import { useChannels } from '@/hooks/useChannels';
import { PermissionGuard, PermissionButton } from '@/components/permissions/PermissionGuard';
import { useToast } from '@/hooks/use-toast';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useConfirm } from '@/hooks/useConfirm';
import type {
  Campaign,
  CampaignFormData,
  CampaignStatus
} from '@/types/campaigns';

export default function Campaigns() {
  const [searchTerm, setSearchTerm] = useState('');
  const debouncedSearch = useDebouncedValue(searchTerm, 200);
  const [statusFilter, setStatusFilter] = useState<CampaignStatus | 'all'>('all');
  const [channelFilter, setChannelFilter] = useState<string>('all');
  // Fase 27-07: filtro templates: 'all' | 'only_templates' | 'no_templates'
  const [templateFilter, setTemplateFilter] = useState<'all' | 'only_templates' | 'no_templates'>('all');
  const [showForm, setShowForm] = useState(false);
  
  const [editingCampaign, setEditingCampaign] = useState<Campaign | undefined>();
  const [selectedCampaign, setSelectedCampaign] = useState<Campaign | undefined>();
  const [showStats, setShowStats] = useState(false);
  const [showSuppression, setShowSuppression] = useState(false);

  const { toast } = useToast();
  const { confirm, ConfirmDialog } = useConfirm();
  const { channels } = useChannels();
  const { currentOrganization } = useOrganizationContext();
  
  
  const {
    campaigns,
    loading,
    error,
    createCampaign,
    updateCampaign,
    deleteCampaign,
    startCampaign,
    pauseCampaign,
    resumeCampaign,
    cancelCampaign,
    cloneCampaign,
    refetch
  } = useCampaigns({
    status: statusFilter === 'all' ? undefined : statusFilter,
    channel_id: channelFilter === 'all' ? undefined : channelFilter
  });


  // 73-006: Export de relatório por destinatário
  const { exportAll: exportRecipients, exportLoading: exportingRecipients } =
    useCampaignRecipients(selectedCampaign?.id);

  // 73-006: Realtime — atualiza lista ao receber UPDATEs de campaigns_crmecoup
  useCampaignsRealtime(currentOrganization?.id, refetch);

  // Filtrar campanhas localmente por termo de busca + filtro de template + status + canal
  const filteredCampaigns = useMemo(() => campaigns.filter(campaign => {
    const matchesText =
      campaign.name.toLowerCase().includes(debouncedSearch.toLowerCase()) ||
      campaign.description?.toLowerCase().includes(debouncedSearch.toLowerCase());
    if (!matchesText) return false;
    if (templateFilter === 'only_templates' && !campaign.is_template) return false;
    if (templateFilter === 'no_templates' && campaign.is_template) return false;
    if (statusFilter !== 'all' && campaign.status !== statusFilter) return false;
    if (channelFilter !== 'all' && campaign.channel_id !== channelFilter) return false;
    return true;
  }), [campaigns, debouncedSearch, templateFilter, statusFilter, channelFilter]);

  // Calcular métricas gerais
  const totalCampaigns = campaigns.length;
  const activeCampaigns = campaigns.filter(c => ['running', 'paused'].includes(c.status)).length;
  const completedCampaigns = campaigns.filter(c => c.status === 'completed').length;
  const totalSent = campaigns.reduce((sum, c) => sum + c.sent_count, 0);
  const totalReplied = campaigns.reduce((sum, c) => sum + c.replied_count, 0);
  const replyRate = totalSent > 0 ? (totalReplied / totalSent) * 100 : 0;

  const handleCreateCampaign = async (data: CampaignFormData) => {
    try {
      await createCampaign({
        name: data.name,
        description: data.description,
        channel_id: data.channel_id,
        message_template: data.message_template,
        media_url: data.media_url, // Usar URL real do upload (já processado no CampaignForm)
        media_type: data.media_type,
        template_config: data.template_config ?? null,
        delay_min_seconds: data.delay_min_seconds,
        delay_max_seconds: data.delay_max_seconds,
        scheduled_at: data.scheduled_at,
        is_template: data.is_template,
        send_window_json: data.send_window_json ?? null,
        filters: [{
          filter_type: data.filter_type,
          filter_config: data.filter_config
        }]
      });
      
      toast({
        title: "Campanha criada",
        description: "A campanha foi criada com sucesso.",
      });
    } catch (error) {
      const err = error as { message?: string; details?: string; hint?: string };
      toast({
        title: "Erro ao criar campanha",
        description: err?.message || err?.details || err?.hint || "Erro inesperado. Abra o console pra detalhes.",
        variant: "destructive",
      });
      console.error('[createCampaign] falha:', error);
      throw error; // propaga pra form não fechar o dialog
    }
  };

  const handleUpdateCampaign = async (data: CampaignFormData) => {
    if (!editingCampaign) return;
    
    try {
      await updateCampaign(editingCampaign.id, {
        name: data.name,
        description: data.description,
        channel_id: data.channel_id,
        message_template: data.message_template,
        media_url: data.media_url, // Usar URL real do upload (já processado no CampaignForm)
        media_type: data.media_type,
        template_config: data.template_config ?? null,
        delay_min_seconds: data.delay_min_seconds,
        delay_max_seconds: data.delay_max_seconds,
        scheduled_at: data.scheduled_at,
        is_template: data.is_template,
        send_window_json: data.send_window_json ?? null,
        // F63 CAMP-06: repassar filtros para persistência
        filters: [{ filter_type: data.filter_type, filter_config: data.filter_config }],
      });

      toast({
        title: "Campanha atualizada",
        description: "A campanha foi atualizada com sucesso.",
      });
    } catch (error) {
      const err = error as { message?: string };
      toast({
        title: "Erro ao atualizar campanha",
        description: err?.message || "Erro inesperado.",
        variant: "destructive",
      });
    }
  };

  const handleDeleteCampaign = async (campaign: Campaign) => {
    if (
      !(await confirm({
        title: "Excluir campanha",
        description: `Tem certeza que deseja excluir a campanha "${campaign.name}"? Esta acao nao pode ser desfeita.`,
        confirmText: "Excluir",
        destructive: true,
      }))
    ) {
      return;
    }
    
    try {
      await deleteCampaign(campaign.id);
      toast({
        title: "Campanha excluída",
        description: "A campanha foi excluída com sucesso.",
      });
    } catch (error) {
      toast({
        title: "Erro ao excluir campanha",
        description: "Ocorreu um erro ao excluir a campanha. Tente novamente.",
        variant: "destructive",
      });
    }
  };

  const handleStartCampaign = async (campaign: Campaign) => {
    try {
      await startCampaign(campaign.id);
      toast({
        title: "Campanha iniciada",
        description: "A campanha foi iniciada com sucesso.",
      });
    } catch (error) {
      toast({
        title: "Erro ao iniciar campanha",
        description: "Ocorreu um erro ao iniciar a campanha. Tente novamente.",
        variant: "destructive",
      });
    }
  };

  const handlePauseCampaign = async (campaign: Campaign) => {
    try {
      await pauseCampaign(campaign.id);
      toast({
        title: "Campanha pausada",
        description: "A campanha foi pausada com sucesso.",
      });
    } catch (error) {
      const err = error as { message?: string };
      toast({
        title: "Erro ao pausar campanha",
        description: err?.message || "Erro inesperado.",
        variant: "destructive",
      });
    }
  };

  const handleResumeCampaign = async (campaign: Campaign) => {
    try {
      await resumeCampaign(campaign.id);
      toast({
        title: "Campanha retomada",
        description: "A campanha foi retomada com sucesso.",
      });
    } catch (error) {
      const err = error as { message?: string };
      toast({
        title: "Erro ao retomar campanha",
        description: err?.message || "Erro inesperado.",
        variant: "destructive",
      });
    }
  };

  const handleCancelCampaign = async (campaign: Campaign) => {
    if (
      !(await confirm({
        title: "Cancelar campanha",
        description: `Tem certeza que deseja cancelar a campanha "${campaign.name}"?`,
        confirmText: "Cancelar campanha",
        cancelText: "Voltar",
        destructive: true,
      }))
    ) {
      return;
    }

    try {
      await cancelCampaign(campaign.id);
      toast({
        title: "Campanha cancelada",
        description: "A campanha foi cancelada com sucesso.",
      });
    } catch (error) {
      const err = error as { message?: string };
      toast({
        title: "Erro ao cancelar campanha",
        description: err?.message || "Erro inesperado.",
        variant: "destructive",
      });
    }
  };

  const handleCloneCampaign = async (campaign: Campaign) => {
    try {
      await cloneCampaign(campaign);
      toast({
        title: 'Campanha duplicada',
        description: `"${campaign.name} (cópia)" criada como rascunho.`,
      });
    } catch (error) {
      const err = error as { message?: string };
      toast({
        title: 'Erro ao duplicar campanha',
        description: err?.message || 'Erro inesperado.',
        variant: 'destructive',
      });
    }
  };

  const handleViewStats = (campaign: Campaign) => {
    setSelectedCampaign(campaign);
    setShowStats(true);
  };

  const handleEditCampaign = (campaign: Campaign) => {
    setEditingCampaign(campaign);
    setShowForm(true);
  };

  const handleCloseForm = () => {
    setShowForm(false);
    setEditingCampaign(undefined);
  };

  const breadcrumbs = [
    { title: 'Dashboard', href: '/app/dashboard' },
    { title: 'Campanhas' }
  ];

  return (
    <AppLayout title="Campanhas" breadcrumbs={breadcrumbs}>
      <div className="space-y-6">
        <div>
          <h1 className="text-[28px] leading-tight tracking-tight text-foreground">Campanhas</h1>
          <p className="text-sm text-muted-foreground tracking-tight">
            Crie e gerencie campanhas de mensagens em massa
          </p>
        </div>

        {/* Header com métricas */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <Card variant="hud" className="border-t-2 border-t-primary">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <span className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Total de campanhas</span>
              <BarChart3 className="h-4 w-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-mono tabular-nums text-foreground">{totalCampaigns}</div>
              <p className="text-[11px] font-mono text-muted-foreground">
                {activeCampaigns} ativas
              </p>
            </CardContent>
          </Card>

          <Card variant="hud" className="border-t-2 border-t-info">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <span className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Mensagens enviadas</span>
              <MessageSquare className="h-4 w-4 text-info" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-mono tabular-nums text-foreground">{totalSent.toLocaleString()}</div>
              <p className="text-[11px] font-mono text-muted-foreground">
                total enviado
              </p>
            </CardContent>
          </Card>

          <Card variant="hud" className="border-t-2 border-t-success">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <span className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Taxa de resposta</span>
              <TrendingUp className="h-4 w-4 text-success" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-mono tabular-nums text-foreground">{replyRate.toFixed(1)}%</div>
              <p className="text-[11px] font-mono text-muted-foreground">
                {totalReplied} respostas
              </p>
            </CardContent>
          </Card>

          <Card variant="hud" className="border-t-2 border-t-warning">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <span className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Campanhas concluídas</span>
              <CheckCircle className="h-4 w-4 text-warning" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-mono tabular-nums text-foreground">{completedCampaigns}</div>
              <p className="text-[11px] font-mono text-muted-foreground">
                {totalCampaigns > 0 ? Math.round((completedCampaigns / totalCampaigns) * 100) : 0}% do total
              </p>
            </CardContent>
          </Card>
        </div>

        {/* Filtros e ações — CAMP-09: flex-wrap garante CTA visivel em 768px */}
        <div className="flex flex-wrap items-center gap-3 justify-between">
          <div className="flex flex-wrap gap-2 flex-1 min-w-0 items-center">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground h-4 w-4" />
              <Input
                placeholder="> Buscar campanhas..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10"
              />
            </div>

            <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as CampaignStatus | 'all')}>
              <SelectTrigger className="w-[calc(50%-0.25rem)] sm:w-[170px] lg:w-[180px]" aria-label="Filtrar campanhas por status">
                <SelectValue placeholder="status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos os status</SelectItem>
                <SelectItem value="draft">Rascunho</SelectItem>
                <SelectItem value="scheduled">Agendada</SelectItem>
                <SelectItem value="running">Em execução</SelectItem>
                <SelectItem value="paused">Pausada</SelectItem>
                <SelectItem value="completed">Concluída</SelectItem>
                <SelectItem value="cancelled">Cancelada</SelectItem>
              </SelectContent>
            </Select>

            <Select value={channelFilter} onValueChange={setChannelFilter}>
              <SelectTrigger className="w-[calc(50%-0.25rem)] sm:w-[170px] lg:w-[180px]" aria-label="Filtrar campanhas por canal">
                <SelectValue placeholder="canal" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos os canais</SelectItem>
                {channels.map((channel) => (
                  <SelectItem key={channel.id} value={channel.id}>
                    {channel.type} ({channel.provider})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/* Fase 27-07: filtro template */}
            <Select
              value={templateFilter}
              onValueChange={(v) => setTemplateFilter(v as typeof templateFilter)}
            >
              <SelectTrigger className="w-[calc(50%-0.25rem)] sm:w-[170px] lg:w-[180px]" aria-label="Filtrar campanhas por template">
                <SelectValue placeholder="templates" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as campanhas</SelectItem>
                <SelectItem value="only_templates">Apenas templates</SelectItem>
                <SelectItem value="no_templates">Sem templates</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="shrink-0 flex items-center gap-2">
            <PermissionButton permission="campaigns.view">
              <Button variant="outline" onClick={() => setShowSuppression(true)}>
                <ShieldOff className="h-4 w-4 mr-2" />
                Supressao
              </Button>
            </PermissionButton>
            <PermissionButton permission="campaigns.create">
              <Button onClick={() => {
                setShowForm(true);
              }}>
                <Plus className="h-4 w-4 mr-2" />
                Nova campanha
              </Button>
            </PermissionButton>
          </div>
        </div>

        {/* Lista de campanhas */}
        <PermissionGuard permission="campaigns.view">
          {loading ? (
            <div className="flex items-center justify-center py-12">
              <div className="flex items-center gap-3">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
                <span className="text-muted-foreground font-mono text-sm">// Carregando campanhas...</span>
              </div>
            </div>
          ) : error ? (
            <div className="flex items-center justify-center py-12">
              <div className="text-center space-y-3">
                <XCircle className="h-12 w-12 text-destructive mx-auto mb-4" />
                <h3 className="text-lg tracking-tight">Erro ao carregar campanhas</h3>
                <p className="text-muted-foreground font-mono text-sm">// {error}</p>
                <Button onClick={() => refetch()}>
                  Tentar novamente
                </Button>
              </div>
            </div>
          ) : filteredCampaigns.length === 0 ? (
            <Card variant="hud">
              <CardContent className="flex items-center justify-center py-12">
                <div className="text-center space-y-3">
                  <BarChart3 className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
                  <div className="text-sm font-mono text-muted-foreground">
                    {searchTerm || statusFilter !== 'all' || channelFilter !== 'all'
                      ? '// Nenhuma campanha encontrada'
                      : '// Nenhuma campanha criada ainda'
                    }
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {searchTerm || statusFilter !== 'all' || channelFilter !== 'all'
                      ? 'Tente ajustar os filtros de busca'
                      : 'Crie sua primeira campanha para começar a enviar mensagens em massa'
                    }
                  </p>
                  {(!searchTerm && statusFilter === 'all' && channelFilter === 'all') && (
                    <div className="pt-2">
                      <PermissionButton permission="campaigns.create">
                        <Button onClick={() => setShowForm(true)}>
                          <Plus className="h-4 w-4 mr-2" />
                          Criar primeira campanha
                        </Button>
                      </PermissionButton>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-6">
              {filteredCampaigns.map((campaign) => (
                <CampaignCard
                  key={campaign.id}
                  campaign={campaign}
                  onEdit={handleEditCampaign}
                  onDelete={handleDeleteCampaign}
                  onStart={handleStartCampaign}
                  onPause={handlePauseCampaign}
                  onResume={handleResumeCampaign}
                  onCancel={handleCancelCampaign}
                  onViewStats={handleViewStats}
                  onClone={handleCloneCampaign}
                />
              ))}
            </div>
          )}
        </PermissionGuard>

        {/* Formulário de campanha */}
        <CampaignForm
          open={showForm}
          onOpenChange={handleCloseForm}
          onSubmit={editingCampaign ? handleUpdateCampaign : handleCreateCampaign}
          campaign={editingCampaign}
          loading={loading}
        />

        {/* Dialog de estatísticas */}
        <Dialog open={showStats} onOpenChange={setShowStats}>
          <DialogContent className="sm:max-w-4xl max-h-[90vh] flex flex-col">
            <DialogHeader>
              <DialogTitle className="tracking-tight">
                Estatísticas - {selectedCampaign?.name}
              </DialogTitle>
            </DialogHeader>
            {selectedCampaign && (
              <Tabs defaultValue="resumo" className="flex-1 min-h-0 flex flex-col">
                <TabsList className="shrink-0">
                  <TabsTrigger value="resumo" className="text-xs font-mono">Resumo</TabsTrigger>
                  <TabsTrigger value="destinatarios" className="text-xs font-mono">Destinatários</TabsTrigger>
                </TabsList>

                {/* Aba Resumo — conteúdo original */}
                <TabsContent value="resumo" className="flex-1 overflow-y-auto mt-4">
                  <div className="space-y-6">
                    {/* Métricas principais */}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                      <Card variant="hud" className="border-t-2 border-t-primary">
                        <CardContent className="p-4">
                          <div className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Total de contatos</div>
                          <div className="text-2xl font-mono tabular-nums text-foreground">{selectedCampaign.total_contacts}</div>
                        </CardContent>
                      </Card>
                      <Card variant="hud" className="border-t-2 border-t-success">
                        <CardContent className="p-4">
                          <div className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Enviadas</div>
                          <div className="text-2xl font-mono tabular-nums text-success">{selectedCampaign.sent_count}</div>
                        </CardContent>
                      </Card>
                      <Card variant="hud" className="border-t-2 border-t-info">
                        <CardContent className="p-4">
                          <div className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Lidas</div>
                          <div className="text-2xl font-mono tabular-nums text-info">{selectedCampaign.read_count}</div>
                        </CardContent>
                      </Card>
                      <Card variant="hud" className="border-t-2 border-t-primary">
                        <CardContent className="p-4">
                          <div className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Respondidas</div>
                          <div className="text-2xl font-mono tabular-nums text-primary">{selectedCampaign.replied_count}</div>
                        </CardContent>
                      </Card>
                    </div>

                    {/* Taxas */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <Card variant="hud">
                        <CardContent className="p-4">
                          <div className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Taxa de entrega</div>
                          <div className="text-2xl font-mono tabular-nums text-foreground">
                            {selectedCampaign.sent_count > 0
                              ? ((selectedCampaign.delivered_count / selectedCampaign.sent_count) * 100).toFixed(1)
                              : 0}%
                          </div>
                        </CardContent>
                      </Card>
                      <Card variant="hud">
                        <CardContent className="p-4">
                          <div className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Taxa de leitura</div>
                          <div className="text-2xl font-mono tabular-nums text-foreground">
                            {selectedCampaign.delivered_count > 0
                              ? ((selectedCampaign.read_count / selectedCampaign.delivered_count) * 100).toFixed(1)
                              : 0}%
                          </div>
                        </CardContent>
                      </Card>
                      <Card variant="hud">
                        <CardContent className="p-4">
                          <div className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Taxa de resposta</div>
                          <div className="text-2xl font-mono tabular-nums text-foreground">
                            {selectedCampaign.delivered_count > 0
                              ? ((selectedCampaign.replied_count / selectedCampaign.delivered_count) * 100).toFixed(1)
                              : 0}%
                          </div>
                        </CardContent>
                      </Card>
                    </div>

                    {/* Erros */}
                    {selectedCampaign.failed_count > 0 && (
                      <Card variant="hud" className="border-t-2 border-t-destructive">
                        <CardContent className="p-4">
                          <div className="flex items-center gap-2 text-destructive">
                            <XCircle className="h-5 w-5" />
                            <span className="font-mono tabular-nums">{selectedCampaign.failed_count} mensagens falharam</span>
                          </div>
                          <p className="text-xs text-muted-foreground mt-1 font-mono">
                            taxa de erro: {selectedCampaign.sent_count > 0
                              ? ((selectedCampaign.failed_count / selectedCampaign.sent_count) * 100).toFixed(1)
                              : 0}%
                          </p>
                        </CardContent>
                      </Card>
                    )}
                  </div>
                </TabsContent>

                {/* Aba Destinatários */}
                <TabsContent value="destinatarios" className="flex-1 overflow-y-auto mt-4">
                  <div className="flex justify-end mb-3">
                    <Button variant="outline" size="sm" className="gap-2" disabled={exportingRecipients}
                      onClick={async () => { try { await exportRecipients(selectedCampaign.name); toast({ title: 'CSV de destinatários exportado' }); } catch (err) { toast({ title: 'Erro ao exportar', description: err instanceof Error ? err.message : 'Tente novamente.', variant: 'destructive' }); } }}>
                      {exportingRecipients ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                      Exportar destinatários CSV
                    </Button>
                  </div>
                  <CampaignRecipientsTab campaignId={selectedCampaign.id} />
                </TabsContent>
              </Tabs>
            )}
          </DialogContent>
        </Dialog>

        {/* Lista de Supressao */}
        <SuppressionManager
          open={showSuppression}
          onClose={() => setShowSuppression(false)}
        />
      </div>
      {ConfirmDialog}
    </AppLayout>
  );
}

/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { 
  User, 
  Mail, 
  Phone, 
  Building, 
  Edit, 
  DollarSign,
  TrendingUp,
  Clock,
  MessageSquare,
  Calendar,
  Target,
  ChevronRight,
  UserCheck
} from "lucide-react";
import { useCustomerProfile } from "@/hooks/useCustomerProfile";
import { useMembers } from "@/hooks/useMembers";
import { usePipelines } from "@/hooks/usePipelines";
import { useStages } from "@/hooks/useStages";
import { useDeals } from "@/hooks/useDeals";
import { ContactForm } from "@/components/contacts/ContactForm";
import { DealForm } from "@/components/crm/DealForm";
import { useToast } from "@/hooks/use-toast";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Conversation } from "@/hooks/useConversations";

interface CustomerProfileProps {
  contactId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sidebarMode?: boolean;
  conversation?: Conversation;
  onAssignConversation?: (assigneeId: string) => void;
  onUnassignConversation?: () => void;
}

export function CustomerProfile({ contactId, open, onOpenChange, sidebarMode = false, conversation, onAssignConversation, onUnassignConversation }: CustomerProfileProps) {
  const { profile, loading, error, updateContact, updateDeal, moveDealToPipeline } = useCustomerProfile(contactId);
  const { members } = useMembers();
  const { pipelines } = usePipelines();
  const { stages } = useStages();
  const { createDealFromConversation } = useDeals();
  const { toast } = useToast();

  const [editingContact, setEditingContact] = useState(false);
  const [editingDeal, setEditingDeal] = useState<any>(null);
  const [movingDeal, setMovingDeal] = useState<any>(null);
  const [creatingDeal, setCreatingDeal] = useState(false);
  const [selectedPipeline, setSelectedPipeline] = useState("");
  const [selectedStage, setSelectedStage] = useState("");

  if (!profile && !loading) {
    return null;
  }

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    });
  };

  const formatDateTime = (dateString: string) => {
    return new Date(dateString).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'open': return 'bg-success';
      case 'assigned': return 'bg-info';
      case 'closed': return 'bg-muted-foreground';
      default: return 'bg-muted-foreground/60';
    }
  };

  const getChannelIcon = (type: string) => {
    switch (type) {
      case 'whatsapp': return '💬';
      case 'email': return '📧';
      case 'ig': return '📷';
      default: return '💬';
    }
  };

  const handleContactUpdate = async (contactData: any) => {
    try {
      await updateContact(contactData);
      setEditingContact(false);
      toast({
        title: "Contato atualizado",
        description: "As informações do contato foram atualizadas com sucesso.",
      });
    } catch (error) {
      toast({
        title: "Erro ao atualizar contato",
        description: "Ocorreu um erro ao atualizar as informações do contato.",
        variant: "destructive",
      });
    }
  };

  const handleDealUpdate = async (dealData: any) => {
    if (!editingDeal) return;

    try {
      await updateDeal(editingDeal.id, dealData);
      setEditingDeal(null);
      toast({
        title: "Deal atualizado",
        description: "O deal foi atualizado com sucesso.",
      });
    } catch (error) {
      toast({
        title: "Erro ao atualizar deal",
        description: "Ocorreu um erro ao atualizar o deal.",
        variant: "destructive",
      });
    }
  };

  const handleMoveDeal = async () => {
    if (!movingDeal || !selectedPipeline || !selectedStage) return;

    try {
      await moveDealToPipeline(movingDeal.id, selectedPipeline, selectedStage);
      setMovingDeal(null);
      setSelectedPipeline("");
      setSelectedStage("");
      toast({
        title: "Deal movido",
        description: "O deal foi movido para o novo pipeline/estágio com sucesso.",
      });
    } catch (error) {
      toast({
        title: "Erro ao mover deal",
        description: "Ocorreu um erro ao mover o deal.",
        variant: "destructive",
      });
    }
  };

  const handleCreateDealFromConversation = async (dealData: any) => {
    if (!conversation || !profile) return;

    try {
      await createDealFromConversation(conversation.id, profile.contact.id, dealData);
      setCreatingDeal(false);
      toast({
        title: "Lead criado com sucesso",
        description: "O lead foi criado e vinculado a esta conversa.",
      });
      // Refresh profile to show new deal
      window.location.reload();
    } catch (error) {
      toast({
        title: "Erro ao criar lead",
        description: "Ocorreu um erro ao criar o lead.",
        variant: "destructive",
      });
    }
  };


  // UX-004: filter mantido (nao memoizado de proposito). pipelineStages vive
  // APOS o early-return de `if (!profile && !loading) return null`, logo um
  // useMemo aqui quebraria rules-of-hooks. Custo e O(n) sobre <10 stages,
  // recomputado so em re-render do drawer (desprezivel).
  const pipelineStages = stages.filter(stage => stage.pipeline_id === selectedPipeline);

  // Conteúdo principal do perfil
  const ProfileContent = () => (
    <>
      {/* Header */}
      <div className="p-3 border-b border-border/60">
        <div className="flex items-center gap-2">
          <Avatar className="h-8 w-8">
            <AvatarFallback className="text-xs bg-muted text-primary-accessible font-medium">
              {profile?.contact.name?.charAt(0) || '?'}
            </AvatarFallback>
          </Avatar>
          <div>
            <h2 className="text-sm font-semibold tracking-tight">
              {profile?.contact.name || 'cliente sem nome'}
            </h2>
            <p className="text-[10px] text-muted-foreground font-mono">
              // perfil completo
            </p>
          </div>
        </div>
      </div>

      {/* Conteúdo */}
      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
          </div>
        ) : error ? (
          <div className="text-center py-12">
            <p className="text-destructive">Erro ao carregar perfil: {error}</p>
          </div>
        ) : profile ? (
          <div className="space-y-8">
            {/* Seção Informações */}
            <div className="space-y-6">
              <Card variant="hud">
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="flex items-center gap-2">
                      <User className="h-5 w-5" />
                      Informações do Contato
                    </CardTitle>
                    <Button variant="outline" size="sm" onClick={() => setEditingContact(true)}>
                      <Edit className="h-4 w-4 mr-2" />
                      Editar
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between py-2 border-b border-border/30">
                      <Label className="text-xs font-medium text-muted-foreground">Nome</Label>
                      <p className="text-xs">{profile.contact.name || 'Não informado'}</p>
                    </div>
                    <div className="flex items-center justify-between py-2 border-b border-border/30">
                      <Label className="text-xs font-medium text-muted-foreground">Email</Label>
                      <div className="flex items-center gap-1.5">
                        <Mail className="h-3 w-3 text-muted-foreground" />
                        <p className="text-xs">{profile.contact.email || 'Não informado'}</p>
                      </div>
                    </div>
                    <div className="flex items-center justify-between py-2 border-b border-border/30">
                      <Label className="text-xs font-medium text-muted-foreground">Telefone</Label>
                      <div className="flex items-center gap-1.5">
                        <Phone className="h-3 w-3 text-muted-foreground" />
                        <p className="text-xs">{profile.contact.phone || 'Não informado'}</p>
                      </div>
                    </div>
                    <div className="flex items-center justify-between py-2 border-b border-border/30">
                      <Label className="text-xs font-medium text-muted-foreground">Empresa</Label>
                      <div className="flex items-center gap-1.5">
                        <Building className="h-3 w-3 text-muted-foreground" />
                        <p className="text-xs">
                          {profile.contact.attributes_json?.company || 'Não informado'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center justify-between py-2">
                      <Label className="text-xs font-medium text-muted-foreground">Cliente desde</Label>
                      <div className="flex items-center gap-1.5">
                        <Calendar className="h-3 w-3 text-muted-foreground" />
                        <p className="text-xs">{formatDate(profile.contact.created_at)}</p>
                      </div>
                    </div>
                  </div>

                  {profile.contact.attributes_json?.tags && (
                    <div className="space-y-2">
                      <Label className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Tags</Label>
                      <div className="flex flex-wrap gap-1.5">
                        {profile.contact.attributes_json.tags.map((tag: string, index: number) => (
                          <span key={index} className="badge-uppercase bg-primary/10 text-primary-accessible">
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Atribuição da Conversa */}
              {conversation && (
                <Card variant="hud">
                  <CardHeader>
                    <div className="flex items-center justify-between">
                      <CardTitle className="flex items-center gap-2">
                        <UserCheck className="h-5 w-5" />
                        Atribuição da Conversa
                      </CardTitle>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between py-2 border-b border-border/30">
                        <Label className="text-xs font-medium text-muted-foreground">Atribuído para</Label>
                        <Select
                          value={conversation.assignee_id || "unassigned"}
                          onValueChange={(value) => {
                            if (value === "unassigned") {
                              onUnassignConversation?.();
                            } else {
                              onAssignConversation?.(value);
                            }
                          }}
                        >
                          <SelectTrigger className="w-40 h-7 text-xs">
                            <SelectValue placeholder="Selecione um usuário" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="unassigned">Não atribuído</SelectItem>
                            {members.map((member) => (
                              <SelectItem key={member.user_id} value={member.user_id}>
                                {member.nome}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="flex items-center justify-between py-2">
                        <Label className="text-xs font-medium text-muted-foreground">Status da Conversa</Label>
                        <div className="flex items-center gap-2">
                          {conversation.status === 'open' && <span className="badge-uppercase bg-success/15 text-success">aberta</span>}
                          {conversation.status === 'assigned' && <span className="badge-uppercase bg-info/15 text-info">atribuida</span>}
                          {conversation.status === 'closed' && <span className="badge-uppercase bg-muted text-muted-foreground">fechada</span>}
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Seção Conversas */}
              <Card variant="hud">
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="flex items-center gap-2">
                      <MessageSquare className="h-5 w-5" />
                      Conversas ({profile.conversations.length})
                    </CardTitle>
                  </div>
                </CardHeader>
                <CardContent>
                    {profile.conversations.length === 0 ? (
                      <p className="text-sm text-muted-foreground font-mono">// nenhuma conversa encontrada</p>
                    ) : (
                      <div className="space-y-3">
                        {profile.conversations.slice(0, 3).map((conversation) => (
                          <div key={conversation.id} className="flex items-center justify-between p-3 border rounded-lg">
                            <div className="flex items-center gap-3">
                              <span className="text-lg">{getChannelIcon(conversation.channel_type)}</span>
                              <div>
                                <p className="text-sm font-medium capitalize">
                                  {conversation.channel_type}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  Última atividade: {formatDateTime(conversation.last_message_at)}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <div className={`w-2 h-2 rounded-full ${getStatusColor(conversation.status)}`}></div>
                              <Badge variant="secondary" className="text-xs">
                                {conversation.status}
                              </Badge>
                            </div>
                          </div>
                        ))}
                        {profile.conversations.length > 3 && (
                          <p className="text-xs text-muted-foreground text-center">
                            ... e mais {profile.conversations.length - 3} conversas
                          </p>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>
            </div>

            {/* Seção Deals */}
            <div className="space-y-4">
              <Card variant="hud">
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="flex items-center gap-2">
                      <Target className="h-5 w-5" />
                      Deals ({profile.deals.length})
                    </CardTitle>
                    {profile.deals.length === 0 && conversation && (
                      <Button
                        variant="default"
                        size="sm"
                        onClick={() => setCreatingDeal(true)}
                        className="flex items-center gap-2"
                      >
                        <Target className="h-4 w-4" />
                        Criar Lead
                      </Button>
                    )}
                  </div>
                </CardHeader>
                <CardContent>
                  {profile.deals.length === 0 ? (
                    <div className="py-8 text-center">
                      <Target className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                      <h3 className="text-lg font-semibold mb-2 font-mono tracking-tight">// nenhum lead encontrado</h3>
                      <p className="text-muted-foreground mb-4 font-mono text-xs">
                        &gt; Este cliente ainda não possui leads no pipeline
                      </p>
                      {conversation && (
                        <Button
                          variant="outline"
                          onClick={() => setCreatingDeal(true)}
                          className="flex items-center gap-2"
                        >
                          <Target className="h-4 w-4" />
                          Criar Lead a partir desta Conversa
                        </Button>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {profile.deals.map((deal) => (
                        <div key={deal.id} className="p-4 border rounded-lg">
                      <div className="space-y-4">
                        <div className="flex items-center justify-between">
                          <h3 className="text-base font-semibold">{deal.title}</h3>
                          <Badge variant="outline" className="text-xs px-3 py-1">
                            {deal.pipelines_crmecoup?.name || 'Pipeline'}
                          </Badge>
                        </div>
                        
                        <div className="space-y-3 text-sm">
                          <div className="flex items-center justify-between py-2 border-b border-border/20">
                            <div className="flex items-center gap-2">
                              <DollarSign className="h-4 w-4 text-muted-foreground" />
                              <span className="text-muted-foreground font-medium">Valor</span>
                            </div>
                            <span className="font-medium">
                              {deal.value ? 
                                new Intl.NumberFormat('pt-BR', { 
                                  style: 'currency', 
                                  currency: 'BRL' 
                                }).format(deal.value) : 
                                'Valor não definido'
                              }
                            </span>
                          </div>
                          
                          <div className="flex items-center justify-between py-2 border-b border-border/20">
                            <div className="flex items-center gap-2">
                              <TrendingUp className="h-4 w-4 text-muted-foreground" />
                              <span className="text-muted-foreground font-medium">Estágio</span>
                            </div>
                            <span className="font-medium">{deal.stages_crmecoup?.name || 'Estágio desconhecido'}</span>
                          </div>
                          
                          <div className="flex items-center gap-2 py-2">
                            <Clock className="h-4 w-4 text-muted-foreground" />
                            <span className="text-muted-foreground">{formatDate(deal.created_at)}</span>
                          </div>
                        </div>

                        {deal.intent && (
                          <div className="mt-4 p-3 bg-muted/50 rounded-lg border">
                            <p className="text-sm">
                              <span className="font-semibold">Intenção:</span> {deal.intent}
                            </p>
                          </div>
                        )}

                        <div className="flex gap-3 pt-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setEditingDeal(deal)}
                            className="flex-1"
                          >
                            <Edit className="h-4 w-4 mr-2" />
                            Editar
                          </Button>
                          
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setMovingDeal(deal)}
                            className="flex-1"
                          >
                            <ChevronRight className="h-4 w-4 mr-2" />
                            Mover
                          </Button>
                        </div>
                      </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            {/* Seção Atividades */}
            <div className="space-y-4">
              <Card variant="hud">
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="flex items-center gap-2">
                      <Clock className="h-5 w-5" />
                      Atividades ({profile.activities.length})
                    </CardTitle>
                  </div>
                </CardHeader>
                <CardContent>
                  {profile.activities.length === 0 ? (
                    <p className="text-xs text-muted-foreground text-center py-6 font-mono">
                      // nenhuma atividade encontrada
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {profile.activities.map((activity) => (
                        <div key={activity.id} className="flex gap-2 pb-3 border-b last:border-b-0">
                          <div className="w-1.5 h-1.5 rounded-full bg-primary mt-1.5 flex-shrink-0"></div>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs">{activity.description}</p>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              {formatDateTime(activity.created_at)}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        ) : null}
      </div>
    </>
  );

  return (
    <>
      {sidebarMode ? (
        <div className="h-full flex flex-col">
          <ProfileContent />
        </div>
      ) : (
        <Dialog open={open} onOpenChange={onOpenChange}>
          <DialogContent className="sm:max-w-4xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-3">
                <Avatar className="h-10 w-10">
                  <AvatarFallback>
                    {profile?.contact.name?.charAt(0) || '?'}
                  </AvatarFallback>
                </Avatar>
                <div>
                  <h2 className="text-xl font-semibold">
                    {profile?.contact.name || 'Cliente sem nome'}
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    Perfil completo do cliente
                  </p>
                </div>
              </DialogTitle>
            </DialogHeader>
            <ProfileContent />
          </DialogContent>
        </Dialog>
      )}

      {/* Dialog para editar contato */}
      {profile && (
        <ContactForm
          open={editingContact}
          onOpenChange={setEditingContact}
          contact={profile.contact}
          onSubmit={handleContactUpdate}
          orgId={profile.contact.org_id}
        />
      )}

      {/* Dialog para editar deal */}
      {editingDeal && profile && (
        <DealForm
          open={!!editingDeal}
          onOpenChange={(open) => !open && setEditingDeal(null)}
          deal={editingDeal}
          onSubmit={handleDealUpdate}
          stages={stages}
          orgId={profile.contact.org_id}
          pipelineId={editingDeal.pipeline_id}
          defaultContactId={profile.contact.id}
        />
      )}

      {/* Dialog para mover deal */}
      <Dialog open={!!movingDeal} onOpenChange={(open) => !open && setMovingDeal(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mover Deal</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Pipeline de destino</Label>
              <Select value={selectedPipeline} onValueChange={setSelectedPipeline}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione o pipeline" />
                </SelectTrigger>
                <SelectContent>
                  {pipelines.map((pipeline) => (
                    <SelectItem key={pipeline.id} value={pipeline.id}>
                      {pipeline.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {selectedPipeline && (
              <div>
                <Label>Estágio de destino</Label>
                <Select value={selectedStage} onValueChange={setSelectedStage}>
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione o estágio" />
                  </SelectTrigger>
                  <SelectContent>
                    {pipelineStages.map((stage) => (
                      <SelectItem key={stage.id} value={stage.id}>
                        {stage.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="flex gap-2 justify-end">
              <Button variant="outline" onClick={() => setMovingDeal(null)}>
                Cancelar
              </Button>
              <Button
                onClick={handleMoveDeal}
                disabled={!selectedPipeline || !selectedStage}
              >
                Mover Deal
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog para criar deal a partir da conversa */}
      {profile && conversation && pipelines.length > 0 && (
        <DealForm
          open={creatingDeal}
          onOpenChange={setCreatingDeal}
          onSubmit={handleCreateDealFromConversation}
          stages={stages.filter(s => s.pipeline_id === pipelines[0]?.id)}
          orgId={profile.contact.org_id}
          pipelineId={pipelines[0]?.id || ''}
          defaultContactId={profile.contact.id}
        />
      )}
    </>
  );
}

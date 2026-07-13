import { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { Building2, Calendar, Users, BarChart3, MessageSquare, Loader2, AlertTriangle } from 'lucide-react';
import { ResetOrganizationDialog } from '@/components/settings/ResetOrganizationDialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Badge } from '@/components/ui/badge';

interface OrganizationStats {
  total_users: number;
  total_deals: number;
  total_contacts: number;
  total_conversations: number;
  total_pipelines: number;
  total_pipeline_value: number;
}

export function OrganizationSettings() {
  const { currentOrganization, currentMembership, refreshOrganizations } = useOrganizationContext();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [stats, setStats] = useState<OrganizationStats | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    timezone: 'America/Sao_Paulo',
    industry: '',
    lead_creation_mode: 'automatic' as 'automatic' | 'manual'
  });

  // Carregar dados da organização
  useEffect(() => {
    if (currentOrganization) {
      setFormData({
        name: currentOrganization.name || '',
        timezone: currentOrganization.timezone || 'America/Sao_Paulo',
        industry: currentOrganization.industry || '',
        lead_creation_mode: (currentOrganization.lead_creation_mode as 'automatic' | 'manual') || 'automatic'
      });
      fetchStats();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentOrganization]);

  const fetchStats = async () => {
    if (!currentOrganization) return;

    try {
      const { data: statsData, error } = await supabase
        .rpc('get_organization_stats', { p_org_id: currentOrganization.id });

      if (error) {
        console.error('Error fetching stats:', error);
      } else if (statsData) {
        const s = statsData as Record<string, number>;
        setStats({
          total_users: s.total_users || 0,
          total_deals: s.total_deals || 0,
          total_contacts: s.total_contacts || 0,
          total_conversations: s.total_conversations || 0,
          total_pipelines: s.total_pipelines || 0,
          total_pipeline_value: s.total_pipeline_value || 0
        });
      }
    } catch (err) {
      console.error('Error fetching organization stats:', err);
    }
  };

  const handleSave = async () => {
    if (!currentOrganization) return;

    try {
      setLoading(true);

      const { data, error } = await supabase
        .from('organizations_crmecoup')
        .update({
          name: formData.name,
          timezone: formData.timezone,
          industry: formData.industry || null,
          lead_creation_mode: formData.lead_creation_mode
        })
        .eq('id', currentOrganization.id)
        .select('id');

      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error('Nenhuma linha atualizada — voce precisa ser owner/admin desta organizacao.');
      }

      toast({
        title: 'Organização atualizada',
        description: 'As informações foram salvas com sucesso.'
      });

      // Atualizar contexto
      await refreshOrganizations();
    } catch (err) {
      console.error('Error updating organization:', err);
      toast({
        title: 'Erro ao atualizar',
        description: err instanceof Error ? err.message : 'Erro desconhecido',
        variant: 'destructive'
      });
    } finally {
      setLoading(false);
    }
  };

  if (!currentOrganization) {
    return (
      <Card>
        <CardContent className="py-12 text-center text-muted-foreground">
          <Building2 className="h-12 w-12 mx-auto mb-4" />
          <p>Nenhuma organização selecionada</p>
        </CardContent>
      </Card>
    );
  }

  const canEdit = currentMembership?.role === 'owner' || currentMembership?.role === 'admin';

  return (
    <div className="space-y-6">
      {/* Estatísticas */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-6">
            <div className="flex items-center space-x-3">
              <Users className="h-8 w-8 text-blue-500" />
              <div>
                <p className="text-sm text-muted-foreground">Usuários</p>
                <p className="text-2xl font-semibold">{stats?.total_users || 0}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-6">
            <div className="flex items-center space-x-3">
              <BarChart3 className="h-8 w-8 text-green-500" />
              <div>
                <p className="text-sm text-muted-foreground">Deals</p>
                <p className="text-2xl font-semibold">{stats?.total_deals || 0}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-6">
            <div className="flex items-center space-x-3">
              <Users className="h-8 w-8 text-purple-500" />
              <div>
                <p className="text-sm text-muted-foreground">Contatos</p>
                <p className="text-2xl font-semibold">{stats?.total_contacts || 0}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-6">
            <div className="flex items-center space-x-3">
              <MessageSquare className="h-8 w-8 text-orange-500" />
              <div>
                <p className="text-sm text-muted-foreground">Conversas</p>
                <p className="text-2xl font-semibold">{stats?.total_conversations || 0}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Informações da Organização */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Building2 className="h-5 w-5" />
                Informações da Organização
              </CardTitle>
              <CardDescription>
                Configure as informações básicas da sua empresa
              </CardDescription>
            </div>
            <Badge variant={canEdit ? "default" : "secondary"}>
              {currentMembership?.role === 'owner' ? 'Proprietário' :
               currentMembership?.role === 'admin' ? 'Administrador' :
               currentMembership?.role || 'Membro'}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* ID da Organização */}
          <div className="space-y-2">
            <Label>ID da Organização</Label>
            <Input
              value={currentOrganization.id}
              readOnly
              className="bg-muted font-mono text-sm"
            />
            <p className="text-xs text-muted-foreground">
              Use este ID para integrações e suporte técnico
            </p>
          </div>

          <Separator />

          {/* Nome */}
          <div className="space-y-2">
            <Label htmlFor="name">Nome da Organização *</Label>
            <Input
              id="name"
              value={formData.name}
              onChange={(e) => setFormData(prev => ({ ...prev, name: e.target.value }))}
              placeholder="Minha Empresa Ltda"
              disabled={!canEdit}
            />
          </div>

          {/* Timezone */}
          <div className="space-y-2">
            <Label htmlFor="timezone">Fuso Horário</Label>
            <Select
              value={formData.timezone}
              onValueChange={(value) => setFormData(prev => ({ ...prev, timezone: value }))}
              disabled={!canEdit}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="America/Sao_Paulo">São Paulo (GMT-3)</SelectItem>
                <SelectItem value="America/Manaus">Manaus (GMT-4)</SelectItem>
                <SelectItem value="America/Noronha">Fernando de Noronha (GMT-2)</SelectItem>
                <SelectItem value="America/Rio_Branco">Rio Branco (GMT-5)</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Usado para exibir datas e horários corretamente
            </p>
          </div>

          {/* Segmento */}
          <div className="space-y-2">
            <Label htmlFor="industry">Segmento</Label>
            <Select
              value={formData.industry}
              onValueChange={(value) => setFormData(prev => ({ ...prev, industry: value }))}
              disabled={!canEdit}
            >
              <SelectTrigger>
                <SelectValue placeholder="Selecione o segmento" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="technology">Tecnologia</SelectItem>
                <SelectItem value="retail">Varejo</SelectItem>
                <SelectItem value="services">Serviços</SelectItem>
                <SelectItem value="manufacturing">Indústria</SelectItem>
                <SelectItem value="healthcare">Saúde</SelectItem>
                <SelectItem value="education">Educação</SelectItem>
                <SelectItem value="finance">Finanças</SelectItem>
                <SelectItem value="real_estate">Imobiliário</SelectItem>
                <SelectItem value="other">Outro</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Modo de Criação de Leads */}
          <div className="space-y-2">
            <Label htmlFor="lead_creation_mode">Modo de Criação de Leads</Label>
            <Select
              value={formData.lead_creation_mode}
              onValueChange={(value: 'automatic' | 'manual') =>
                setFormData(prev => ({ ...prev, lead_creation_mode: value }))
              }
              disabled={!canEdit}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="automatic">
                  <div>
                    <div className="font-medium">Automático</div>
                    <div className="text-xs text-muted-foreground">
                      Cria leads automaticamente ao receber mensagens
                    </div>
                  </div>
                </SelectItem>
                <SelectItem value="manual">
                  <div>
                    <div className="font-medium">Manual</div>
                    <div className="text-xs text-muted-foreground">
                      Agentes criam leads manualmente quando qualificados
                    </div>
                  </div>
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <Separator />

          {/* Informações de Data */}
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <p className="text-muted-foreground flex items-center gap-2">
                <Calendar className="h-4 w-4" />
                Criada em
              </p>
              <p className="font-medium">
                {new Date(currentOrganization.created_at).toLocaleDateString('pt-BR')}
              </p>
            </div>
            <div>
              <p className="text-muted-foreground flex items-center gap-2">
                <Calendar className="h-4 w-4" />
                Atualizada em
              </p>
              <p className="font-medium">
                {new Date(currentOrganization.updated_at).toLocaleDateString('pt-BR')}
              </p>
            </div>
          </div>

          {/* Botões */}
          {canEdit && (
            <div className="flex justify-end gap-3">
              <Button
                variant="outline"
                onClick={() => {
                  setFormData({
                    name: currentOrganization.name || '',
                    timezone: currentOrganization.timezone || 'America/Sao_Paulo',
                    industry: currentOrganization.industry || '',
                    lead_creation_mode: (currentOrganization.lead_creation_mode as 'automatic' | 'manual') || 'automatic'
                  });
                }}
                disabled={loading}
              >
                Cancelar
              </Button>
              <Button onClick={handleSave} disabled={loading}>
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Salvando...
                  </>
                ) : (
                  'Salvar Alterações'
                )}
              </Button>
            </div>
          )}

          {!canEdit && (
            <p className="text-sm text-muted-foreground text-center py-2 bg-muted rounded">
              Apenas proprietários e administradores podem editar estas configurações
            </p>
          )}
        </CardContent>
      </Card>

      {/* Zona de Perigo */}
      {currentMembership?.role === 'owner' && (
        <Card className="border-destructive/50">
          <CardHeader>
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-destructive" />
              <CardTitle className="text-destructive tracking-tight">zona de perigo</CardTitle>
            </div>
            <CardDescription>
              Ações irreversíveis que afetam toda a organização
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between p-4 rounded-lg border border-destructive/30 bg-destructive/5">
              <div>
                <p className="text-sm font-medium tracking-tight">Resetar organização</p>
                <p className="text-xs text-muted-foreground">
                  Apaga todos os dados: mensagens, conversas, contatos, deals, automações, campanhas e canais
                </p>
              </div>
              <ResetOrganizationDialog />
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

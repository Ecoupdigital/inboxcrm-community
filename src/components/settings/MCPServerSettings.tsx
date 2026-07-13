import { useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Server, AlertTriangle, Shield, ShieldAlert, ShieldOff } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

interface MCPTool {
  id: string;
  name: string;
  description: string;
  riskLevel: 'low' | 'high' | 'critical';
  enabled: boolean;
}

const riskConfig = {
  low: { label: 'Baixo', color: 'bg-yellow-100 text-yellow-800', icon: Shield },
  high: { label: 'Alto', color: 'bg-orange-100 text-orange-800', icon: ShieldAlert },
  critical: { label: 'Crítico', color: 'bg-red-100 text-red-800', icon: ShieldOff },
};

export function MCPServerSettings() {
  const { toast } = useToast();
  const [serverEnabled, setServerEnabled] = useState(false);
  const [tools, setTools] = useState<MCPTool[]>([
    {
      id: 'create_lead',
      name: 'Criar Lead',
      description: 'Cria um novo lead no CRM com informações de contato, endereço e tags personalizadas',
      riskLevel: 'low',
      enabled: false,
    },
    {
      id: 'get_lead',
      name: 'Consultar Lead',
      description: 'Recupera um lead específico pelo ID com todas as suas informações',
      riskLevel: 'low',
      enabled: false,
    },
    {
      id: 'list_leads',
      name: 'Listar Leads',
      description: 'Lista leads com filtros opcionais e paginação',
      riskLevel: 'low',
      enabled: false,
    },
    {
      id: 'update_lead',
      name: 'Atualizar Lead',
      description: 'Atualiza as informações de um lead existente',
      riskLevel: 'high',
      enabled: false,
    },
    {
      id: 'delete_lead',
      name: 'Excluir Lead',
      description: 'Exclui um lead do CRM',
      riskLevel: 'critical',
      enabled: false,
    },
    {
      id: 'create_deal',
      name: 'Criar Negócio',
      description: 'Cria um novo negócio/deal vinculado a um lead em uma pipeline',
      riskLevel: 'low',
      enabled: false,
    },
    {
      id: 'update_deal',
      name: 'Atualizar Negócio',
      description: 'Atualiza informações de um negócio existente, incluindo etapa e valor',
      riskLevel: 'high',
      enabled: false,
    },
    {
      id: 'send_message',
      name: 'Enviar Mensagem',
      description: 'Envia uma mensagem via WhatsApp ou Instagram para um contato',
      riskLevel: 'high',
      enabled: false,
    },
    {
      id: 'search_knowledge',
      name: 'Buscar Base de Conhecimento',
      description: 'Realiza busca semântica na base de conhecimento usando embeddings',
      riskLevel: 'low',
      enabled: false,
    },
  ]);

  const toggleTool = (toolId: string) => {
    setTools(prev => prev.map(t =>
      t.id === toolId ? { ...t, enabled: !t.enabled } : t
    ));
    toast({
      title: 'Ferramenta atualizada',
      description: `Configuração salva com sucesso`,
    });
  };

  const toggleServer = (enabled: boolean) => {
    setServerEnabled(enabled);
    if (!enabled) {
      setTools(prev => prev.map(t => ({ ...t, enabled: false })));
    }
    toast({
      title: enabled ? 'Servidor MCP ativado' : 'Servidor MCP desativado',
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold">Ferramentas MCP</h2>
        <p className="text-muted-foreground">
          Gerencie as configurações individuais das ferramentas do Model Context Protocol
        </p>
      </div>

      {/* Global Status */}
      <Card>
        <CardContent className="p-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Server className="w-5 h-5 text-primary" />
            <div>
              <span className="font-semibold">Status do Servidor MCP</span>
              <Badge variant="secondary" className={`ml-2 ${serverEnabled ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-700'}`}>
                {serverEnabled ? 'Ativado' : 'Desativado'}
              </Badge>
            </div>
          </div>
          <Switch checked={serverEnabled} onCheckedChange={toggleServer} />
        </CardContent>
      </Card>

      {/* Tools List */}
      <div className="space-y-3">
        {tools.map(tool => {
          const risk = riskConfig[tool.riskLevel];
          const RiskIcon = risk.icon;
          return (
            <Card key={tool.id} className={!serverEnabled ? 'opacity-50' : ''}>
              <CardContent className="p-4 flex items-center justify-between">
                <div className="flex-1 min-w-0 mr-4">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="font-semibold">{tool.name}</span>
                    <Badge variant="secondary" className={risk.color}>
                      <RiskIcon className="w-3 h-3 mr-1" />
                      {risk.label}
                    </Badge>
                  </div>
                  <p className="text-sm text-muted-foreground">{tool.description}</p>
                </div>
                <Switch
                  checked={tool.enabled}
                  onCheckedChange={() => toggleTool(tool.id)}
                  disabled={!serverEnabled}
                />
              </CardContent>
            </Card>
          );
        })}
      </div>

      {!serverEnabled && (
        <div className="flex items-center gap-2 p-3 bg-yellow-50 border border-yellow-200 rounded-lg text-sm">
          <AlertTriangle className="w-4 h-4 text-yellow-600 flex-shrink-0" />
          <span className="text-yellow-800">
            Ative o servidor MCP para configurar as ferramentas individualmente.
          </span>
        </div>
      )}
    </div>
  );
}

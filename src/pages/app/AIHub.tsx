/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useMemo } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Bot,
  Plus,
  Search,
  Users,
  Wrench,
  Zap,
  Activity,
  Copy,
  Trash2,
  MoreVertical,
  Sparkles,
} from 'lucide-react';
import { useAIAgents, type AIAgent } from '@/hooks/useAIAgents';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useConfirm } from '@/hooks/useConfirm';
import { CreateAgentDialog } from '@/components/ai-hub/CreateAgentDialog';
import { ManageTemplatesDialog } from '@/components/ai-hub/ManageTemplatesDialog';
import { formatDistanceToNow } from 'date-fns';
import { ptBR } from 'date-fns/locale';

export default function AIHub() {
  const { agents, loading, deleteAgent, duplicateAgent } = useAIAgents();
  const [searchTerm, setSearchTerm] = useState('');
  const debouncedSearch = useDebouncedValue(searchTerm, 200);
  const [filterType, setFilterType] = useState<'all' | 'primary' | 'secondary'>('all');
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [manageTemplatesOpen, setManageTemplatesOpen] = useState(false);
  const [editingAgent, setEditingAgent] = useState<AIAgent | null>(null);
  const { confirm, ConfirmDialog } = useConfirm();

  // Filtrar agents
  const filteredAgents = useMemo(() => agents.filter((agent) => {
    const matchesSearch =
      agent.display_name.toLowerCase().includes(debouncedSearch.toLowerCase()) ||
      agent.agent_name.toLowerCase().includes(debouncedSearch.toLowerCase()) ||
      agent.description?.toLowerCase().includes(debouncedSearch.toLowerCase());

    const matchesType = filterType === 'all' || agent.agent_type === filterType;

    return matchesSearch && matchesType;
  }), [agents, debouncedSearch, filterType]);

  // Estatísticas
  const stats = useMemo(() => ({
    total: agents.length,
    primary: agents.filter((a) => a.agent_type === 'primary').length,
    secondary: agents.filter((a) => a.agent_type === 'secondary').length,
    advancedMode: agents.filter((a) => a.advanced_mode).length,
  }), [agents]);

  const handleDelete = async (agent: AIAgent) => {
    if (
      await confirm({
        title: "Excluir agente de IA",
        description: `Tem certeza que deseja excluir "${agent.display_name}"? Esta acao nao pode ser desfeita.`,
        confirmText: "Excluir",
        destructive: true,
      })
    ) {
      await deleteAgent(agent.id);
    }
  };

  const handleEditAgent = (agent: AIAgent) => {
    setEditingAgent(agent);
    setCreateDialogOpen(true);
  };

  return (
    <AppLayout title="AI Hub">
      <div className="flex flex-col gap-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 basis-full sm:basis-auto sm:flex-1">
            <h1 className="text-[28px] leading-tight tracking-tight text-foreground">
              AI Hub
            </h1>
            <p className="text-sm text-muted-foreground tracking-tight">
              Crie e gerencie seus AI agents centralmente
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <Button variant="outline" onClick={() => setManageTemplatesOpen(true)}>
              <Sparkles className="h-4 w-4 mr-2" />
              Gerenciar templates
            </Button>
            <Button onClick={() => { setEditingAgent(null); setCreateDialogOpen(true); }}>
              <Plus className="h-4 w-4 mr-2" />
              Criar agent
            </Button>
          </div>
        </div>

        {/* Stats Cards */}
        <div className="grid gap-4 md:grid-cols-4">
          <Card variant="hud" className="border-t-2 border-t-primary">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <span className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Total de agents</span>
              <Bot className="h-4 w-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-mono tabular-nums text-foreground">{stats.total}</div>
              <p className="text-[11px] font-mono text-muted-foreground">
                Configurados no sistema
              </p>
            </CardContent>
          </Card>

          <Card variant="hud" className="border-t-2 border-t-info">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <span className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">primary agents</span>
              <Users className="h-4 w-4 text-info" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-mono tabular-nums text-foreground">{stats.primary}</div>
              <p className="text-[11px] font-mono text-muted-foreground">
                Podem herdar de outros
              </p>
            </CardContent>
          </Card>

          <Card variant="hud" className="border-t-2 border-t-success">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <span className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">secondary agents</span>
              <Wrench className="h-4 w-4 text-success" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-mono tabular-nums text-foreground">{stats.secondary}</div>
              <p className="text-[11px] font-mono text-muted-foreground">
                Reutilizáveis por outros
              </p>
            </CardContent>
          </Card>

          <Card variant="hud" className="border-t-2 border-t-warning">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <span className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">advanced mode</span>
              <Activity className="h-4 w-4 text-warning" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-mono tabular-nums text-foreground">{stats.advancedMode}</div>
              <p className="text-[11px] font-mono text-muted-foreground">
                Não enviam automaticamente
              </p>
            </CardContent>
          </Card>
        </div>

        {/* Filters */}
        <div className="flex items-center gap-4">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="> Buscar agents por nome ou descrição..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-9"
            />
          </div>

          <Select value={filterType} onValueChange={(v: any) => setFilterType(v)}>
            <SelectTrigger className="w-[180px]" aria-label="Filtrar agentes por tipo">
              <SelectValue placeholder="Filtrar por tipo" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os agents</SelectItem>
              <SelectItem value="primary">primary agents</SelectItem>
              <SelectItem value="secondary">secondary agents</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Agents List */}
        {loading ? (
          <div className="text-center py-12 text-muted-foreground font-mono text-sm">
            // Carregando agents...
          </div>
        ) : filteredAgents.length === 0 ? (
          <Card variant="hud">
            <CardContent className="flex flex-col items-center justify-center py-12 space-y-3">
              <Bot className="h-12 w-12 text-muted-foreground mb-2" />
              <div className="text-sm font-mono text-muted-foreground">
                // Nenhum agent encontrado
              </div>
              <p className="text-sm text-muted-foreground text-center max-w-md">
                {searchTerm || filterType !== 'all'
                  ? 'Tente ajustar os filtros de busca'
                  : 'Crie seu primeiro agent usando um template pré-configurado ou do zero'}
              </p>
              <div className="pt-2">
                <Button onClick={() => setCreateDialogOpen(true)}>
                  <Plus className="h-4 w-4 mr-2" />
                  Criar primeiro agent
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filteredAgents.map((agent) => (
              <Card
                key={agent.id}
                variant="hud"
                className="transition-colors hover:border-primary/40 cursor-pointer"
                onClick={() => handleEditAgent(agent)}
              >
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 flex-1 min-w-0">
                      <Bot className="h-5 w-5 text-primary flex-shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-base text-foreground tracking-tight truncate">
                          {agent.display_name}
                        </div>
                        <div className="text-[11px] font-mono text-muted-foreground truncate">
                          {agent.agent_name}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`badge-uppercase ${
                        agent.agent_type === 'primary'
                          ? 'bg-primary/15 text-primary-accessible border border-primary/30'
                          : 'bg-muted text-muted-foreground border border-border/40'
                      }`}>
                        {agent.agent_type}
                      </span>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 w-6 p-0"
                            aria-label="Mais opções"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <MoreVertical className="h-3 w-3" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={(e) => { e.stopPropagation(); duplicateAgent(agent.id); }}>
                            <Copy className="mr-2 h-4 w-4" />
                            Duplicar
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={(e) => { e.stopPropagation(); handleDelete(agent); }}
                            className="text-destructive focus:text-destructive"
                          >
                            <Trash2 className="mr-2 h-4 w-4" />
                            Excluir
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                  {agent.description && (
                    <p className="text-xs text-muted-foreground mt-2 line-clamp-2">
                      {agent.description}
                    </p>
                  )}
                </CardHeader>
                <CardContent className="space-y-3">
                  {/* Model & Temperature */}
                  <div className="flex items-center gap-4 text-[11px] font-mono tabular-nums">
                    <div>
                      <span className="text-muted-foreground uppercase tracking-[0.12em]">model:</span>{' '}
                      <span className="text-foreground">{agent.model}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground uppercase tracking-[0.12em]">temp:</span>{' '}
                      <span className="text-foreground">{agent.temperature}</span>
                    </div>
                  </div>

                  {/* Tools */}
                  <div>
                    <div className="flex items-center gap-1 text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground mb-1">
                      <Wrench className="h-3 w-3" />
                      <span>tools ({agent.enabled_tools.length})</span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {agent.enabled_tools.length === 0 ? (
                        <span className="text-[11px] text-muted-foreground font-mono">// Nenhuma tool</span>
                      ) : (
                        <>
                          {agent.enabled_tools.slice(0, 2).map((tool) => (
                            <span key={tool} className="badge-uppercase bg-muted text-muted-foreground border border-border/40">
                              {tool}
                            </span>
                          ))}
                          {agent.enabled_tools.length > 2 && (
                            <span className="badge-uppercase bg-muted text-muted-foreground border border-border/40 font-mono">
                              +{agent.enabled_tools.length - 2}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {/* Inheritance */}
                  {agent.agent_type === 'primary' && agent.inherits_from.length > 0 && (
                    <div>
                      <div className="flex items-center gap-1 text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground mb-1">
                        <Zap className="h-3 w-3" />
                        <span>Herda de</span>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {agent.inherits_from.map((inheritedAgent) => (
                          <span key={inheritedAgent} className="badge-uppercase bg-primary/10 text-primary-accessible border border-primary/20">
                            {inheritedAgent}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Advanced Mode Badge */}
                  {agent.advanced_mode && (
                    <span className="badge-uppercase bg-warning/15 text-warning border border-warning/30 inline-flex items-center gap-1">
                      <Activity className="h-3 w-3" />
                      advanced mode
                    </span>
                  )}

                  {/* Timestamp */}
                  <div className="text-[10px] text-muted-foreground font-mono pt-2 border-t border-border/40">
                    Criado {formatDistanceToNow(new Date(agent.created_at), {
                      addSuffix: true,
                      locale: ptBR,
                    })}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {/* Info Card */}
        <Card variant="hud" className="border-l-2 border-l-primary/60">
          <CardHeader>
            <div className="text-base flex items-center gap-2 tracking-tight">
              <Zap className="h-5 w-5 text-primary" />
              Como usar seus agents
            </div>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            <p className="font-mono text-xs">
              <span className="text-primary">01</span> Crie agents aqui no AI Hub usando templates ou do zero
            </p>
            <p className="font-mono text-xs">
              <span className="text-primary">02</span> No flow builder, arraste o nó "AI Chat"
            </p>
            <p className="font-mono text-xs">
              <span className="text-primary">03</span> Selecione o agent que você criou no dropdown
            </p>
            <p className="font-mono text-xs">
              <span className="text-primary">04</span> Pronto! O agent com todas as configurações será usado
            </p>
            <p className="text-[11px] font-mono text-muted-foreground pt-2 border-t border-border/40">
              // Agents <span className="text-primary">primary</span> podem herdar tools de agents <span className="text-primary">secondary</span>
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Dialogs */}
      <CreateAgentDialog
        open={createDialogOpen}
        onOpenChange={(open) => {
          setCreateDialogOpen(open);
          if (!open) setEditingAgent(null);
        }}
        agentToEdit={editingAgent}
      />
      <ManageTemplatesDialog open={manageTemplatesOpen} onOpenChange={setManageTemplatesOpen} />
      {ConfirmDialog}
    </AppLayout>
  );
}

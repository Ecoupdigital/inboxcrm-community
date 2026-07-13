/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect, useMemo } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { CodeBlock } from '@/components/ui/code-block';
import { TerminalCard } from '@/components/ui/terminal-card';
import { toast } from 'sonner';
import {
  Wrench,
  Play,
  Activity,
  Code,
  CheckCircle2,
  XCircle,
  Clock,
  Sparkles,
  Globe,
} from 'lucide-react';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useNavigate, Link } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { formatDistanceToNow } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { SystemToolsList } from '@/components/ai-hub/SystemToolsList';
import { History } from 'lucide-react';

interface AITool {
  id: string;
  org_id: string | null;
  name: string;
  description: string;
  parameters_schema: any;
  is_system_tool: boolean;
  is_active: boolean;
  category: 'crm' | 'communication' | 'task' | 'automation';
  execution_count: number;
  last_executed_at: string | null;
  created_at: string;
  updated_at: string;
}

interface FunctionCall {
  id: string;
  function_name: string;
  arguments: any;
  result: any;
  status: 'pending' | 'success' | 'failed';
  error_message: string | null;
  duration_ms: number;
  created_at: string;
}

export default function AITools() {
  const { currentOrganization } = useOrganizationContext();
  const navigate = useNavigate();
    const [isLoading, setIsLoading] = useState(false);
  const [tools, setTools] = useState<AITool[]>([]);
  const [functionCalls, setFunctionCalls] = useState<FunctionCall[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [testDialogOpen, setTestDialogOpen] = useState(false);
  const [selectedTool, setSelectedTool] = useState<AITool | null>(null);
  const [testArguments, setTestArguments] = useState('{}');
  const [testResult, setTestResult] = useState<any>(null);

  // Carregar tools (globais org_id NULL + per-org, sem filtro de is_active pra mostrar ativas e inativas)
  // Respeita overrides is_disabled da org (fase 47): tools globais com override is_disabled=true sao ocultadas
  const loadTools = async () => {
    if (!currentOrganization?.id) return;

    const [{ data, error }, { data: overrides }] = await Promise.all([
      supabase
        .from('ai_tools_crmecoup')
        .select('*')
        .or(`org_id.eq.${currentOrganization.id},org_id.is.null`)
        .order('category')
        .order('name'),
      supabase
        .from('ai_tool_org_overrides_crmecoup')
        .select('tool_name, is_disabled, description_override')
        .eq('org_id', currentOrganization.id),
    ]);

    if (error) {
      console.error('Error loading tools:', error);
      toast.error('Erro ao carregar tools');
      return;
    }

    const overrideByName = new Map((overrides ?? []).map(o => [o.tool_name, o]));
    const filtered = (data || [])
      .filter(t => !(t.org_id === null && overrideByName.get(t.name)?.is_disabled))
      .map(t => {
        const ov = t.org_id === null ? overrideByName.get(t.name) : undefined;
        return { ...t, description: ov?.description_override || t.description };
      });

    setTools(filtered as unknown as AITool[]);
  };

  // Carregar histórico de execuções
  const loadFunctionCalls = async () => {
    if (!currentOrganization?.id) return;

    const { data, error } = await supabase
      .from('ai_function_calls_crmecoup')
      .select('*')
      .eq('org_id', currentOrganization.id)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      console.error('Error loading function calls:', error);
      return;
    }

    setFunctionCalls((data || []) as unknown as FunctionCall[]);
  };

  useEffect(() => {
    loadTools();
    loadFunctionCalls();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentOrganization?.id]);

  // Filtrar tools por categoria
  const filteredTools = useMemo(() => selectedCategory === 'all'
    ? tools
    : tools.filter(t => t.category === selectedCategory), [tools, selectedCategory]);

  // Toggle ativo/inativo — apenas tools per-org; globais (org_id null) gerenciadas via aba System
  const handleToggleActive = async (tool: AITool) => {
    if (!tool.org_id) {
      toast.info('System tools globais são gerenciadas por organização na aba "System" (overrides).');
      return;
    }

    const { error } = await supabase
      .from('ai_tools_crmecoup')
      .update({ is_active: !tool.is_active })
      .eq('id', tool.id);

    if (error) {
      toast.error('Erro ao atualizar tool');
      return;
    }

    toast.success(!tool.is_active ? 'Tool ativada' : 'Tool desativada');
    loadTools();
  };

  // Testar tool
  const handleTestTool = async () => {
    if (!selectedTool || !currentOrganization?.id) return;

    setIsLoading(true);
    setTestResult(null);

    try {
      let args = {};
      try {
        args = JSON.parse(testArguments);
      } catch {
        toast.error('JSON inválido nos argumentos');
        setIsLoading(false);
        return;
      }

      const { data, error } = await supabase.functions.invoke('ai-function-executor', {
        body: {
          function_name: selectedTool.name,
          arguments: args,
          org_id: currentOrganization.id,
        },
      });

      if (error) throw error;

      setTestResult(data);

      if (data.success) {
        toast.success('Tool executada com sucesso!');
      } else {
        toast.error(`Erro: ${data.error}`);
      }

      loadFunctionCalls();
      loadTools();
    } catch (error: any) {
      console.error('Error testing tool:', error);
      toast.error(error.message || 'Erro ao executar tool');
      setTestResult({ success: false, error: error.message });
    } finally {
      setIsLoading(false);
    }
  };

  const getCategoryTokenClasses = (category: string) => {
    switch (category) {
      case 'crm':
        return 'bg-info/15 text-info border border-info/30';
      case 'communication':
        return 'bg-success/15 text-success border border-success/30';
      case 'task':
        return 'bg-primary/15 text-primary-accessible border border-primary/30';
      case 'automation':
        return 'bg-warning/15 text-warning border border-warning/30';
      default:
        return 'bg-muted text-muted-foreground border border-border/40';
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'success':
        return <CheckCircle2 className="h-4 w-4 text-success" />;
      case 'failed':
        return <XCircle className="h-4 w-4 text-destructive" />;
      default:
        return <Clock className="h-4 w-4 text-warning" />;
    }
  };

  // Estatísticas
  const stats = useMemo(() => ({
    total: tools.length,
    active: tools.filter(t => t.is_active).length,
    totalExecutions: tools.reduce((sum, t) => sum + t.execution_count, 0),
    categories: {
      crm: tools.filter(t => t.category === 'crm').length,
      communication: tools.filter(t => t.category === 'communication').length,
      task: tools.filter(t => t.category === 'task').length,
      automation: tools.filter(t => t.category === 'automation').length,
    },
  }), [tools]);

  return (
    <AppLayout title="AI Tools">
      <div className="flex-1 space-y-6 p-8">
        <div className="flex items-center justify-between">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <Wrench className="h-6 w-6 text-primary" />
              <h1 className="text-[28px] leading-tight tracking-tight text-foreground">
                AI Tools
              </h1>
            </div>
            <p className="text-sm text-muted-foreground tracking-tight">
              Gerencie as ferramentas que a IA pode executar durante automações
            </p>
          </div>
          <Button
            onClick={() => navigate('/app/ai-tools/builder')}
            className="gap-2"
            variant="outline"
          >
            <Sparkles className="h-4 w-4" />
            Custom Tools Builder
          </Button>
        </div>

        {/* Estatísticas */}
        <div className="grid gap-4 md:grid-cols-4">
          <Card variant="hud" className="border-t-2 border-t-primary">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <span className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Total de tools</span>
              <Wrench className="h-4 w-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-mono tabular-nums text-foreground">{stats.total}</div>
              <p className="text-[11px] font-mono text-muted-foreground">
                {stats.active} ativas
              </p>
            </CardContent>
          </Card>

          <Card variant="hud" className="border-t-2 border-t-success">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <span className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Execuções</span>
              <Activity className="h-4 w-4 text-success" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-mono tabular-nums text-foreground">{stats.totalExecutions}</div>
              <p className="text-[11px] font-mono text-muted-foreground">
                total de chamadas
              </p>
            </CardContent>
          </Card>

          <Card variant="hud" className="border-t-2 border-t-info">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <span className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">crm tools</span>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-mono tabular-nums text-foreground">{stats.categories.crm}</div>
            </CardContent>
          </Card>

          <Card variant="hud" className="border-t-2 border-t-warning">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <span className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">outras</span>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-mono tabular-nums text-foreground">
                {stats.categories.communication + stats.categories.task + stats.categories.automation}
              </div>
            </CardContent>
          </Card>
        </div>

        <Tabs defaultValue="tools" className="space-y-6">
          <TabsList>
            <TabsTrigger value="tools">
              <Wrench className="h-4 w-4 mr-2" />
              Tools disponíveis
            </TabsTrigger>
            <TabsTrigger value="system">
              <Globe className="h-4 w-4 mr-2" />
              System Tools
            </TabsTrigger>
            <TabsTrigger value="logs">
              <Activity className="h-4 w-4 mr-2" />
              Histórico de execuções
            </TabsTrigger>
          </TabsList>

          {/* Tab: Tools */}
          <TabsContent value="tools" className="space-y-6">
            {/* Filtro por categoria */}
            <div className="flex items-center gap-2">
              <Label className="text-[11px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Filtrar por categoria:</Label>
              <Select value={selectedCategory} onValueChange={setSelectedCategory}>
                <SelectTrigger className="w-[200px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todas</SelectItem>
                  <SelectItem value="crm">crm</SelectItem>
                  <SelectItem value="communication">communication</SelectItem>
                  <SelectItem value="task">task</SelectItem>
                  <SelectItem value="automation">automation</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Lista de Tools */}
            {filteredTools.length === 0 && (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <Wrench className="h-10 w-10 text-muted-foreground/40 mb-4" />
                <p className="text-sm font-medium text-muted-foreground">Nenhuma tool disponível ainda</p>
                <p className="text-xs text-muted-foreground/70 mt-1">Tools de sistema aparecem aqui quando habilitadas pela plataforma</p>
              </div>
            )}
            <div className="grid gap-4 md:grid-cols-2">
              {filteredTools.map((tool) => (
                <Card key={tool.id} variant="hud" className="transition-colors hover:border-primary/40">
                  <CardHeader>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Code className="h-5 w-5 text-primary flex-shrink-0" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <div className="text-base text-foreground tracking-tight truncate font-mono">{tool.name}</div>
                            {tool.org_id === null && (
                              <Badge variant="outline" className="text-[10px] font-mono px-1.5 py-0 h-5 border-info/40 text-info shrink-0">
                                system · global
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5 truncate">
                            {tool.description}
                          </p>
                        </div>
                      </div>
                      <span className={`badge-uppercase ${getCategoryTokenClasses(tool.category)} shrink-0`}>
                        {tool.category}
                      </span>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      {/* Estatísticas */}
                      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                        <span className="text-muted-foreground uppercase tracking-[0.12em]">Execuções:</span>
                        <span className="text-foreground">{tool.execution_count}</span>
                      </div>

                      {tool.last_executed_at && (
                        <div className="flex items-center justify-between text-[11px] font-mono">
                          <span className="text-muted-foreground uppercase tracking-[0.12em]">Última:</span>
                          <span className="text-foreground">
                            {formatDistanceToNow(new Date(tool.last_executed_at), {
                              addSuffix: true,
                              locale: ptBR,
                            })}
                          </span>
                        </div>
                      )}

                      {/* Ações */}
                      <div className="flex items-center gap-2 pt-2 border-t border-border/40">
                        <Dialog open={testDialogOpen && selectedTool?.id === tool.id} onOpenChange={(open) => {
                          setTestDialogOpen(open);
                          if (open) {
                            setSelectedTool(tool);
                            setTestArguments(JSON.stringify(tool.parameters_schema?.properties || {}, null, 2));
                            setTestResult(null);
                          }
                        }}>
                          <DialogTrigger asChild>
                            <Button variant="outline" size="sm">
                              <Play className="h-4 w-4 mr-2" />
                              Testar
                            </Button>
                          </DialogTrigger>
                          <DialogContent className="sm:max-w-2xl">
                            <DialogHeader>
                              <DialogTitle className="tracking-tight font-mono">Testar tool: {tool.name}</DialogTitle>
                              <DialogDescription>
                                {tool.description}
                              </DialogDescription>
                            </DialogHeader>
                            <div className="space-y-4">
                              <div className="space-y-2">
                                <Label className="text-[11px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Argumentos (JSON)</Label>
                                <Textarea
                                  rows={10}
                                  value={testArguments}
                                  onChange={(e) => setTestArguments(e.target.value)}
                                  placeholder='{"contact_id": "uuid-aqui"}'
                                  className="font-mono text-sm"
                                />
                              </div>

                              {testResult && (
                                <div className="space-y-2">
                                  <Label className="text-[11px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Resultado</Label>
                                  <CodeBlock
                                    code={JSON.stringify(testResult, null, 2)}
                                    language="json"
                                    maxHeight={320}
                                  />
                                </div>
                              )}

                              <Button onClick={handleTestTool} disabled={isLoading}>
                                {isLoading ? 'Executando...' : 'Executar tool'}
                              </Button>
                            </div>
                          </DialogContent>
                        </Dialog>

                        {tool.org_id !== null && !tool.is_system_tool && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleToggleActive(tool)}
                          >
                            {tool.is_active ? 'desativar' : 'ativar'}
                          </Button>
                        )}

                        {tool.org_id === null && (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled
                            title="Gerencie na aba System"
                            className="opacity-50 cursor-not-allowed"
                          >
                            global
                          </Button>
                        )}

                        {tool.org_id !== null && tool.is_system_tool && (
                          <span className="badge-uppercase bg-info/15 text-info border border-info/30">
                            sistema
                          </span>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </TabsContent>

          {/* Tab: System Tools */}
          <TabsContent value="system" className="space-y-6">
            <Card variant="hud">
              <CardHeader>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Globe className="h-4 w-4 text-info" />
                      <div className="text-base tracking-tight">system tools globais</div>
                    </div>
                    <p className="text-xs text-muted-foreground font-mono mt-1">
                      // tools compartilhadas no catalogo global. Sua org pode customizar descricao,
                      parametros ou desativar individualmente sem alterar o original.
                    </p>
                  </div>
                  {false && (
                    <Button variant="outline" size="sm" asChild className="shrink-0">
                      <Link to="/admin/ai-tools/audit-log">
                        <History className="h-4 w-4 mr-2" />
                        Ver audit log
                      </Link>
                    </Button>
                  )}
                </div>
              </CardHeader>
              <CardContent>
                <SystemToolsList />
              </CardContent>
            </Card>
          </TabsContent>

          {/* Tab: Logs */}
          <TabsContent value="logs" className="space-y-6 overflow-hidden max-w-full">
            <Card variant="hud">
              <CardHeader>
                <div className="text-base tracking-tight">últimas 50 execuções</div>
                <p className="text-xs text-muted-foreground font-mono">
                  // Histórico de chamadas de função da IA
                </p>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {functionCalls.length === 0 ? (
                    <div className="text-center py-8 text-muted-foreground font-mono text-sm">
                      // nenhuma execução registrada ainda
                    </div>
                  ) : (
                    functionCalls.map((call) => (
                      <div
                        key={call.id}
                        className="flex items-start gap-4 p-4 border border-border/50 rounded-md bg-card/40 hover:bg-accent/40 transition-colors overflow-hidden"
                      >
                        <div className="mt-1">{getStatusIcon(call.status)}</div>
                        <div className="flex-1 space-y-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-foreground">{call.function_name}</span>
                            <span className="badge-uppercase bg-muted text-muted-foreground border border-border/40 font-mono tabular-nums">
                              {call.duration_ms}ms
                            </span>
                          </div>
                          <p className="text-[11px] text-muted-foreground font-mono">
                            {formatDistanceToNow(new Date(call.created_at), {
                              addSuffix: true,
                              locale: ptBR,
                            })}
                          </p>
                          {call.error_message && (
                            <p className="text-xs text-destructive font-mono">
                              // erro: {call.error_message}
                            </p>
                          )}
                        </div>
                        <details className="text-xs min-w-0 overflow-hidden max-w-[400px]">
                          <summary className="cursor-pointer text-muted-foreground hover:text-foreground font-mono">
                            {`// ver detalhes`}
                          </summary>
                          <div className="mt-2 space-y-2 overflow-hidden">
                            <TerminalCard title={`${call.function_name}.arguments`} padded={false} className="overflow-hidden">
                              <CodeBlock
                                code={JSON.stringify(call.arguments ?? {}, null, 2)}
                                language="json"
                                copy={false}
                                className="border-0 rounded-none overflow-x-auto"
                                maxHeight={220}
                              />
                            </TerminalCard>
                            {call.result && (
                              <TerminalCard title={`${call.function_name}.result`} padded={false} className="overflow-hidden">
                                <CodeBlock
                                  code={JSON.stringify(call.result, null, 2)}
                                  language="json"
                                  copy={false}
                                  className="border-0 rounded-none overflow-x-auto"
                                  maxHeight={220}
                                />
                              </TerminalCard>
                            )}
                          </div>
                        </details>
                      </div>
                    ))
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </AppLayout>
  );
}

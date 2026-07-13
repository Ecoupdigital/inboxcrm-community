/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';
import { Play, CheckCircle, XCircle, Clock, AlertCircle, Loader2, FlaskConical } from 'lucide-react';
import { Separator } from '@/components/ui/separator';
import { supabase } from '@/integrations/supabase/client';
import { ContactSingleSelect, type SimpleContact } from '@/components/automations/config/ContactSingleSelect';
import type { Automation, AutomationNode, AutomationEdge } from '@/types/automation';

interface TestAutomationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  automation: Automation;
  nodes: AutomationNode[];
  edges: AutomationEdge[];
  // Fallback offline opcional (dry-run client-side legado). O caminho primário
  // é o simulate server-side real (Fase 74-02).
  onTest?: (contextData?: unknown) => Promise<TestExecutionResult>;
}

// Fase 74-02: shape do log de nó devolvido pelo executor.
interface ExecutorNodeLog {
  node_id?: string;
  node_type?: string;
  node_subtype?: string;
  status?: string;
  duration_ms?: number;
  output?: {
    simulated?: boolean;
    would?: { subtype?: string };
    would_wait?: string;
    [k: string]: unknown;
  };
  error?: string;
}

// Rotula "faria" no log a partir do output simulado. Garantia real está no servidor.
function describeWould(output: ExecutorNodeLog['output']): string | null {
  if (output && output.simulated === true) {
    if (output.would_wait) return `faria esperar (${output.would_wait})`;
    const subtype = output.would?.subtype ?? 'ação';
    return `faria: ${subtype} (nenhum efeito real)`;
  }
  return null;
}

export interface TestExecutionLog {
  id: string;
  nodeId: string;
  nodeName: string;
  nodeType: string;
  status: 'pending' | 'running' | 'success' | 'error' | 'skipped';
  message: string;
  timestamp: Date;
  duration?: number;
  output?: any;
  error?: string;
}

export interface TestExecutionResult {
  success: boolean;
  logs: TestExecutionLog[];
  totalDuration: number;
  nodesExecuted: number;
  nodesFailed: number;
  nodesSkipped: number;
}

export function TestAutomationDialog({
  open,
  onOpenChange,
  automation,
  nodes,
  edges,
  onTest,
}: TestAutomationDialogProps) {
  const [isRunning, setIsRunning] = useState(false);
  const [result, setResult] = useState<TestExecutionResult | null>(null);
  const [logs, setLogs] = useState<TestExecutionLog[]>([]);
  const [selectedContact, setSelectedContact] = useState<SimpleContact | null>(null);

  // Fase 74-02: dry-run REAL no servidor. Condições/branching avaliam de verdade,
  // toda ação com side-effect é curto-circuitada (zero envio/escrita).
  const runServerSimulate = async (): Promise<TestExecutionResult> => {
    const startedAt = Date.now();
    const { data, error } = await supabase.functions.invoke('automation-executor', {
      body: {
        automation_id: automation.id,
        org_id: automation.org_id,
        simulate: true,
        trigger_data: {
          org_id: automation.org_id,
          contact_id: selectedContact?.id,
        },
        context: selectedContact ? { contact: selectedContact } : {},
      },
    });

    if (error) throw new Error(error.message || 'Falha ao executar simulação');
    if (data?.error) throw new Error(data.error);

    const rawLogs: ExecutorNodeLog[] = Array.isArray(data?.logs) ? data.logs : [];
    const mapped: TestExecutionLog[] = rawLogs.map((l, i) => {
      const would = describeWould(l.output);
      const status: TestExecutionLog['status'] =
        l.status === 'completed' ? 'success'
        : l.status === 'failed' || l.status === 'error' ? 'error'
        : l.status === 'skipped' ? 'skipped'
        : 'success';
      return {
        id: `${l.node_id ?? 'node'}-${i}`,
        nodeId: l.node_id ?? '',
        nodeName: l.node_subtype ?? l.node_type ?? 'nó',
        nodeType: l.node_type ?? 'action',
        status,
        message: would
          ? `🧪 Simulado — ${would}`
          : `${l.node_subtype ?? l.node_type ?? 'nó'} avaliado`,
        timestamp: new Date(),
        duration: l.duration_ms,
        output: l.output,
        error: l.error,
      };
    });

    return {
      success: data?.success ?? true,
      logs: mapped,
      totalDuration: Date.now() - startedAt,
      nodesExecuted: data?.completed_nodes ?? mapped.filter((m) => m.status === 'success').length,
      nodesFailed: data?.failed_nodes ?? mapped.filter((m) => m.status === 'error').length,
      nodesSkipped: mapped.filter((m) => m.status === 'skipped').length,
    };
  };

  const handleRunTest = async () => {
    setIsRunning(true);
    setResult(null);
    setLogs([]);

    try {
      // Caminho primário: simulate server-side real. Fallback: onTest legado.
      const testResult = automation.id
        ? await runServerSimulate()
        : await (onTest?.({ contact: selectedContact ?? undefined }) ??
            Promise.reject(new Error('Nenhum executor disponível')));
      setResult(testResult);
      setLogs(testResult.logs);
    } catch (error: any) {
      console.error('Error running test:', error);
      setResult({
        success: false,
        logs: [{
          id: 'error',
          nodeId: '',
          nodeName: 'Sistema',
          nodeType: 'system',
          status: 'error',
          message: error.message || 'Erro ao executar teste',
          timestamp: new Date(),
          error: error.message,
        }],
        totalDuration: 0,
        nodesExecuted: 0,
        nodesFailed: 1,
        nodesSkipped: 0,
      });
    } finally {
      setIsRunning(false);
    }
  };

  const getStatusIcon = (status: TestExecutionLog['status']) => {
    switch (status) {
      case 'running':
        return <Loader2 className="h-4 w-4 animate-spin text-info" />;
      case 'success':
        return <CheckCircle className="h-4 w-4 text-success" />;
      case 'error':
        return <XCircle className="h-4 w-4 text-destructive" />;
      case 'skipped':
        return <AlertCircle className="h-4 w-4 text-muted-foreground" />;
      case 'pending':
        return <Clock className="h-4 w-4 text-muted-foreground/60" />;
    }
  };

  const getStatusBadge = (status: TestExecutionLog['status']) => {
    const variants: Record<string, any> = {
      running: 'default',
      success: 'default',
      error: 'destructive',
      skipped: 'secondary',
      pending: 'outline',
    };

    const labels: Record<string, string> = {
      running: 'Executando',
      success: 'Sucesso',
      error: 'Erro',
      skipped: 'Ignorado',
      pending: 'Pendente',
    };

    return (
      <Badge variant={variants[status]} className="text-xs">
        {labels[status]}
      </Badge>
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl max-h-[80vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Testar Automação</DialogTitle>
          <DialogDescription>
            Dry-run real no servidor: as condições avaliam de verdade contra o contato
            escolhido, mas nenhuma ação é executada (zero mensagem, deal, tag ou webhook).
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-hidden flex flex-col gap-4">
          {/* Informações da Automação */}
          <div className="bg-muted/50 rounded-lg p-4">
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-semibold">{automation.name}</h3>
              <Badge variant={automation.is_active ? 'default' : 'secondary'}>
                {automation.is_active ? 'Ativa' : 'Inativa'}
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground mb-3">
              {automation.description || 'Sem descrição'}
            </p>
            <div className="flex gap-4 text-sm">
              <div>
                <span className="text-muted-foreground">Nós:</span>{' '}
                <span className="font-medium">{nodes.length}</span>
              </div>
              <div>
                <span className="text-muted-foreground">Conexões:</span>{' '}
                <span className="font-medium">{edges.length}</span>
              </div>
            </div>
          </div>

          {/* Fase 74-02: contato real para o dry-run server-side */}
          <div className="rounded-lg border p-4 space-y-2">
            <div className="flex items-center gap-2">
              <FlaskConical className="h-4 w-4 text-muted-foreground" />
              <h4 className="font-semibold text-sm">Contato para o teste</h4>
            </div>
            <ContactSingleSelect value={selectedContact} onChange={setSelectedContact} />
            <p className="text-xs text-muted-foreground">
              Selecione um contato real para um teste fiel (as condições usam os dados dele).
              Sem contato, o fluxo roda com contexto vazio.
            </p>
          </div>

          {/* Resultados do Teste */}
          {result && (
            <div className="bg-muted/50 rounded-lg p-4">
              <div className="flex items-center justify-between mb-2">
                <h4 className="font-semibold">Resultado</h4>
                <Badge variant={result.success ? 'default' : 'destructive'}>
                  {result.success ? 'Sucesso' : 'Falhou'}
                </Badge>
              </div>
              <div className="grid grid-cols-4 gap-4 text-sm">
                <div>
                  <span className="text-muted-foreground">Executados:</span>{' '}
                  <span className="font-semibold text-success font-mono tabular-nums">{result.nodesExecuted}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Falharam:</span>{' '}
                  <span className="font-semibold text-destructive font-mono tabular-nums">{result.nodesFailed}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Ignorados:</span>{' '}
                  <span className="font-semibold text-muted-foreground font-mono tabular-nums">{result.nodesSkipped}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Duração:</span>{' '}
                  <span className="font-medium">{result.totalDuration}ms</span>
                </div>
              </div>
            </div>
          )}

          {/* Logs de Execução */}
          <div className="flex-1 overflow-hidden flex flex-col">
            <div className="flex items-center justify-between mb-2">
              <h4 className="font-semibold text-sm">Logs de Execução</h4>
              {logs.length > 0 && (
                <span className="text-xs text-muted-foreground">{logs.length} eventos</span>
              )}
            </div>
            <ScrollArea className="flex-1 border rounded-lg">
              <div className="p-4 space-y-3">
                {logs.length === 0 && !isRunning && (
                  <div className="text-center py-8 text-muted-foreground text-sm">
                    Clique em "Executar Teste" para começar
                  </div>
                )}
                {logs.map((log, index) => (
                  <div key={log.id} className="space-y-2">
                    <div className="flex items-start gap-3">
                      {getStatusIcon(log.status)}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="font-medium text-sm">{log.nodeName}</span>
                          {getStatusBadge(log.status)}
                          <span className="text-xs text-muted-foreground capitalize">
                            {log.nodeType}
                          </span>
                          {log.duration && (
                            <span className="text-xs text-muted-foreground">
                              {log.duration}ms
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-muted-foreground">{log.message}</p>
                        {log.error && (
                          <div className="mt-2 p-2 bg-destructive/10 border border-destructive/20 rounded text-xs text-destructive">
                            {log.error}
                          </div>
                        )}
                        {log.output && (
                          <div className="mt-2 p-2 bg-muted rounded text-xs font-mono">
                            {JSON.stringify(log.output, null, 2)}
                          </div>
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground whitespace-nowrap">
                        {log.timestamp.toLocaleTimeString('pt-BR')}
                      </span>
                    </div>
                    {index < logs.length - 1 && <Separator />}
                  </div>
                ))}
              </div>
            </ScrollArea>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Fechar
          </Button>
          <Button onClick={handleRunTest} disabled={isRunning}>
            {isRunning ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Executando...
              </>
            ) : (
              <>
                <Play className="h-4 w-4 mr-2" />
                Executar Teste
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

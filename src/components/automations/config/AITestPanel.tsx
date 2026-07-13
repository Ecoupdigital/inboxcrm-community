/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Loader2, Send, CheckCircle2, XCircle } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { toast } from 'sonner';

interface AITestPanelProps {
  provider: string;
  model?: string;
  systemMessage?: string;
  temperature?: number;
  maxTokens?: number;
  enableFunctionCalling?: boolean;
  enabledTools?: string[];
  maxToolIterations?: number;
  // Fase 75-03: quando presente (agente salvo), o backend resolve config+prompt reais
  // via resolve_agent_config — teste fiel ao nó ai_chat de runtime.
  agentName?: string;
}

export function AITestPanel({
  provider,
  model,
  systemMessage,
  temperature = 0.7,
  maxTokens = 1000,
  enabledTools = [],
  maxToolIterations = 5,
  agentName,
}: AITestPanelProps) {
  const { currentOrganization } = useOrganizationContext();
  const [testMessage, setTestMessage] = useState('');
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    response: string;
    tokensUsed: number;
    costUsd: number;
    latencyMs: number;
    toolCalls?: any[];
    iterations?: number;
  } | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const handleTest = async () => {
    if (!testMessage.trim()) {
      toast.error('Digite uma mensagem de teste');
      return;
    }

    if (!currentOrganization?.id) {
      toast.error('Nenhuma organização selecionada');
      return;
    }

    setIsTesting(true);
    setTestError(null);
    setTestResult(null);

    try {
      const messages = [];

      // Adicionar system message se fornecido
      if (systemMessage) {
        messages.push({
          role: 'system',
          content: systemMessage,
        });
      }

      // Adicionar mensagem do usuário
      messages.push({
        role: 'user',
        content: testMessage,
      });

      // Fase 75-03: o nó ai_chat real SEMPRE passa pelo caminho de tools
      // (ai-chat-with-tools). Não bifurcar mais por contagem de tools — assim
      // 0-tools roda o MESMO caminho do runtime, só sem ferramentas disponíveis.
      const requestBody: any = {
        org_id: currentOrganization.id,
        provider,
        model,
        messages,
        temperature,
        max_tokens: maxTokens,
        enable_tools: true,
        tool_names: enabledTools, // pode ser [] — mesmo caminho do runtime
        max_tool_iterations: maxToolIterations,
      };
      // Quando o agente já está salvo, deixar o backend resolver config+prompt reais.
      if (agentName) {
        requestBody.agent_name = agentName;
      }

      const { data, error } = await supabase.functions.invoke('ai-chat-with-tools', {
        body: requestBody,
      });

      if (error) throw error;

      if (data.success) {
        setTestResult({
          response: data.response,
          tokensUsed: data.total_tokens || data.tokens_used,
          costUsd: data.total_cost || data.cost_usd,
          latencyMs: data.latency_ms,
          toolCalls: data.tool_calls || [],
          iterations: data.iterations,
        });
        toast.success('Teste realizado com sucesso!');
      } else {
        throw new Error(data.error || 'Erro desconhecido');
      }
    } catch (error: any) {
      console.error('Error testing AI:', error);
      setTestError(error.message || 'Erro ao testar IA');
      toast.error('Erro ao testar IA');
    } finally {
      setIsTesting(false);
    }
  };

  return (
    <Card className="mt-4">
      <CardHeader>
        <CardTitle className="text-base">Testar Configuração</CardTitle>
        <CardDescription>
          Envie uma mensagem de teste para verificar a resposta da IA
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Textarea
            placeholder="Digite uma mensagem de teste..."
            value={testMessage}
            onChange={(e) => setTestMessage(e.target.value)}
            rows={3}
            disabled={isTesting}
          />
        </div>

        <Button
          onClick={handleTest}
          disabled={isTesting || !testMessage.trim()}
          className="w-full"
        >
          {isTesting ? (
            <>
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              Testando...
            </>
          ) : (
            <>
              <Send className="h-4 w-4 mr-2" />
              Testar IA
            </>
          )}
        </Button>

        {testError && (
          <Alert variant="destructive">
            <XCircle className="h-4 w-4" />
            <AlertDescription>{testError}</AlertDescription>
          </Alert>
        )}

        {testResult && (
          <div className="space-y-3">
            {/* Tool Calls */}
            {testResult.toolCalls && testResult.toolCalls.length > 0 && (
              <Alert className="border-info/30 bg-info/10">
                <CheckCircle2 className="h-4 w-4 text-info" />
                <AlertDescription>
                  <div className="space-y-2 mt-2">
                    <div className="font-medium text-info">
                      {testResult.toolCalls.length} ferramenta(s) executada(s):
                    </div>
                    {testResult.toolCalls.map((toolCall: any, index: number) => (
                      <div key={index} className="text-sm bg-card p-3 rounded border border-info/30">
                        <div className="font-mono text-info">{toolCall.tool}</div>
                        <div className="text-xs text-muted-foreground mt-1 break-all font-mono">
                          <span className="font-semibold">args:</span> {JSON.stringify(toolCall.arguments)}
                        </div>
                        {toolCall.success && (
                          <div className="text-xs text-success mt-1 font-medium">sucesso</div>
                        )}
                        {!toolCall.success && (
                          <div className="text-xs text-destructive mt-1 break-words">
                            <span className="font-semibold">erro:</span> {toolCall.error}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </AlertDescription>
              </Alert>
            )}

            {/* AI Response */}
            <Alert>
              <CheckCircle2 className="h-4 w-4 text-success" />
              <AlertDescription>
                <div className="space-y-2 mt-2">
                  <div className="font-medium">resposta da ia:</div>
                  <div className="text-sm bg-muted p-3 rounded whitespace-pre-wrap break-words max-h-64 overflow-y-auto">
                    {testResult.response}
                  </div>
                </div>
              </AlertDescription>
            </Alert>

            {/* Metrics */}
            <div className="flex gap-2 flex-wrap font-mono tabular-nums">
              <Badge variant="outline">
                {testResult.tokensUsed} tokens
              </Badge>
              <Badge variant="outline">
                ${testResult.costUsd.toFixed(6)} usd
              </Badge>
              <Badge variant="outline">
                {testResult.latencyMs}ms
              </Badge>
              {testResult.iterations && (
                <Badge variant="outline" className="bg-info/10 text-info border-info/30">
                  {testResult.iterations} iterações
                </Badge>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

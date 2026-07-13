/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { PipelineRule } from '@/hooks/usePipelineRules';
import { TestTube, CheckCircle, XCircle, Info } from 'lucide-react';

interface PipelineTestDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rule: PipelineRule | null;
  onTest: (testData: any) => Promise<any>;
}

export function PipelineTestDialog({ open, onOpenChange, rule, onTest }: PipelineTestDialogProps) {
  const [testData, setTestData] = useState({
    channel_type: 'whatsapp',
    message_body: '',
    contact_phone: '',
  });
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<any>(null);

  const handleTest = async () => {
    if (!rule) return;
    
    setTesting(true);
    try {
      const result = await onTest(testData);
      setTestResult(result);
    } catch (error) {
      console.error('Error testing rule:', error);
      setTestResult({ error: 'Erro ao testar regra' });
    } finally {
      setTesting(false);
    }
  };

  const handleClose = () => {
    setTestResult(null);
    setTestData({
      channel_type: 'whatsapp',
      message_body: '',
      contact_phone: '',
    });
    onOpenChange(false);
  };

  if (!rule) return null;

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <TestTube className="h-5 w-5" />
            Testar Regra: {rule.name}
          </DialogTitle>
          <DialogDescription>
            Simule dados de entrada para ver se esta regra seria aplicada.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Test Inputs */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Dados de Teste</CardTitle>
              <CardDescription>
                Configure os dados que seriam recebidos do cliente
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label htmlFor="message">Mensagem do Cliente</Label>
                <Textarea
                  id="message"
                  placeholder="Digite uma mensagem de exemplo..."
                  value={testData.message_body}
                  onChange={(e) => setTestData(prev => ({ ...prev, message_body: e.target.value }))}
                />
              </div>

              <div>
                <Label htmlFor="phone">Telefone (opcional)</Label>
                <Input
                  id="phone"
                  placeholder="5511999999999"
                  value={testData.contact_phone}
                  onChange={(e) => setTestData(prev => ({ ...prev, contact_phone: e.target.value }))}
                />
              </div>
            </CardContent>
          </Card>

          {/* Rule Conditions */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Condições da Regra</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                {rule.conditions.channel_type && (
                  <div className="flex items-center gap-2">
                    <Badge variant="secondary">Canal: {rule.conditions.channel_type.toUpperCase()}</Badge>
                  </div>
                )}
                
                {rule.conditions.keywords && rule.conditions.keywords.length > 0 && (
                  <div>
                    <p className="text-sm text-muted-foreground mb-1">Palavras-chave:</p>
                    <div className="flex flex-wrap gap-1">
                      {rule.conditions.keywords.map((keyword: string, index: number) => (
                        <Badge key={index} variant="outline" className="text-xs">
                          "{keyword}"
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}

                {rule.conditions.business_hours_only && (
                  <Badge variant="secondary">Apenas horário comercial</Badge>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Test Result */}
          {testResult && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  {testResult.error ? (
                    <XCircle className="h-4 w-4 text-destructive" />
                  ) : (
                    <CheckCircle className="h-4 w-4 text-green-500" />
                  )}
                  Resultado do Teste
                </CardTitle>
              </CardHeader>
              <CardContent>
                {testResult.error ? (
                  <Alert variant="destructive">
                    <AlertDescription>{testResult.error}</AlertDescription>
                  </Alert>
                ) : (
                  <div className="space-y-2">
                    <Alert>
                      <Info className="h-4 w-4" />
                      <AlertDescription>
                        {testResult.length > 0 ? (
                          <>
                            <strong>Regra aplicada!</strong>{' '}
                            O lead seria direcionado para:
                            <br />
                            Pipeline: {testResult[0]?.rule_name || 'Pipeline padrão'}
                          </>
                        ) : (
                          <>
                            <strong>Regra não aplicada.</strong>{' '}
                            O lead seguiria para o pipeline padrão.
                          </>
                        )}
                      </AlertDescription>
                    </Alert>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={handleClose}>
            Fechar
          </Button>
          <Button onClick={handleTest} disabled={testing}>
            {testing ? 'Testando...' : 'Testar Regra'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Copy, AlertTriangle, QrCode, CheckCircle, XCircle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '@/hooks/use-toast';

interface UazApiErrorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  errorData: {
    error: string;
    phone?: string;
    processed_phone?: string;
    chatId?: string;
    attempts?: Array<{
      description: string;
      status?: number;
      statusText?: string;
      data?: any;
      error?: string;
    }>;
    suggestions?: string[];
  };
}

export function UazApiErrorDialog({ open, onOpenChange, errorData }: UazApiErrorDialogProps) {
  const { toast } = useToast();
  const navigate = useNavigate();

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    toast({
      title: "Copiado!",
      description: "Informação copiada para a área de transferência.",
    });
  };

  const getStatusColor = (status?: number) => {
    if (!status) return 'secondary';
    if (status >= 200 && status < 300) return 'default';
    if (status >= 400 && status < 500) return 'destructive';
    if (status >= 500) return 'secondary';
    return 'secondary';
  };

  const getStatusIcon = (status?: number, error?: string) => {
    if (error) return <XCircle className="h-4 w-4 text-destructive" />;
    if (status && status >= 200 && status < 300) return <CheckCircle className="h-4 w-4 text-success" />;
    return <XCircle className="h-4 w-4 text-destructive" />;
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-destructive" />
            Erro ao Enviar via UazAPI
          </DialogTitle>
          <DialogDescription>
            Detalhes técnicos sobre o erro ocorrido ao tentar enviar a mensagem
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6">
          {/* Error Summary */}
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription>
              <strong>Erro:</strong> {errorData.error || 'Erro desconhecido ao enviar mensagem via UazAPI'}
            </AlertDescription>
          </Alert>

          {/* Phone Processing */}
          {errorData.phone && (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Processamento do Telefone</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                <div className="grid grid-cols-3 gap-4 text-sm">
                  <div>
                    <span className="font-medium">Original:</span>
                    <div className="font-mono bg-muted p-1 rounded">{errorData.phone}</div>
                  </div>
                  {errorData.processed_phone && (
                    <div>
                      <span className="font-medium">Processado:</span>
                      <div className="font-mono bg-muted p-1 rounded">{errorData.processed_phone}</div>
                    </div>
                  )}
                  {errorData.chatId && (
                    <div>
                      <span className="font-medium">Chat ID:</span>
                      <div className="font-mono bg-muted p-1 rounded">{errorData.chatId}</div>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Attempts */}
          {errorData.attempts && errorData.attempts.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Tentativas de Envio</CardTitle>
                <CardDescription>
                  Todos os endpoints testados e suas respostas
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {errorData.attempts.map((attempt, index) => (
                  <div key={index} className="border rounded-lg p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        {getStatusIcon(attempt.status, attempt.error)}
                        <span className="font-medium">{attempt.description}</span>
                      </div>
                      {attempt.status && (
                        <Badge variant={getStatusColor(attempt.status)}>
                          {attempt.status} {attempt.statusText}
                        </Badge>
                      )}
                    </div>
                    
                    {attempt.error && (
                      <Alert variant="destructive">
                        <AlertDescription>
                          <strong>Erro:</strong> {attempt.error}
                        </AlertDescription>
                      </Alert>
                    )}
                    
                    {attempt.data && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-medium">Resposta da API:</span>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => copyToClipboard(JSON.stringify(attempt.data, null, 2))}
                          >
                            <Copy className="h-3 w-3" />
                          </Button>
                        </div>
                        <pre className="bg-muted p-3 rounded text-xs overflow-x-auto">
                          {JSON.stringify(attempt.data, null, 2)}
                        </pre>
                      </div>
                    )}
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {/* Suggestions */}
          {errorData.suggestions && errorData.suggestions.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Sugestões para Resolver</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2">
                  {errorData.suggestions.map((suggestion, index) => (
                    <li key={index} className="flex items-start gap-2 text-sm">
                      <span className="text-primary mt-1">•</span>
                      <span>{suggestion}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}

          {/* Actions */}
          <div className="flex justify-between items-center pt-4 border-t">
            <Button
              onClick={() => {
                onOpenChange(false);
                navigate('/app/channels');
              }}
            >
              <QrCode className="h-4 w-4 mr-2" />
              Reconectar WhatsApp
            </Button>
            
            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={() => copyToClipboard(JSON.stringify(errorData, null, 2))}
              >
                <Copy className="h-4 w-4 mr-2" />
                Copiar Detalhes
              </Button>
              <Button variant="ghost" onClick={() => onOpenChange(false)}>
                Fechar
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

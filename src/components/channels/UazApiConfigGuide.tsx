import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Info, ExternalLink, Copy, CheckCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';

interface UazApiConfigGuideProps {
  onClose: () => void;
}

export function UazApiConfigGuide({ onClose }: UazApiConfigGuideProps) {
  const { toast } = useToast();

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    toast({
      title: "Copiado!",
      description: "Texto copiado para a área de transferência.",
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold">Guia de Configuração - UazAPI</h2>
          <p className="text-muted-foreground">
            Siga os passos abaixo para configurar seu canal WhatsApp
          </p>
        </div>
        <Button variant="outline" onClick={onClose}>
          Fechar Guia
        </Button>
      </div>

      <Alert>
        <Info className="h-4 w-4" />
        <AlertDescription>
          <strong>Recomendação:</strong> Use sempre uma conta WhatsApp Business para melhor estabilidade e recursos.
        </AlertDescription>
      </Alert>

      <div className="grid gap-6">
        {/* Passo 1 */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Badge variant="secondary">1</Badge>
              Acessar o UazAPI
            </CardTitle>
            <CardDescription>
              Primeiro você precisa ter uma conta no UazAPI
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-2">
              <span>1. Acesse:</span>
              <Button
                variant="link"
                className="p-0 h-auto"
                onClick={() => window.open('https://dashboard.uazapi.com', '_blank')}
              >
                https://dashboard.uazapi.com
                <ExternalLink className="h-3 w-3 ml-1" />
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">
              2. Faça login ou crie uma conta se ainda não tiver
            </p>
          </CardContent>
        </Card>

        {/* Passo 2 */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Badge variant="secondary">2</Badge>
              Criar uma Instância
            </CardTitle>
            <CardDescription>
              Crie uma nova instância do WhatsApp no painel
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2 text-sm">
              <p>1. No painel, clique em <strong>"Nova Instância"</strong></p>
              <p>2. Escolha um nome para sua instância (ex: "minha-empresa")</p>
              <p>3. Copie o <strong>Token</strong> gerado - você precisará dele</p>
              <p>4. Anote o <strong>Nome da Instância</strong></p>
            </div>
          </CardContent>
        </Card>

        {/* Passo 3 */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Badge variant="secondary">3</Badge>
              Conectar WhatsApp
            </CardTitle>
            <CardDescription>
              Conecte sua conta WhatsApp à instância
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2 text-sm">
              <p>1. Na sua instância, clique em <strong>"Conectar"</strong></p>
              <p>2. Um QR Code será gerado</p>
              <p>3. Abra o WhatsApp no seu celular</p>
              <p>4. Vá em <strong>Configurações → Aparelhos conectados → Conectar um aparelho</strong></p>
              <p>5. Escaneie o QR Code</p>
              <p>6. Aguarde a conexão ser estabelecida</p>
            </div>
            <Alert>
              <CheckCircle className="h-4 w-4" />
              <AlertDescription>
                Status deve ficar "Connected" quando tudo estiver funcionando
              </AlertDescription>
            </Alert>
          </CardContent>
        </Card>

        {/* Passo 4 */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Badge variant="secondary">4</Badge>
              Configurar Webhook
            </CardTitle>
            <CardDescription>
              Configure o webhook para receber mensagens
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2 text-sm">
              <p>1. No painel da instância, vá em <strong>"Webhooks"</strong></p>
              <p>2. Configure a URL do webhook:</p>
              <div className="bg-muted p-3 rounded-md">
                <div className="flex items-center justify-between">
                  <code className="text-sm">
                    https://seu-dominio.com/webhook/uazapi
                  </code>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => copyToClipboard('https://seu-dominio.com/webhook/uazapi')}
                  >
                    <Copy className="h-3 w-3" />
                  </Button>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Substitua "seu-dominio.com" pela URL real do seu sistema
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Passo 5 */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Badge variant="secondary">5</Badge>
              Preencher Configurações
            </CardTitle>
            <CardDescription>
              Informações necessárias para o formulário do canal
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4">
              <div className="space-y-2">
                <strong className="text-sm">Token:</strong>
                <p className="text-sm text-muted-foreground">
                  O token da sua instância (encontrado no painel)
                </p>
              </div>
              <div className="space-y-2">
                <strong className="text-sm">Nome da Instância:</strong>
                <p className="text-sm text-muted-foreground">
                  O nome que você deu para a instância (ex: "minha-empresa")
                </p>
              </div>
              <div className="space-y-2">
                <strong className="text-sm">Base URL:</strong>
                <p className="text-sm text-muted-foreground">
                  Geralmente é: https://[subdomain].uazapi.com
                </p>
              </div>
              <div className="space-y-2">
                <strong className="text-sm">Webhook URL:</strong>
                <p className="text-sm text-muted-foreground">
                  A URL onde o UazAPI enviará as mensagens recebidas
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Links Úteis */}
        <Card>
          <CardHeader>
            <CardTitle>Links Úteis</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <Button
              variant="link"
              className="p-0 h-auto justify-start"
              onClick={() => window.open('https://docs.uazapi.com', '_blank')}
            >
              📖 Documentação oficial do UazAPI
              <ExternalLink className="h-3 w-3 ml-1" />
            </Button>
            <Button
              variant="link"
              className="p-0 h-auto justify-start"
              onClick={() => window.open('https://dashboard.uazapi.com', '_blank')}
            >
              🏠 Painel de controle
              <ExternalLink className="h-3 w-3 ml-1" />
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
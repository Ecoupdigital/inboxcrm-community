import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Copy, Check, AlertTriangle, ExternalLink } from 'lucide-react';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  callbackUrl: string;
  verifyToken: string;
  appId?: string;
}

export function WhatsAppCloudManualWebhookDialog({
  open,
  onOpenChange,
  callbackUrl,
  verifyToken,
  appId,
}: Props) {
  const [copied, setCopied] = useState<string | null>(null);

  function copy(value: string, key: string) {
    void navigator.clipboard.writeText(value);
    setCopied(key);
    setTimeout(() => setCopied(null), 1500);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-amber-500" />
            Configure o webhook no painel Meta
          </DialogTitle>
          <DialogDescription>
            Canal conectado, mas para receber mensagens você precisa apontar o webhook do seu app Meta para o nosso servidor. Configure uma vez no painel Meta.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <ol className="text-sm space-y-2 list-decimal list-inside text-muted-foreground">
            <li>
              Abra{' '}
              <a
                href={appId ? `https://developers.facebook.com/apps/${appId}/whatsapp-business/wa-settings/` : 'https://developers.facebook.com/apps/'}
                target="_blank"
                rel="noopener noreferrer"
                className="text-foreground underline inline-flex items-center gap-1"
              >
                developers.facebook.com/apps <ExternalLink className="h-3 w-3" />
              </a>
            </li>
            <li>Selecione seu app → WhatsApp → Configuration → Webhook</li>
            <li>Clique em <strong>Edit</strong> e cole os valores abaixo</li>
            <li>Em <strong>Webhook Fields</strong>, subscribe em: <code>messages</code>, <code>message_template_status_update</code>, <code>account_update</code>, <code>phone_number_quality_update</code></li>
          </ol>

          <div className="space-y-3">
            <div className="space-y-2">
              <Label className="text-xs font-medium">Callback URL</Label>
              <div className="flex gap-2">
                <Input value={callbackUrl} readOnly className="font-mono text-xs" />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => copy(callbackUrl, 'url')}
                >
                  {copied === 'url' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-medium">Verify Token</Label>
              <div className="flex gap-2">
                <Input value={verifyToken} readOnly className="font-mono text-xs" />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => copy(verifyToken, 'token')}
                >
                  {copied === 'token' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                </Button>
              </div>
            </div>
          </div>

          <div className="rounded-md bg-muted/50 border border-border p-3 text-xs space-y-1">
            <p className="font-medium text-foreground">Dica</p>
            <p className="text-muted-foreground">
              Se preferir automatizar, edite o canal e forneça o <strong>App Secret</strong>. Faremos o registro do webhook por você na próxima conexão.
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>Já configurei</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

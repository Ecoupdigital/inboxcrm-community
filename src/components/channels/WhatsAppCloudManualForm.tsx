import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Loader2, KeyRound, ExternalLink } from 'lucide-react';
import { useWhatsAppCloud } from '@/hooks/useWhatsAppCloud';
import { WhatsAppCloudManualWebhookDialog } from './WhatsAppCloudManualWebhookDialog';

interface Props {
  onConnected?: (channelId: string) => void;
  className?: string;
  initialValues?: Partial<FormState>;
}

interface FormState {
  phone_number_id: string;
  waba_id: string;
  business_id: string;
  app_id: string;
  app_secret: string;
  access_token: string;
}

const emptyState: FormState = {
  phone_number_id: '',
  waba_id: '',
  business_id: '',
  app_id: '',
  app_secret: '',
  access_token: '',
};

function validate(form: FormState): string | null {
  if (!form.phone_number_id.trim()) return 'Phone Number ID é obrigatório';
  if (!/^[0-9]+$/.test(form.phone_number_id)) return 'Phone Number ID deve ser numérico';
  if (!form.waba_id.trim()) return 'WABA ID é obrigatório';
  if (!/^[0-9]+$/.test(form.waba_id)) return 'WABA ID deve ser numérico';
  if (form.business_id && !/^[0-9]+$/.test(form.business_id)) return 'Business ID deve ser numérico';
  if (form.app_id && !/^[0-9]+$/.test(form.app_id)) return 'App ID deve ser numérico';
  if (form.app_secret && !form.app_id) return 'App Secret exige App ID';
  if (!form.access_token.trim()) return 'Access Token é obrigatório';
  if (form.access_token.trim().length < 20) return 'Access Token parece inválido (muito curto)';
  return null;
}

export function WhatsAppCloudManualForm({ onConnected, className, initialValues }: Props) {
  const [form, setForm] = useState<FormState>({ ...emptyState, ...initialValues });
  const [error, setError] = useState<string | null>(null);
  const [manualSetup, setManualSetup] = useState<{
    open: boolean;
    callbackUrl: string;
    verifyToken: string;
    appId?: string;
    channelId: string;
  } | null>(null);
  const { connectManual, loading } = useWhatsAppCloud();

  function update<K extends keyof FormState>(key: K, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
    setError(null);
  }

  async function handleSubmit() {
    const validationError = validate(form);
    if (validationError) {
      setError(validationError);
      return;
    }

    const result = await connectManual({
      access_token: form.access_token.trim(),
      phone_number_id: form.phone_number_id.trim(),
      waba_id: form.waba_id.trim(),
      business_id: form.business_id.trim() || undefined,
      app_id: form.app_id.trim() || undefined,
      app_secret: form.app_secret.trim() || undefined,
    });

    if (result?.success) {
      setForm({ ...emptyState, ...initialValues });

      // Se webhook ficou no app errado (sem app_secret OU app_secret invalido),
      // abrir dialog com instrucoes manuais. Nao fechar o form pai ainda.
      if (result.manual_webhook_setup_required && result.webhook_callback_url && result.webhook_verify_token) {
        setManualSetup({
          open: true,
          callbackUrl: result.webhook_callback_url,
          verifyToken: result.webhook_verify_token,
          appId: form.app_id.trim() || undefined,
          channelId: result.channel_id,
        });
        return;
      }

      onConnected?.(result.channel_id);
    }
  }

  function handleManualSetupClose() {
    const channelId = manualSetup?.channelId;
    setManualSetup(null);
    if (channelId) onConnected?.(channelId);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    // Form pai (ChannelForm) usa <form>. Enter dentro dos inputs submetia o
    // form pai e recarregava a tela. Interceptar Enter aqui e chamar submit
    // local em vez disso (exceto em textarea, onde Enter cria nova linha).
    if (e.key === 'Enter' && (e.target as HTMLElement)?.tagName !== 'TEXTAREA') {
      e.preventDefault();
      e.stopPropagation();
      void handleSubmit();
    }
  }

  return (
    <div className={className} onKeyDown={handleKeyDown}>
      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="wacl-phone-number-id">
            Phone Number ID <span className="text-destructive">*</span>
          </Label>
          <Input
            id="wacl-phone-number-id"
            value={form.phone_number_id}
            onChange={(e) => update('phone_number_id', e.target.value)}
            placeholder="ex: 123456789012345"
            autoComplete="off"
          />
          <p className="text-xs text-muted-foreground">
            Meta Business → WhatsApp → API Setup → "Phone number ID"
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="wacl-waba-id">
            WhatsApp Business Account ID (WABA) <span className="text-destructive">*</span>
          </Label>
          <Input
            id="wacl-waba-id"
            value={form.waba_id}
            onChange={(e) => update('waba_id', e.target.value)}
            placeholder="ex: 987654321098765"
            autoComplete="off"
          />
          <p className="text-xs text-muted-foreground">
            Meta Business → WhatsApp → API Setup → "WhatsApp Business Account ID"
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="wacl-business-id">Business ID (recomendado)</Label>
            <Input
              id="wacl-business-id"
              value={form.business_id}
              onChange={(e) => update('business_id', e.target.value)}
              placeholder="opcional"
              autoComplete="off"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="wacl-app-id">App ID (opcional)</Label>
            <Input
              id="wacl-app-id"
              value={form.app_id}
              onChange={(e) => update('app_id', e.target.value)}
              placeholder="opcional"
              autoComplete="off"
            />
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="wacl-app-secret">App Secret (opcional, recomendado)</Label>
          <Input
            id="wacl-app-secret"
            type="password"
            value={form.app_secret}
            onChange={(e) => update('app_secret', e.target.value)}
            placeholder="opcional"
            autoComplete="off"
            className="font-mono text-xs"
          />
          <p className="text-xs text-muted-foreground">
            Meta Business → Seu App → Settings → Basic → App Secret. Se fornecido junto com App ID, registramos automaticamente o webhook no painel Meta apontando pro nosso servidor. Sem isso, você precisa configurar manualmente depois (instruções aparecem ao final).
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="wacl-access-token">
            Access Token <span className="text-destructive">*</span>
          </Label>
          <Textarea
            id="wacl-access-token"
            value={form.access_token}
            onChange={(e) => update('access_token', e.target.value)}
            placeholder="EAAxxxxxxxxxxxxx..."
            rows={3}
            autoComplete="off"
            className="font-mono text-xs"
          />
          <p className="text-xs text-muted-foreground">
            <strong>System User Token</strong> (permanente) é recomendado. Meta Business → System Users → criar usuário do sistema → gerar token com escopos <code>whatsapp_business_messaging</code> + <code>whatsapp_business_management</code>. Token será criptografado AES-256-GCM no banco.
          </p>
        </div>

        {error && (
          <div className="rounded-md bg-destructive/10 text-destructive text-sm p-3">
            {error}
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2 sm:items-center sm:justify-between">
          <a
            href="https://developers.facebook.com/docs/whatsapp/business-management-api/get-started"
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
          >
            <ExternalLink className="h-3 w-3" />
            Docs Meta: como obter IDs e token
          </a>

          <Button type="button" onClick={handleSubmit} disabled={loading}>
            {loading ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <KeyRound className="h-4 w-4 mr-2" />
            )}
            Conectar manualmente
          </Button>
        </div>
      </div>

      {manualSetup && (
        <WhatsAppCloudManualWebhookDialog
          open={manualSetup.open}
          onOpenChange={(open) => {
            if (!open) handleManualSetupClose();
          }}
          callbackUrl={manualSetup.callbackUrl}
          verifyToken={manualSetup.verifyToken}
          appId={manualSetup.appId}
        />
      )}
    </div>
  );
}

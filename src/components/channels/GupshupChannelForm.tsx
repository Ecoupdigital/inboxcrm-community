/**
 * GupshupChannelForm — Form manual de conexao WhatsApp Gupshup (BSP oficial).
 *
 * Fase 51-06 — GS-51-06.
 * Mirror estrutural de WhatsAppCloudManualForm, mas com RHF + Zod (consistencia com fase 50-04 stack).
 * Submete via useGupshup.save (edge `gupshup-channel-save` encripta api_key + partner_token AES-256-GCM).
 */
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Loader2, KeyRound, ExternalLink, Copy, Check, Webhook, AlertTriangle } from 'lucide-react';
import { useGupshup, useGenerateWebhookUrl } from '@/hooks/useGupshup';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useToast } from '@/hooks/use-toast';

const formSchema = z.object({
  app_name: z.string().trim().min(1, 'App Name e obrigatorio'),
  app_id: z
    .string()
    .trim()
    .regex(
      /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/,
      'App ID deve ser UUID valido',
    ),
  api_key: z.string().trim().min(20, 'API Key parece invalida (minimo 20 caracteres)'),
  phone_number: z
    .string()
    .trim()
    .regex(/^\+?\d{10,15}$/, 'Phone E.164 (10-15 digitos, opcional + no inicio)'),
  partner_token: z.string().trim().optional().or(z.literal('')),
  name: z.string().trim().optional().or(z.literal('')),
});

type FormValues = z.infer<typeof formSchema>;

export interface GupshupChannelFormInitial {
  channel_id?: string;
  app_name?: string;
  app_id?: string;
  api_key?: string;
  phone_number?: string;
  partner_token?: string;
  name?: string;
}

interface Props {
  onConnected?: (channelId: string) => void;
  initialValues?: GupshupChannelFormInitial;
  className?: string;
}

export function GupshupChannelForm({ onConnected, initialValues, className }: Props) {
  const { currentOrganization } = useOrganizationContext();
  const { save, testConnection } = useGupshup();
  const { toast } = useToast();
  const [createdChannelId, setCreatedChannelId] = useState<string | null>(
    initialValues?.channel_id || null,
  );
  const [testPhone, setTestPhone] = useState('');
  const [tokenCopied, setTokenCopied] = useState(false);
  // Fase 52-01 — carrega URL com token persistido em config_json.webhook_secret
  const webhookWithTokenQuery = useGenerateWebhookUrl(createdChannelId ?? undefined);
  const tokenizedWebhookUrl = webhookWithTokenQuery.data ?? null;

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      app_name: initialValues?.app_name || '',
      app_id: initialValues?.app_id || '',
      api_key: initialValues?.api_key || '',
      phone_number: initialValues?.phone_number || '',
      partner_token: initialValues?.partner_token || '',
      name: initialValues?.name || '',
    },
  });

  async function onSubmit(values: FormValues) {
    if (!currentOrganization?.id) {
      toast({
        title: 'Organizacao nao carregada',
        description: 'Aguarde o contexto carregar ou troque de organizacao no header.',
        variant: 'destructive',
      });
      return;
    }
    const result = await save.mutateAsync({
      channel_id: initialValues?.channel_id,
      org_id: currentOrganization.id,
      app_name: values.app_name.trim(),
      app_id: values.app_id.trim(),
      api_key: values.api_key.trim(),
      phone_number: values.phone_number.replace(/\D/g, ''),
      partner_token: values.partner_token?.trim() || undefined,
      name: values.name?.trim() || undefined,
    });
    if (result?.channel?.id) {
      setCreatedChannelId(result.channel.id);
      onConnected?.(result.channel.id);
    }
  }

  function copyTokenizedWebhook() {
    if (!tokenizedWebhookUrl) return;
    void navigator.clipboard.writeText(tokenizedWebhookUrl).then(() => {
      setTokenCopied(true);
      setTimeout(() => setTokenCopied(false), 2000);
    });
  }

  const isEdit = !!initialValues?.channel_id;
  const testPhoneValid = /^\d{10,15}$/.test(testPhone);

  return (
    <div className={className} lang="pt-BR">
      {!createdChannelId && (
        <Alert className="mb-4">
          <KeyRound className="h-4 w-4" aria-hidden="true" />
          <AlertTitle>Callback URL Gupshup</AlertTitle>
          <AlertDescription className="space-y-2">
            <p className="text-sm">
              Apos salvar este canal, voce recebera a URL final do callback com token
              de seguranca embarcado. Cole essa URL no dashboard Gupshup em{' '}
              <strong>App Settings &rarr; Callback URL</strong>.
            </p>
            <p className="text-xs text-muted-foreground">
              Marque os eventos: <strong>message</strong>, <strong>message-event</strong>,{' '}
              <strong>template-event</strong>, <strong>user-event</strong>.
            </p>
          </AlertDescription>
        </Alert>
      )}

      {/*
        IMPORTANTE: NAO usar <form> aqui. ChannelForm.tsx wrapper externo (linha 262)
        ja renderiza um <form> e nested forms sao invalidos em HTML — browser descarta
        o interno e button "submit" borbulha pro form externo, que tem handler diferente
        e nao recebe os campos Gupshup (mora no RHF interno deste componente).

        Solucao: <div> + Button type="button" com onClick={form.handleSubmit(onSubmit)}.
        Mantem validacao Zod, mantem RHF state, escapa do submit nativo do form pai.
      */}
      <div
        className="space-y-4"
        role="form"
        aria-label="Formulário de conexão WhatsApp Gupshup"
      >
        <div className="space-y-2">
          <Label htmlFor="gs-app-name">
            App Name (Gupshup) <span className="text-destructive">*</span>
          </Label>
          <Input
            id="gs-app-name"
            {...form.register('app_name')}
            placeholder="meu-app-gupshup"
            autoComplete="off"
            aria-invalid={!!form.formState.errors.app_name}
          />
          {form.formState.errors.app_name && (
            <p className="text-sm text-destructive" role="alert">
              {form.formState.errors.app_name.message}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Nome unico do app no dashboard Gupshup (sem espacos).
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="gs-app-id">
            App ID (UUID) <span className="text-destructive">*</span>
          </Label>
          <Input
            id="gs-app-id"
            {...form.register('app_id')}
            placeholder="00000000-0000-0000-0000-000000000000"
            autoComplete="off"
            className="font-mono text-xs"
            aria-invalid={!!form.formState.errors.app_id}
          />
          {form.formState.errors.app_id && (
            <p className="text-sm text-destructive" role="alert">
              {form.formState.errors.app_id.message}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="gs-api-key">
            API Key <span className="text-destructive">*</span>
          </Label>
          <Input
            id="gs-api-key"
            type="password"
            {...form.register('api_key')}
            placeholder="sk_xxxxxxxxxxxxxxxxxxxx"
            autoComplete="off"
            aria-invalid={!!form.formState.errors.api_key}
          />
          {form.formState.errors.api_key && (
            <p className="text-sm text-destructive" role="alert">
              {form.formState.errors.api_key.message}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Encriptada server-side com AES-256-GCM. Plaintext nunca persiste.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="gs-phone">
            Source Phone (E.164) <span className="text-destructive">*</span>
          </Label>
          <Input
            id="gs-phone"
            {...form.register('phone_number')}
            placeholder="5511999999999 ou +5511999999999"
            autoComplete="off"
            aria-invalid={!!form.formState.errors.phone_number}
          />
          {form.formState.errors.phone_number && (
            <p className="text-sm text-destructive" role="alert">
              {form.formState.errors.phone_number.message}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Numero conectado no Gupshup. Digitos: 10-15 (ex: 5511987654321).
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="gs-partner-token">Partner Token (opcional)</Label>
          <Input
            id="gs-partner-token"
            type="password"
            {...form.register('partner_token')}
            placeholder="Deixe vazio se nao tem"
            autoComplete="off"
          />
          <p className="text-xs text-muted-foreground">
            So necessario se voce e parceiro Gupshup (Partner API). Encriptado tambem.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="gs-name">Nome amigavel do canal (opcional)</Label>
          <Input
            id="gs-name"
            {...form.register('name')}
            placeholder="Ex: WhatsApp Vendas Gupshup"
            autoComplete="off"
          />
        </div>

        <Button
          type="button"
          onClick={form.handleSubmit(onSubmit)}
          disabled={save.isPending}
          className="w-full"
          aria-busy={save.isPending}
        >
          {save.isPending && (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
          )}
          {isEdit ? 'Atualizar canal Gupshup' : 'Criar canal Gupshup'}
        </Button>
      </div>

      {createdChannelId && tokenizedWebhookUrl && (
        <Alert className="mt-6" variant="default">
          <Webhook className="h-4 w-4" aria-hidden="true" />
          <AlertTitle>URL do callback Gupshup (com token)</AlertTitle>
          <AlertDescription className="space-y-2">
            <p className="text-sm">
              Cole esta URL no dashboard Gupshup em{' '}
              <strong>App Settings &rarr; Callback URL</strong> (substitui a URL antiga sem token):
            </p>
            <div className="flex items-center gap-2">
              <Input
                readOnly
                value={tokenizedWebhookUrl}
                className="flex-1 font-mono text-xs"
                aria-label="Webhook URL com token"
                onFocus={(e) => e.currentTarget.select()}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={copyTokenizedWebhook}
                aria-label="Copiar URL do webhook com token"
              >
                {tokenCopied ? (
                  <>
                    <Check className="h-3 w-3 mr-1" aria-hidden="true" />
                    Copiado!
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3 mr-1" aria-hidden="true" />
                    Copiar
                  </>
                )}
              </Button>
            </div>
            <div className="flex items-start gap-2 text-xs text-amber-700 dark:text-amber-400 mt-2">
              <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                <strong>NUNCA</strong> reuse a URL sem o token (deprecated). Se o canal for
                recriado, atualize aqui — o token muda.
              </span>
            </div>
          </AlertDescription>
        </Alert>
      )}

      {createdChannelId && webhookWithTokenQuery.isLoading && (
        <div className="mt-6 flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Carregando URL do webhook...
        </div>
      )}

      {createdChannelId && (
        <div className="mt-6 pt-6 border-t">
          <Label htmlFor="gs-test-phone">Testar conexão (envia mensagem real):</Label>
          <div className="flex gap-2 mt-2">
            <Input
              id="gs-test-phone"
              value={testPhone}
              onChange={(e) => setTestPhone(e.target.value.replace(/\D/g, ''))}
              placeholder="5511999999999"
              autoComplete="off"
              aria-label="Telefone destino para teste de conexão"
            />
            <Button
              type="button"
              variant="outline"
              disabled={testConnection.isPending || !testPhoneValid}
              onClick={() =>
                testConnection.mutate({ channel_id: createdChannelId, to: testPhone })
              }
              aria-busy={testConnection.isPending}
            >
              {testConnection.isPending && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              Testar
            </Button>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Envia texto <code>[E2E] Teste de conexão Gupshup via CRM EcoUp</code> para validar
            credenciais.
          </p>
        </div>
      )}

      <div className="mt-4 flex items-center justify-between">
        <a
          href="https://www.gupshup.io/developer/docs/bot-platform/guide/whatsapp-api-documentation"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center text-sm text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
        >
          <ExternalLink className="h-3 w-3 mr-1" aria-hidden="true" />
          Documentacao Gupshup WhatsApp API
        </a>
      </div>
    </div>
  );
}

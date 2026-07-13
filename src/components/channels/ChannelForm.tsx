import { useState, useEffect, useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Channel } from '@/hooks/useChannels';
import { UazApiConfigGuide } from './UazApiConfigGuide';
import { InstagramOAuthButton } from './InstagramOAuthButton';
import { WhatsAppCloudConnectButton } from './WhatsAppCloudConnectButton';
import { WhatsAppCloudManualForm } from './WhatsAppCloudManualForm';
import { GupshupChannelForm } from './GupshupChannelForm';
import { cn } from '@/lib/utils';

const channelSchema = z.object({
  type: z.string().min(1, 'Tipo é obrigatório'),
  provider: z.string().min(1, 'Provedor é obrigatório'),
  is_active: z.boolean().default(true),
  config_json: z.record(z.any()).default({})
});

type ChannelFormData = z.infer<typeof channelSchema>;

interface ChannelFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (data: ChannelFormData) => void;
  channel?: Channel | null;
  loading?: boolean;
  onUazApiCreate?: (instanceName: string) => void;
}

// Fase 87: "WhatsApp" vira uma FAMÍLIA no dropdown. Ao escolhê-la, o usuário seleciona
// uma das 3 variantes (sub-canais) por card: Oficial (Meta) / Gupshup (BSP) / QR Code.
// A variante define o `type` real gravado no banco (whatsapp_cloud / whatsapp_gupshup /
// whatsapp). Reverte o hide de whatsapp_cloud da Fase 51-06 sem migração de schema.
const channelTypes = [
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'email', label: 'E-mail' },
  { value: 'sms', label: 'SMS' },
  { value: 'telegram', label: 'Telegram' },
  { value: 'facebook', label: 'Facebook Messenger' },
  { value: 'ig', label: 'Instagram' } // Usar 'ig' para consistência com banco de dados
];

// Variantes (sub-canais) de WhatsApp. Cada card mapeia pra um `type` real + provider fixo.
const whatsappVariants = [
  {
    key: 'cloud',
    title: 'Oficial (Meta)',
    desc: 'API oficial direto na Meta. Você traz o token do seu número. Controle total e custo direto com a Meta.',
    type: 'whatsapp_cloud',
    provider: 'Meta Cloud API (Oficial)',
  },
  {
    key: 'gupshup',
    title: 'Gupshup (BSP)',
    desc: 'Provedor parceiro oficial. Onboarding fácil com App Name + API Key.',
    type: 'whatsapp_gupshup',
    provider: 'Gupshup',
  },
  {
    key: 'qr',
    title: 'Não-oficial (QR Code)',
    desc: 'Provedores não-oficiais: UazAPI (via QR Code), Twilio ou Evolution. Sem templates e sem custo Meta.',
    type: 'whatsapp',
    provider: '',
  },
] as const;

type WhatsappVariantKey = (typeof whatsappVariants)[number]['key'];

const WHATSAPP_TYPES = ['whatsapp', 'whatsapp_cloud', 'whatsapp_gupshup'];

function familyOfType(type?: string | null): string {
  if (type && WHATSAPP_TYPES.includes(type)) return 'whatsapp';
  return type || '';
}

function variantOfType(type?: string | null): WhatsappVariantKey | '' {
  if (type === 'whatsapp_cloud') return 'cloud';
  if (type === 'whatsapp_gupshup') return 'gupshup';
  if (type === 'whatsapp') return 'qr';
  return '';
}

// Provider list por tipo real do canal.
const providers = {
  whatsapp: ['UazAPI', 'Meta Business', 'Twilio', 'Evolution API'],
  whatsapp_gupshup: ['Gupshup'],
  whatsapp_cloud: ['Meta Cloud API (Oficial)'],
  email: ['SMTP', 'SendGrid', 'Mailgun', 'Amazon SES'],
  sms: ['Twilio', 'Nexmo', 'Total Voice'],
  telegram: ['Telegram Bot API'],
  facebook: ['Meta Business'],
  ig: ['Meta Business'] // chave = type do canal no banco ('ig'), fase 66 bug 3
};

export function ChannelForm({ open, onOpenChange, onSubmit, channel, loading, onUazApiCreate }: ChannelFormProps) {
  const [channelFamily, setChannelFamily] = useState(familyOfType(channel?.type));
  const [whatsappVariant, setWhatsappVariant] = useState<WhatsappVariantKey | ''>(variantOfType(channel?.type));
  const [selectedProvider, setSelectedProvider] = useState(channel?.provider || '');
  const [showUazApiGuide, setShowUazApiGuide] = useState(false);
  const [configFields, setConfigFields] = useState<Record<string, string>>(
    channel?.config_json || {}
  );

  // Tipo real (efetivo) derivado da família + variante escolhida.
  const selectedType = useMemo(() => {
    if (channelFamily === 'whatsapp') {
      const v = whatsappVariants.find((w) => w.key === whatsappVariant);
      return v ? v.type : '';
    }
    return channelFamily;
  }, [channelFamily, whatsappVariant]);

  const availableProviders = useMemo(
    () => providers[selectedType as keyof typeof providers] || [],
    [selectedType]
  );

  const form = useForm<ChannelFormData>({
    resolver: zodResolver(channelSchema),
    defaultValues: {
      type: channel?.type || '',
      provider: channel?.provider || '',
      is_active: channel?.is_active ?? true,
      config_json: channel?.config_json || {}
    }
  });

  // Mantém o campo `type` do form em sincronia com o tipo efetivo derivado.
  useEffect(() => {
    form.setValue('type', selectedType);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedType]);

  // Reset form and states when channel changes (for editing)
  useEffect(() => {
    if (channel) {
      // Reset form values
      form.reset({
        type: channel.type || '',
        provider: channel.provider || '',
        is_active: channel.is_active ?? true,
        config_json: channel.config_json || {}
      });

      // Reset local states (deriva família + variante a partir do type existente)
      setChannelFamily(familyOfType(channel.type));
      setWhatsappVariant(variantOfType(channel.type));
      setSelectedProvider(channel.provider || '');
      setConfigFields(channel.config_json || {});

      // Initialize config fields template if type and provider are set
      if (channel.type && channel.provider) {
        const template = getConfigTemplate(channel.type, channel.provider);
        const initialConfig: Record<string, string> = {};

        template.forEach(field => {
          initialConfig[field] = channel.config_json?.[field] || '';
        });

        setConfigFields(initialConfig);
      }
    } else {
      // Reset for new channel
      form.reset({
        type: '',
        provider: '',
        is_active: true,
        config_json: {}
      });
      setChannelFamily('');
      setWhatsappVariant('');
      setSelectedProvider('');
      setConfigFields({});
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel, form]);

  const handleSubmit = (data: ChannelFormData) => {
    // Canal Oficial (Meta Cloud API) é criado/editado pelo WhatsAppCloudManualForm/ConnectButton,
    // nunca pelo submit genérico (vale em criação E edição).
    if (selectedType === 'whatsapp_cloud') {
      return;
    }

    // Se criando canal UazAPI, usar fluxo automatizado
    if (!channel && selectedType === 'whatsapp' && selectedProvider === 'UazAPI') {
      const instanceName = configFields['instance_name'];
      if (!instanceName) {
        return;
      }
      onUazApiCreate?.(instanceName);
      return;
    }

    // Fase 68-05 GESTAO-20: merge ao editar (preserva instance_id, connection_status, etc)
    // Em modo criação, channel é null/undefined → spread vazio
    onSubmit({
      ...data,
      config_json: { ...(channel?.config_json ?? {}), ...configFields }
    });
  };

const getConfigTemplate = (type: string, provider: string) => {
    const templates: Record<string, Record<string, string[]>> = {
      whatsapp: {
        'Meta Cloud API (Oficial)': [], // legacy — gerenciado via Embedded Signup
        'Meta Business': ['access_token', 'phone_number_id', 'webhook_verify_token'],
        'Twilio': ['account_sid', 'auth_token', 'from_number'],
        'UazAPI': channel ? ['token', 'instance_name', 'base_url', 'webhook_url'] : ['instance_name'],
        'Evolution API': ['api_key', 'instance_name', 'base_url']
      },
      whatsapp_cloud: {
        'Meta Cloud API (Oficial)': [], // UI dedicada via WhatsAppCloudManualForm
      },
      whatsapp_gupshup: {
        'Gupshup': [], // UI dedicada via GupshupChannelForm
      },
      email: {
        'SMTP': ['host', 'port', 'username', 'password', 'from_email'],
        'SendGrid': ['api_key', 'from_email'],
        'Mailgun': ['api_key', 'domain', 'from_email'],
        'Amazon SES': ['access_key', 'secret_key', 'region', 'from_email']
      },
      sms: {
        'Twilio': ['account_sid', 'auth_token', 'from_number'],
        'Nexmo': ['api_key', 'api_secret', 'from_number'],
        'Total Voice': ['access_token', 'from_number']
      },
      telegram: {
        'Telegram Bot API': ['bot_token', 'webhook_url']
      },
      facebook: {
        'Meta Business': ['access_token', 'page_id', 'app_secret']
      },
      ig: {
        'Meta Business': ['access_token', 'instagram_user_id', 'instagram_username']
      }
    };

    return templates[type]?.[provider] || [];
  };

  const updateConfigFields = (type: string, provider: string) => {
    const template = getConfigTemplate(type, provider);
    const newConfig: Record<string, string> = {};

    template.forEach(field => {
      // Preserve existing values when updating template
      newConfig[field] = configFields[field] || '';
    });

    setConfigFields(newConfig);
  };

  const handleFamilyChange = (family: string) => {
    setChannelFamily(family);
    setWhatsappVariant('');
    form.setValue('provider', '');
    setSelectedProvider('');
    setConfigFields({});
  };

  const handleVariantSelect = (key: WhatsappVariantKey) => {
    const v = whatsappVariants.find((w) => w.key === key);
    setWhatsappVariant(key);
    const fixedProvider = v?.provider || '';
    setSelectedProvider(fixedProvider);
    form.setValue('provider', fixedProvider);
    setConfigFields({});
  };

  const handleProviderChange = (provider: string) => {
    form.setValue('provider', provider);
    setSelectedProvider(provider);
    updateConfigFields(selectedType, provider);
  };

  // Sincronizar campos de configuração quando tipo e provedor mudam juntos
  useEffect(() => {
    if (selectedType && selectedProvider) {
      updateConfigFields(selectedType, selectedProvider);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedType, selectedProvider]);

  // Provider dropdown só faz sentido quando NÃO é um sub-canal de provider fixo
  // (Oficial/Gupshup já têm provider embutido no card).
  const showProviderSelect =
    !!selectedType &&
    selectedType !== 'whatsapp_cloud' &&
    selectedType !== 'whatsapp_gupshup' &&
    availableProviders.length > 0;

  if (showUazApiGuide) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-[800px] max-h-[90vh] overflow-y-auto">
          <UazApiConfigGuide onClose={() => setShowUazApiGuide(false)} />
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[600px] max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {channel ? 'Editar Canal' : 'Novo Canal'}
          </DialogTitle>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-6">
            <Tabs defaultValue="basic" className="w-full">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="basic">Configuração Básica</TabsTrigger>
                <TabsTrigger value="config">Configuração Avançada</TabsTrigger>
              </TabsList>

              <TabsContent value="basic" className="space-y-4">
                {/* Tipo do canal (família). WhatsApp abre o sub-seletor de variantes. */}
                <FormItem>
                  <FormLabel>Tipo do Canal</FormLabel>
                  <Select
                    value={channelFamily}
                    onValueChange={handleFamilyChange}
                    disabled={!!channel}
                  >
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione o tipo" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {channelTypes.map((type) => (
                        <SelectItem key={type.value} value={type.value}>
                          {type.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormItem>

                {/* Sub-canais de WhatsApp: cards Oficial / Gupshup / QR */}
                {channelFamily === 'whatsapp' && (
                  <div className="space-y-2">
                    <FormLabel>Como conectar o WhatsApp?</FormLabel>
                    <div
                      role="radiogroup"
                      aria-label="Variante de WhatsApp"
                      className="grid grid-cols-1 sm:grid-cols-3 gap-3"
                    >
                      {whatsappVariants.map((v) => {
                        const active = whatsappVariant === v.key;
                        return (
                          <button
                            key={v.key}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => !channel && handleVariantSelect(v.key)}
                            disabled={!!channel}
                            className={cn(
                              'text-left rounded-lg border p-3 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                              active
                                ? 'border-primary ring-1 ring-primary bg-primary/5'
                                : 'border-border hover:border-primary/50',
                              channel && 'opacity-60 cursor-not-allowed'
                            )}
                          >
                            <div className="font-medium text-sm">{v.title}</div>
                            <div className="text-xs text-muted-foreground mt-1">{v.desc}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Provedor (só quando não é sub-canal de provider fixo) */}
                {showProviderSelect && (
                  <FormField
                    control={form.control}
                    name="provider"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Provedor</FormLabel>
                        <Select
                          value={field.value}
                          onValueChange={(value) => {
                            field.onChange(value);
                            handleProviderChange(value);
                          }}
                        >
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Selecione o provedor" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {availableProviders.map((provider) => (
                              <SelectItem key={provider} value={provider}>
                                {provider}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}

                <FormField
                  control={form.control}
                  name="is_active"
                  render={({ field }) => (
                    <FormItem className="flex flex-row items-center justify-between rounded-lg border p-4">
                      <div className="space-y-0.5">
                        <FormLabel className="text-base">Canal Ativo</FormLabel>
                        <div className="text-sm text-muted-foreground">
                          Ativar este canal para receber e enviar mensagens
                        </div>
                      </div>
                      <FormControl>
                        <Switch
                          checked={field.value}
                          onCheckedChange={field.onChange}
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />
              </TabsContent>

              <TabsContent value="config" className="space-y-4">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-lg font-medium">Configuração do Provedor</h3>
                    {selectedProvider === 'UazAPI' && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setShowUazApiGuide(true)}
                      >
                        📖 Ver Guia de Configuração
                      </Button>
                    )}
                  </div>

                  {/* Fase 51-06: Form dedicado para WhatsApp Gupshup (BSP oficial) */}
                  {selectedType === 'whatsapp_gupshup' && (
                    <div className="bg-card border border-border rounded-lg p-4">
                      <div className="mb-4">
                        <h4 className="font-medium">Conectar via Gupshup BSP</h4>
                        <p className="text-sm text-muted-foreground mt-1">
                          Provider oficial WhatsApp Business Solution Provider. Credenciais sao encriptadas server-side (AES-256-GCM).
                        </p>
                      </div>
                      <GupshupChannelForm
                        initialValues={
                          channel && channel.type === 'whatsapp_gupshup'
                            ? {
                                channel_id: channel.id,
                                app_name: (channel.config_json?.app_name as string) || '',
                                app_id: (channel.config_json?.app_id as string) || '',
                                phone_number: (channel.config_json?.phone_number as string) || '',
                                name: (channel.config_json?.channel_name as string) || '',
                              }
                            : undefined
                        }
                        onConnected={() => onOpenChange(false)}
                      />
                    </div>
                  )}

                  {/* Fase 95: Canal Oficial (Meta Cloud API). Token manual (Fase 87) e
                      Embedded Signup (Fase 95) são caminhos paralelos; o botão de
                      Embedded Signup se auto-desabilita sem os envs do app Meta WA. */}
                  {selectedType === 'whatsapp_cloud' && (
                    <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-4 space-y-3 dark:bg-emerald-950/20 dark:border-emerald-800/40">
                      <div>
                        <h4 className="font-medium text-emerald-900 dark:text-emerald-200">
                          Conectar via WhatsApp Oficial (Meta Cloud API)
                        </h4>
                        <p className="text-sm text-emerald-700 dark:text-emerald-300 mt-1">
                          Conecte com o System User Token do seu número. Não precisa de aprovação da Meta pra começar. Credenciais criptografadas AES-256-GCM.
                        </p>
                      </div>

                      {/* Caminho ativo: token manual */}
                      <div className="bg-background border border-border rounded-md p-4">
                        <WhatsAppCloudManualForm
                          initialValues={
                            channel && channel.type === 'whatsapp_cloud'
                              ? {
                                  phone_number_id: (channel.config_json?.phone_number_id as string) || '',
                                  waba_id: (channel.config_json?.waba_id as string) || '',
                                  business_id: (channel.config_json?.business_id as string) || '',
                                  app_id: (channel.config_json?.app_id as string) || '',
                                }
                              : undefined
                          }
                          onConnected={() => onOpenChange(false)}
                        />
                      </div>

                      {/* Fase 95: Embedded Signup com coexistência (D11) */}
                      <div className="border-t border-emerald-200 dark:border-emerald-800/40 pt-3 space-y-2">
                        <WhatsAppCloudConnectButton className="w-full sm:w-auto" />
                        <p className="text-xs text-emerald-800 dark:text-emerald-300">
                          Login pela Meta (Embedded Signup com coexistência): conecta o número mantendo o WhatsApp Business App funcionando no celular. Requer configuração do app Meta no ambiente; sem ela, use o token manual acima.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Botão OAuth para Instagram */}
                  {selectedType === 'ig' && selectedProvider === 'Meta Business' && (
                    <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                      <div className="flex items-start space-x-3">
                        <div className="flex-1">
                          <h4 className="font-medium text-blue-900 mb-1">
                            Autenticação via OAuth
                          </h4>
                          <p className="text-sm text-blue-700 mb-3">
                            Conecte sua conta Instagram Business através do Facebook para começar a receber e enviar mensagens diretas.
                          </p>
                          <InstagramOAuthButton className="w-full sm:w-auto" />
                        </div>
                      </div>
                      <div className="mt-3 text-xs text-blue-600">
                        <p>✓ Certifique-se de que sua conta Instagram está convertida para Business ou Creator</p>
                        <p>✓ A conta Instagram deve estar vinculada a uma Página do Facebook</p>
                      </div>
                    </div>
                  )}

                  {/* Config genérica: qualquer canal que não tem form dedicado
                      (exclui Oficial/Gupshup, que gerenciam seu próprio submit). */}
                  {selectedType !== 'whatsapp_cloud' && selectedType !== 'whatsapp_gupshup' && (
                    Object.keys(configFields).length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        Selecione um tipo e provedor para ver as configurações disponíveis.
                      </p>
                    ) : (
                      <div className="grid gap-4">
                        {Object.keys(configFields).map((key) => {
                          const isUazApiInstanceNameNew =
                            key === 'instance_name' && selectedProvider === 'UazAPI' && !channel;
                          return (
                            <div key={key} className="space-y-2">
                              <label className="text-sm font-medium capitalize">
                                {key.replace(/_/g, ' ')}
                              </label>
                              <Input
                                type={key.includes('token') || key.includes('password') || key.includes('secret') ? 'password' : 'text'}
                                value={configFields[key]}
                                onChange={(e) => setConfigFields(prev => ({
                                  ...prev,
                                  [key]: e.target.value
                                }))}
                                placeholder={`Digite o ${key.replace(/_/g, ' ')}`}
                              />
                              {isUazApiInstanceNameNew && (
                                <p className="text-xs text-muted-foreground">
                                  Dica: para reusar uma instancia ja conectada (mesmo numero de WhatsApp em outra org), digite o nome exato dela. Caso contrario, uma nova instancia sera criada no servidor.
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )
                  )}
                </div>
              </TabsContent>
            </Tabs>

            <div className="flex justify-end space-x-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                Cancelar
              </Button>
              {/* Oficial (whatsapp_cloud) e Gupshup (whatsapp_gupshup) têm submit próprio
                  nos seus forms dedicados; escondemos o submit genérico. Também escondido
                  enquanto nenhum tipo/variante foi escolhido (evita clique no-op). */}
              {!!selectedType && selectedType !== 'whatsapp_gupshup' && selectedType !== 'whatsapp_cloud' && (
                <Button type="submit" disabled={loading}>
                  {loading ? 'Salvando...' : channel ? 'Atualizar' : 'Criar Canal'}
                </Button>
              )}
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

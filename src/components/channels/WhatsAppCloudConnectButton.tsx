import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Loader2, MessageCircle } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useWhatsAppCloud } from '@/hooks/useWhatsAppCloud';

declare global {
  interface Window {
    FB?: {
      init: (options: {
        appId: string;
        autoLogAppEvents: boolean;
        xfbml: boolean;
        version: string;
      }) => void;
      login: (
        callback: (response: { authResponse?: { code?: string } }) => void,
        options: {
          config_id: string;
          response_type: string;
          override_default_response_type: boolean;
          extras: { setup: Record<string, unknown>; featureType: string; sessionInfoVersion: string };
        }
      ) => void;
    };
    fbAsyncInit?: () => void;
  }
}

interface Props {
  onConnected?: (channelId: string) => void;
  className?: string;
}

const FB_SDK_URL = 'https://connect.facebook.net/en_US/sdk.js';

interface WaclSignupExtras {
  phone_number_id?: string;
  waba_id?: string;
  business_id?: string;
}

declare global {
  interface Window {
    __waclSignupExtras?: WaclSignupExtras;
  }
}

function loadFbSdk(appId: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined') return reject(new Error('SSR'));
    if (window.FB) return resolve();
    window.fbAsyncInit = function () {
      window.FB!.init({ appId, autoLogAppEvents: true, xfbml: false, version: 'v25.0' });
      resolve();
    };
    if (!document.getElementById('facebook-jssdk')) {
      const s = document.createElement('script');
      s.id = 'facebook-jssdk';
      s.src = FB_SDK_URL;
      s.async = true;
      s.defer = true;
      s.crossOrigin = 'anonymous';
      s.onerror = () => reject(new Error('Failed to load Facebook SDK'));
      document.body.appendChild(s);
    }
    const timer = setTimeout(() => {
      if (window.FB) resolve();
      else reject(new Error('FB SDK timeout'));
    }, 10_000);
    // Limpar timer se resolver antes
    void timer;
  });
}

export function WhatsAppCloudConnectButton({ onConnected, className }: Props) {
  const [sdkReady, setSdkReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const { toast } = useToast();
  const { connect, loading: connecting } = useWhatsAppCloud();

  // App Meta dedicado ao WhatsApp coexistência (D1 fase 95). Instagram OAuth
  // continua usando VITE_META_APP_ID em InstagramOAuthButton.
  const appId = import.meta.env.VITE_META_WA_APP_ID as string | undefined;
  const configId = import.meta.env.VITE_META_WHATSAPP_CONFIG_ID as string | undefined;

  // Fase 95 (D11): habilitado quando os envs do app Meta WA estão configurados.
  // Sem envs, mesmo estado desabilitado da Fase 87, com aviso. O fluxo manual
  // (Fase 87) segue como caminho paralelo sempre visível.
  const envMissing = !appId || !configId;

  useEffect(() => {
    if (envMissing) return;
    loadFbSdk(appId!)
      .then(() => setSdkReady(true))
      .catch((e) => {
        console.error('FB SDK load err:', e);
        toast({ title: 'SDK Facebook indisponivel', variant: 'destructive' });
      });
  }, [appId, configId, toast, envMissing]);

  // Captura postMessage do Embedded Signup com phone_number_id + waba_id
  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      try {
        if (typeof event.data !== 'string') return;
        if (
          event.origin !== 'https://www.facebook.com' &&
          event.origin !== 'https://web.facebook.com'
        )
          return;
        const data = JSON.parse(event.data) as {
          type?: string;
          event?: string;
          data?: WaclSignupExtras;
        };
        if (data?.type !== 'WA_EMBEDDED_SIGNUP') return;
        // Coexistência (D12): só FINISH* carrega os IDs (FINISH,
        // FINISH_ONLY_WABA, FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING).
        // CANCEL/ERROR trazem current_step/error_message e NÃO devem
        // sobrescrever os extras capturados.
        if (typeof data.event === 'string' && data.event.startsWith('FINISH')) {
          window.__waclSignupExtras = data.data;
          console.log('[wacl-connect] embedded signup extras:', data);
        } else {
          console.log('[wacl-connect] embedded signup event ignorado:', data.event, data.data);
        }
      } catch {
        // ignorar mensagens malformadas
      }
    }
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  async function handleClick() {
    if (!appId || !configId) {
      toast({
        title: 'Configuracao Meta ausente',
        description: 'VITE_META_WA_APP_ID e VITE_META_WHATSAPP_CONFIG_ID precisam estar no .env',
        variant: 'destructive',
      });
      return;
    }
    if (!window.FB) {
      toast({ title: 'SDK Facebook nao carregou', variant: 'destructive' });
      return;
    }

    setLoading(true);
    window.FB.login(
      (response) => {
        // FB SDK rejeita callback async — wrappear em IIFE sincrono
        void (async () => {
          try {
            if (!response.authResponse?.code) {
              toast({ title: 'Login cancelado ou sem code', variant: 'destructive' });
              return;
            }
            const extras = window.__waclSignupExtras;
            if (!extras?.waba_id) {
              toast({ title: 'Dados incompletos do Embedded Signup', description: 'waba_id nao veio no postMessage.', variant: 'destructive' });
              return;
            }
            const result = await connect({
              code: response.authResponse.code,
              phone_number_id: extras.phone_number_id,
              waba_id: extras.waba_id,
              business_id: extras.business_id,
            });
            if (result?.success) {
              onConnected?.(result.channel_id);
              window.__waclSignupExtras = undefined;
            }
          } finally {
            setLoading(false);
          }
        })();
      },
      {
        config_id: configId,
        response_type: 'code',
        override_default_response_type: true,
        extras: {
          setup: {},
          featureType: 'whatsapp_business_app_onboarding',
          sessionInfoVersion: '3',
        },
      }
    );
  }

  return (
    <Button
      type="button"
      onClick={handleClick}
      disabled={envMissing || !sdkReady || loading || connecting}
      className={className}
      variant={envMissing ? 'outline' : 'default'}
    >
      {loading || connecting ? (
        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
      ) : (
        <MessageCircle className="w-4 h-4 mr-2" />
      )}
      {envMissing ? 'Login pela Meta (configuração pendente)' : 'Conectar WhatsApp Oficial via Meta'}
    </Button>
  );
}

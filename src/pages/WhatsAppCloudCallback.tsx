import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { useWhatsAppCloud } from '@/hooks/useWhatsAppCloud';

export default function WhatsAppCloudCallback() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { connect } = useWhatsAppCloud();
  const [status, setStatus] = useState<'processing' | 'success' | 'error'>('processing');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const code = params.get('code');
    const phoneNumberId = params.get('phone_number_id');
    const wabaId = params.get('waba_id');
    const businessId = params.get('business_id') || undefined;

    if (!code || !wabaId) {
      setStatus('error');
      setErrorMsg('Faltam parametros code ou waba_id no callback.');
      return;
    }

    connect({ code, phone_number_id: phoneNumberId || undefined, waba_id: wabaId, business_id: businessId })
      .then((res) => {
        if (res?.success) { setStatus('success'); setTimeout(() => navigate('/app/channels'), 1500); }
        else { setStatus('error'); setErrorMsg('Falha ao conectar canal.'); }
      })
      .catch((e: unknown) => {
        const msg = e instanceof Error ? e.message : String(e);
        setStatus('error');
        setErrorMsg(msg);
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="max-w-md text-center space-y-4">
        {status === 'processing' && (
          <>
            <Loader2 className="w-12 h-12 mx-auto animate-spin text-primary" />
            <h1 className="text-xl font-semibold">Conectando WhatsApp Oficial</h1>
            <p className="text-muted-foreground text-sm">Aguarde enquanto registramos seu canal na Meta...</p>
          </>
        )}
        {status === 'success' && (
          <>
            <CheckCircle2 className="w-12 h-12 mx-auto text-green-600" />
            <h1 className="text-xl font-semibold">Canal conectado</h1>
            <p className="text-muted-foreground text-sm">Redirecionando...</p>
          </>
        )}
        {status === 'error' && (
          <>
            <AlertCircle className="w-12 h-12 mx-auto text-destructive" />
            <h1 className="text-xl font-semibold">Erro ao conectar</h1>
            <p className="text-sm text-destructive">{errorMsg}</p>
            <button onClick={() => navigate('/app/channels')} className="text-primary underline text-sm">Voltar para Canais</button>
          </>
        )}
      </div>
    </div>
  );
}

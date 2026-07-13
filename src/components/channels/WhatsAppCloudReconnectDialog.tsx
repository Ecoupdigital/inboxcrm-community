import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { WhatsAppCloudConnectButton } from './WhatsAppCloudConnectButton';
import { WhatsAppCloudManualForm } from './WhatsAppCloudManualForm';
import { type Channel } from '@/hooks/useChannels';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  channel: Channel | null;
  onReconnected?: () => void;
}

interface WaclConfig {
  phone_number_id?: string;
  waba_id?: string;
  business_id?: string;
  app_id?: string;
  display_phone_number?: string;
  verified_name?: string;
}

export function WhatsAppCloudReconnectDialog({ open, onOpenChange, channel, onReconnected }: Props) {
  const cfg = (channel?.config_json || {}) as WaclConfig;

  function handleConnected() {
    onReconnected?.();
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Reconectar canal WhatsApp Oficial</DialogTitle>
          <DialogDescription>
            {cfg.verified_name || cfg.display_phone_number
              ? `${cfg.verified_name || ''} ${cfg.display_phone_number ? `(${cfg.display_phone_number})` : ''}`.trim()
              : 'Atualize as credenciais do canal'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/40 rounded-lg p-4 space-y-3">
            <div>
              <h4 className="font-medium text-emerald-900 dark:text-emerald-200">
                Reconectar via token manual
              </h4>
              <p className="text-sm text-emerald-700 dark:text-emerald-300 mt-1">
                IDs já preenchidos do canal. Cole um novo System User Token pra renovar a conexão. Subscribe do webhook e register do phone são refeitos.
              </p>
            </div>

            {/* Caminho ativo: token manual */}
            <div className="bg-background border border-border rounded-md p-4">
              <WhatsAppCloudManualForm
                onConnected={handleConnected}
                initialValues={{
                  phone_number_id: cfg.phone_number_id || '',
                  waba_id: cfg.waba_id || '',
                  business_id: cfg.business_id || '',
                  app_id: cfg.app_id || '',
                }}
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
        </div>
      </DialogContent>
    </Dialog>
  );
}

import { useEffect, useState, useRef } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Loader2, RefreshCw, Download, CheckCircle2 } from 'lucide-react';
import { useUazApiInstance } from '@/hooks/useUazApiInstance';
import { useImportContext } from '@/contexts/ImportContext';
import { useToast } from '@/hooks/use-toast';

const QR_EXPIRY_SECONDS = 60;

interface QRCodeConnectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  channelId: string;
  instanceName: string;
  onConnected: () => void;
}

export function QRCodeConnectDialog({
  open,
  onOpenChange,
  channelId,
  instanceName,
  onConnected,
}: QRCodeConnectDialogProps) {
  const {
    qrCode,
    connectionStatus,
    isLoading,
    error,
    connectInstance,
    startPolling,
    stopPolling,
    resetState,
  } = useUazApiInstance();

  const { startImport, status: importStatus } = useImportContext();
  const { toast } = useToast();
  const [secondsLeft, setSecondsLeft] = useState(QR_EXPIRY_SECONDS);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const hasConnectedRef = useRef(false);

  // --- Ao abrir: conectar e iniciar polling ---
  useEffect(() => {
    if (open && channelId) {
      hasConnectedRef.current = false;
      connectInstance(channelId);
      startPolling(channelId);
    }
    return () => {
      stopPolling();
      if (timerRef.current) clearInterval(timerRef.current);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, channelId]);

  // --- Timer countdown ---
  useEffect(() => {
    if (!open || !qrCode) {
      if (timerRef.current) clearInterval(timerRef.current);
      return;
    }

    // Reset timer quando novo QR code chega
    setSecondsLeft(QR_EXPIRY_SECONDS);

    timerRef.current = setInterval(() => {
      setSecondsLeft(prev => {
        if (prev <= 1) {
          // Auto-refresh QR
          connectInstance(channelId);
          return QR_EXPIRY_SECONDS;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, qrCode]);

  // --- Detectar conexão bem-sucedida ---
  useEffect(() => {
    if (connectionStatus === 'connected' && open && !hasConnectedRef.current) {
      hasConnectedRef.current = true;
      stopPolling();
      if (timerRef.current) clearInterval(timerRef.current);

      toast({
        title: 'Conectado!',
        description: `WhatsApp conectado com sucesso na instância "${instanceName}".`,
      });

      // Nao fechar automaticamente - mostrar opcao de importar historico
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connectionStatus, open]);

  // --- Cleanup ao fechar ---
  const handleClose = (isOpen: boolean) => {
    if (!isOpen) {
      stopPolling();
      if (timerRef.current) clearInterval(timerRef.current);
      resetState();
      if (hasConnectedRef.current) {
        onConnected();
      }
    }
    onOpenChange(isOpen);
  };

  const handleRefreshQr = () => {
    connectInstance(channelId);
  };

  const handleImportHistory = () => {
    startImport(channelId, 7);
    // Close the dialog — progress will show in the floating widget
    onConnected();
    handleClose(false);
  };

  const handleSkipAndClose = () => {
    onConnected();
    handleClose(false);
  };

  const progressPercent = (secondsLeft / QR_EXPIRY_SECONDS) * 100;

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle className="tracking-tight">
            Conectar WhatsApp
          </DialogTitle>
          <DialogDescription>
            Escaneie o QR code com seu WhatsApp para conectar a instância "{instanceName}"
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center gap-4 py-4">
          {/* Connected state: show import option */}
          {connectionStatus === 'connected' ? (
            <div className="w-full space-y-4">
              <div className="flex items-center justify-center gap-2 text-success">
                <CheckCircle2 className="h-5 w-5" />
                <span className="text-sm font-medium">whatsapp conectado</span>
              </div>

              <div className="space-y-3 border border-border/50 rounded-lg p-4 bg-muted/20">
                <p className="text-sm text-muted-foreground text-center">
                  deseja importar o historico de conversas dos ultimos 7 dias?
                </p>
                <div className="flex flex-col gap-2">
                  <Button
                    onClick={handleImportHistory}
                    disabled={importStatus === 'importing' || importStatus === 'listing'}
                    className="w-full"
                  >
                    <Download className="h-4 w-4 mr-2" />
                    importar conversas dos ultimos 7 dias
                  </Button>
                  <Button variant="ghost" size="sm" onClick={handleSkipAndClose}>
                    pular e fechar
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* QR Code */}
              {isLoading && !qrCode ? (
                <div className="w-64 h-64 flex items-center justify-center bg-muted/30 rounded-lg border border-border/50">
                  <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                </div>
              ) : qrCode ? (
                <div className="p-3 bg-white rounded-lg shadow-sm">
                  <img
                    src={qrCode}
                    alt="QR Code para conexão WhatsApp"
                    className="w-64 h-64"
                    style={{ imageRendering: 'pixelated' }}
                  />
                </div>
              ) : error ? (
                <div className="w-64 h-64 flex flex-col items-center justify-center gap-3 bg-destructive/5 rounded-lg border border-destructive/20">
                  <p className="text-sm text-destructive text-center px-4">{error}</p>
                  <Button variant="outline" size="sm" onClick={handleRefreshQr}>
                    <RefreshCw className="h-3 w-3 mr-1" />
                    tentar novamente
                  </Button>
                </div>
              ) : null}

              {/* Timer + Progress bar */}
              {qrCode && (
                <div className="w-full space-y-2">
                  <Progress value={progressPercent} className="h-1.5" />
                  <div className="flex items-center justify-between text-xs font-mono text-muted-foreground">
                    <span>expira em</span>
                    <span>{secondsLeft}s</span>
                  </div>
                </div>
              )}

              {/* Status */}
              <div className="text-center space-y-1">
                {connectionStatus === 'connecting' && qrCode && (
                  <p className="text-sm text-muted-foreground flex items-center gap-2 justify-center">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    aguardando leitura do qr code...
                  </p>
                )}
              </div>

              {/* Instrucoes */}
              {qrCode && (
                <div className="text-xs text-muted-foreground space-y-1 border-t border-border/50 pt-3 w-full">
                  <p>1. abra o whatsapp no celular</p>
                  <p>2. toque em menu {'>'} aparelhos conectados</p>
                  <p>3. toque em conectar um aparelho</p>
                  <p>4. aponte a camera para este qr code</p>
                </div>
              )}

              {/* Refresh button */}
              {qrCode && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleRefreshQr}
                  disabled={isLoading}
                 
                >
                  <RefreshCw className="h-3 w-3 mr-1" />
                  gerar novo qr code
                </Button>
              )}
            </>
          )}
        </div>

        <div className="flex justify-end">
          <Button variant="outline" onClick={() => handleClose(false)}>
            {connectionStatus === 'connected' ? 'fechar' : 'cancelar'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

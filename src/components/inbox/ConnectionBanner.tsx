import { useEffect, useState } from 'react';
import { Wifi, WifiOff, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ConnectionStatus } from '@/hooks/useRealtimeConnection';

interface ConnectionBannerProps {
  status: ConnectionStatus;
  onReconnect?: () => void;
}

export function ConnectionBanner({ status, onReconnect }: ConnectionBannerProps) {
  // Only show banner when there's a problem — not during normal operation
  const [visible, setVisible] = useState(false);
  const [justReconnected, setJustReconnected] = useState(false);

  useEffect(() => {
    if (status === 'disconnected' || status === 'error') {
      setVisible(true);
      setJustReconnected(false);
    } else if (status === 'connecting' && visible) {
      // keep visible while connecting
    } else if (status === 'connected' && visible) {
      // Show "reconnected" for 2s then hide
      setJustReconnected(true);
      const t = setTimeout(() => {
        setVisible(false);
        setJustReconnected(false);
      }, 2000);
      return () => clearTimeout(t);
    }
  }, [status, visible]);

  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex items-center justify-between gap-3 px-4 py-2 text-xs font-medium border-b',
        justReconnected
          ? 'bg-success/10 text-success border-success/30'
          : 'bg-warning/10 text-warning border-warning/30'
      )}
    >
      <div className="flex items-center gap-2">
        {justReconnected ? (
          <>
            <Wifi className="w-3.5 h-3.5" />
            <span>conexão restabelecida</span>
          </>
        ) : status === 'connecting' ? (
          <>
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            <span>reconectando ao servidor...</span>
          </>
        ) : (
          <>
            <WifiOff className="w-3.5 h-3.5" />
            <span>sem conexão em tempo real — mensagens novas podem atrasar</span>
          </>
        )}
      </div>
      {!justReconnected && status !== 'connecting' && onReconnect && (
        <button
          onClick={onReconnect}
          className="underline underline-offset-2 hover:opacity-80"
        >
          tentar novamente
        </button>
      )}
    </div>
  );
}

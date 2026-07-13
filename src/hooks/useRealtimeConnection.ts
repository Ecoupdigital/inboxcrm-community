import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

export type ConnectionStatus = 'connected' | 'connecting' | 'disconnected' | 'error';

/**
 * Hook to track the global Supabase Realtime connection status.
 *
 * Listens to the underlying websocket connection state and exposes a simple
 * high-level status that UIs can render.
 */
export function useRealtimeConnection() {
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [lastConnectedAt, setLastConnectedAt] = useState<number | null>(null);

  useEffect(() => {
    // Poll the realtime socket state. Supabase-js doesn't expose a clean
    // connection event API, so we poll the underlying socket every second.
    const check = () => {
      const socket = (supabase.realtime as unknown as { isConnected?: () => boolean; connectionState?: () => string });
      const isConnected = typeof socket.isConnected === 'function' && socket.isConnected();
      const connState = typeof socket.connectionState === 'function' ? socket.connectionState() : undefined;

      if (isConnected) {
        setStatus((prev) => {
          if (prev !== 'connected') setLastConnectedAt(Date.now());
          return 'connected';
        });
      } else if (connState === 'connecting') {
        setStatus('connecting');
      } else if (connState === 'closed' || connState === 'closing') {
        setStatus('disconnected');
      } else {
        setStatus('connecting');
      }
    };

    check();
    const interval = setInterval(check, 1500);
    return () => clearInterval(interval);
  }, []);

  return { status, lastConnectedAt };
}

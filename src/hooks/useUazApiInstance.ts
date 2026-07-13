import { useState, useCallback, useRef, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';

export type ConnectionStatus = 'connected' | 'disconnected' | 'connecting';

interface CreateResult {
  channel_id: string;
  instance_name: string;
  connection_status: ConnectionStatus;
}

interface ConnectResult {
  qrcode?: string;
  connection_status: ConnectionStatus;
  already_connected?: boolean;
}

interface StatusResult {
  connection_status: ConnectionStatus;
  instance_name?: string;
}

interface ChatListItem {
  chat_id: string;
  name: string;
  phone: string;
  last_msg_ts: number;
}

export interface ImportHistoryResult {
  success: boolean;
  imported_chats: number;
  imported_messages: number;
  skipped: number;
}

export function useUazApiInstance() {
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('disconnected');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPolling, setIsPolling] = useState(false);
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const connectingRef = useRef(false);
  const { toast } = useToast();

  // Cleanup no unmount
  useEffect(() => {
    return () => {
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
        pollingRef.current = null;
      }
    };
  }, []);

  const invoke = useCallback(async <T = Record<string, unknown>>(body: Record<string, unknown>): Promise<T> => {
    const { data, error: fnError } = await supabase.functions.invoke('uazapi-instance', { body });
    if (fnError) throw new Error(fnError.message || 'Erro na chamada');
    if (data?.error) throw new Error(data.error);
    return data as T;
  }, []);

  const createInstance = useCallback(async (orgId: string, instanceName: string): Promise<CreateResult | null> => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await invoke<CreateResult>({
        action: 'create',
        org_id: orgId,
        instance_name: instanceName,
      });
      return data;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao criar instancia';
      setError(msg);
      toast({ title: 'Erro ao criar instancia', description: msg, variant: 'destructive' });
      return null;
    } finally {
      setIsLoading(false);
    }
  }, [invoke, toast]);

  const connectInstance = useCallback(async (channelId: string): Promise<ConnectResult | null> => {
    connectingRef.current = true;
    setIsLoading(true);
    setError(null);
    try {
      const data = await invoke<ConnectResult>({
        action: 'connect',
        channel_id: channelId,
      });

      if (data.already_connected) {
        setConnectionStatus('connected');
        setQrCode(null);
        toast({ title: 'Ja conectado', description: 'WhatsApp ja esta conectado.' });
      } else if (data.qrcode) {
        setQrCode(data.qrcode);
        setConnectionStatus('connecting');
      }

      return data;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao conectar';
      setError(msg);
      toast({ title: 'Erro ao conectar', description: msg, variant: 'destructive' });
      return null;
    } finally {
      connectingRef.current = false;
      setIsLoading(false);
    }
  }, [invoke, toast]);

  const checkStatus = useCallback(async (channelId: string): Promise<ConnectionStatus> => {
    try {
      const data = await invoke<StatusResult>({
        action: 'status',
        channel_id: channelId,
      });
      const status = data.connection_status;
      setConnectionStatus(status);
      return status;
    } catch {
      return connectionStatus; // manter status atual em caso de erro de rede
    }
  }, [invoke, connectionStatus]);

  const disconnectInstance = useCallback(async (channelId: string): Promise<boolean> => {
    setIsLoading(true);
    try {
      await invoke({ action: 'disconnect', channel_id: channelId });
      setConnectionStatus('disconnected');
      setQrCode(null);
      toast({ title: 'Desconectado', description: 'Instancia desconectada.' });
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao desconectar';
      toast({ title: 'Erro ao desconectar', description: msg, variant: 'destructive' });
      return false;
    } finally {
      setIsLoading(false);
    }
  }, [invoke, toast]);

  const importHistory = useCallback(async (channelId: string, days = 7): Promise<ImportHistoryResult | null> => {
    setIsLoading(true);
    setError(null);
    try {
      // Step 1: Get list of recent chats
      const listData = await invoke<{ chats: ChatListItem[]; total: number }>({
        action: 'import-history',
        channel_id: channelId,
        days,
      });

      const chats = listData.chats || [];
      if (chats.length === 0) {
        toast({ title: 'Nenhuma conversa encontrada', description: `Nenhuma conversa individual nos ultimos ${days} dias.` });
        return { success: true, imported_chats: 0, imported_messages: 0, skipped: 0 };
      }

      // Step 2: Import each chat one by one
      let totalImported = 0;
      let totalMessages = 0;
      let totalSkipped = 0;

      for (const chat of chats) {
        try {
          const result = await invoke<{ imported_messages: number; skipped: number }>({
            action: 'import-history',
            channel_id: channelId,
            chat_id: chat.chat_id,
            chat_name: chat.name,
          });
          if (result.imported_messages > 0) totalImported++;
          totalMessages += result.imported_messages;
          totalSkipped += result.skipped;
        } catch {
          // Continue with next chat
        }
      }

      const result: ImportHistoryResult = {
        success: true,
        imported_chats: totalImported,
        imported_messages: totalMessages,
        skipped: totalSkipped,
      };

      toast({
        title: 'Historico importado',
        description: `${totalImported} conversas, ${totalMessages} mensagens importadas.`,
      });
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao importar historico';
      setError(msg);
      toast({ title: 'Erro ao importar historico', description: msg, variant: 'destructive' });
      return null;
    } finally {
      setIsLoading(false);
    }
  }, [invoke, toast]);

  const stopPolling = useCallback(() => {
    if (pollingRef.current) {
      clearInterval(pollingRef.current);
      pollingRef.current = null;
    }
    setIsPolling(false);
  }, []);

  const startPolling = useCallback((channelId: string) => {
    // Limpar polling anterior
    if (pollingRef.current) {
      clearInterval(pollingRef.current);
      pollingRef.current = null;
    }

    setIsPolling(true);

    pollingRef.current = setInterval(async () => {
      // Nao checar status se esta no meio de um connect
      if (connectingRef.current) return;

      const status = await checkStatus(channelId);

      // Se conectou, parar polling automaticamente
      if (status === 'connected') {
        if (pollingRef.current) {
          clearInterval(pollingRef.current);
          pollingRef.current = null;
        }
        setIsPolling(false);
      }
    }, 3000);
  }, [checkStatus]);

  const resetState = useCallback(() => {
    setQrCode(null);
    setConnectionStatus('disconnected');
    setError(null);
    stopPolling();
  }, [stopPolling]);

  return {
    // State
    qrCode,
    connectionStatus,
    isLoading,
    error,
    isPolling,
    // Actions
    createInstance,
    connectInstance,
    checkStatus,
    disconnectInstance,
    importHistory,
    // Polling
    startPolling,
    stopPolling,
    // Utility
    resetState,
  };
}

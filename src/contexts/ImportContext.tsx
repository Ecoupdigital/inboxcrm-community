/* eslint-disable react-refresh/only-export-components -- arquivo exporta componente + helpers; afeta so HMR */
import { createContext, useContext, useState, useCallback, useRef, ReactNode } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';

export interface ImportProgress {
  current: number;
  total: number;
  currentChatName: string;
  importedMessages: number;
}

export interface ImportResult {
  success: boolean;
  imported_chats: number;
  imported_messages: number;
  skipped: number;
}

type ImportStatus = 'idle' | 'listing' | 'syncing' | 'importing' | 'done' | 'error';

interface ImportContextType {
  status: ImportStatus;
  progress: ImportProgress;
  result: ImportResult | null;
  errorMessage: string | null;
  startImport: (channelId: string, days?: number) => void;
  dismiss: () => void;
}

const ImportContext = createContext<ImportContextType | null>(null);

async function invokeUazApi<T = Record<string, unknown>>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('uazapi-instance', { body });
  if (error) throw new Error(error.message || 'Erro na chamada');
  if (data?.error) throw new Error(data.error);
  return data as T;
}

interface ChatListItem {
  chat_id: string;
  name: string;
  phone: string;
  last_msg_ts: number;
}

const SYNC_RETRY_DELAY_MS = 15000;
const SYNC_MAX_RETRIES = 4;

export function ImportProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<ImportStatus>('idle');
  const [progress, setProgress] = useState<ImportProgress>({
    current: 0,
    total: 0,
    currentChatName: '',
    importedMessages: 0,
  });
  const [result, setResult] = useState<ImportResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const importingRef = useRef(false);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncAttemptsRef = useRef(0);
  const { toast } = useToast();

  // runListAndImport: funcao interna reutilizavel para o list step + import.
  // Chamada por startImport na primeira vez e pelo retry automatico de sync.
  const runListAndImport = useCallback((channelId: string, days: number) => {
    setStatus('listing');

    (async () => {
      try {
        const listData = await invokeUazApi<{ chats: ChatListItem[]; total: number; syncing?: boolean }>({
          action: 'import-history',
          channel_id: channelId,
          days,
        });

        const chats = listData.chats || [];

        if (chats.length === 0) {
          // Instancia ainda sincronizando o historico do WhatsApp Web
          if (listData.syncing === true && syncAttemptsRef.current < SYNC_MAX_RETRIES) {
            setStatus('syncing');
            console.log('⏳ [import] WhatsApp ainda sincronizando, retry', syncAttemptsRef.current + 1, 'de', SYNC_MAX_RETRIES);
            // Manter importingRef.current=true durante a espera: faz parte do fluxo ativo
            syncTimerRef.current = setTimeout(() => {
              syncAttemptsRef.current += 1;
              runListAndImport(channelId, days);
            }, SYNC_RETRY_DELAY_MS);
            return;
          }

          // Tentativas de sync esgotadas: ainda sincronizando mas nao ha mais retries
          if (listData.syncing === true) {
            setResult({ success: true, imported_chats: 0, imported_messages: 0, skipped: 0 });
            setStatus('done');
            toast({ title: 'WhatsApp ainda sincronizando', description: 'Tente importar de novo em alguns minutos.' });
            importingRef.current = false;
            return;
          }

          // syncing=false e lista vazia: conta realmente sem conversas no periodo
          const emptyResult: ImportResult = { success: true, imported_chats: 0, imported_messages: 0, skipped: 0 };
          setResult(emptyResult);
          setStatus('done');
          toast({ title: 'nenhuma conversa encontrada', description: `nenhuma conversa individual nos ultimos ${days} dias.` });
          importingRef.current = false;
          return;
        }

        // Ha chats: prosseguir com import normalmente (em qualquer iteracao, primeira ou retry)
        setStatus('importing');
        setProgress({ current: 0, total: chats.length, currentChatName: chats[0]?.name || '', importedMessages: 0 });

        let totalImported = 0;
        let totalMessages = 0;
        let totalSkipped = 0;

        for (let i = 0; i < chats.length; i++) {
          const chat = chats[i];
          setProgress(prev => ({
            ...prev,
            current: i + 1,
            currentChatName: chat.name || chat.phone || `chat ${i + 1}`,
          }));

          try {
            const chatResult = await invokeUazApi<{ imported_messages: number; skipped: number }>({
              action: 'import-history',
              channel_id: channelId,
              chat_id: chat.chat_id,
              chat_name: chat.name,
            });

            if (chatResult.imported_messages > 0) totalImported++;
            totalMessages += chatResult.imported_messages;
            totalSkipped += chatResult.skipped;

            setProgress(prev => ({
              ...prev,
              importedMessages: totalMessages,
            }));
          } catch {
            // Continua com o proximo chat
          }
        }

        const importResult: ImportResult = {
          success: true,
          imported_chats: totalImported,
          imported_messages: totalMessages,
          skipped: totalSkipped,
        };

        setResult(importResult);
        setStatus('done');
        toast({
          title: 'historico importado',
          description: `${totalImported} conversas, ${totalMessages} mensagens importadas.`,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'erro ao importar historico';
        setErrorMessage(msg);
        setStatus('error');
        toast({ title: 'erro ao importar historico', description: msg, variant: 'destructive' });
      } finally {
        // Limpar timer pendente se o fluxo chegou ao fim (done/error)
        // Nota: no caso syncing com retry agendado, o finally NAO seta importingRef=false
        // porque a funcao retorna cedo (antes do finally normal de done/error).
        // O importingRef=false so ocorre em done/error acima ou via dismiss.
        if (syncTimerRef.current === null) {
          importingRef.current = false;
        }
      }
    })();
  }, [toast]);

  const startImport = useCallback((channelId: string, days = 7) => {
    if (importingRef.current) return;
    importingRef.current = true;

    // Limpar qualquer retry pendente de importacao anterior
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    syncAttemptsRef.current = 0;

    setStatus('listing');
    setResult(null);
    setErrorMessage(null);
    setProgress({ current: 0, total: 0, currentChatName: '', importedMessages: 0 });

    runListAndImport(channelId, days);
  }, [runListAndImport]);

  const dismiss = useCallback(() => {
    // Bloqueado durante fluxo ativo (listing, syncing, importing)
    if (status === 'importing' || status === 'listing' || status === 'syncing') return;

    // Limpar timer de sync pendente ao fechar
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    syncAttemptsRef.current = 0;
    importingRef.current = false;

    setStatus('idle');
    setResult(null);
    setErrorMessage(null);
    setProgress({ current: 0, total: 0, currentChatName: '', importedMessages: 0 });
  }, [status]);

  return (
    <ImportContext.Provider value={{ status, progress, result, errorMessage, startImport, dismiss }}>
      {children}
    </ImportContext.Provider>
  );
}

export function useImportContext() {
  const ctx = useContext(ImportContext);
  if (!ctx) throw new Error('useImportContext must be used within ImportProvider');
  return ctx;
}

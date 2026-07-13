import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

export interface NotifItem {
  id: string;
  body: string;
  conversationId: string;
  at: string;
}

/** Beep curto via Web Audio (sem arquivo). Silencioso se o browser bloquear. */
function playBeep() {
  try {
    const Ctx = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext });
    const AudioCtor = Ctx.AudioContext || Ctx.webkitAudioContext;
    if (!AudioCtor) return;
    const ctx = new AudioCtor();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.value = 660;
    gain.gain.value = 0.05;
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
    osc.onended = () => ctx.close();
  } catch {
    /* ignore */
  }
}

/**
 * Fase 76-03: notificações in-app. Escuta novas mensagens inbound (realtime), mantém
 * contador de não-vistas, atualiza o título da aba, toca som e dispara Notification API
 * (com permissão). markSeen zera. Tudo client-side, sem envio externo.
 */
export function useInAppNotifications() {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;
  const [items, setItems] = useState<NotifItem[]>([]);
  const [unseen, setUnseen] = useState(0);
  const baseTitleRef = useRef<string>('');

  const requestPermission = useCallback(() => {
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (!orgId) return;
    const channel = supabase
      .channel(`inapp-notif-${orgId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages_crmecoup', filter: `org_id=eq.${orgId}` }, (payload) => {
        const m = payload.new as { id: string; direction?: string; body?: string; conversation_id: string; created_at: string };
        if (m.direction !== 'inbound') return;
        const body = m.body || 'Nova mensagem';
        setItems((prev) => [{ id: m.id, body, conversationId: m.conversation_id, at: m.created_at }, ...prev].slice(0, 20));
        setUnseen((u) => u + 1);
        playBeep();
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.hidden) {
          try { new Notification('Nova mensagem', { body: body.slice(0, 120) }); } catch { /* ignore */ }
        }
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [orgId]);

  // Título da aba: (N) prefix
  useEffect(() => {
    if (!baseTitleRef.current) baseTitleRef.current = document.title.replace(/^\(\d+\)\s*/, '');
    const base = baseTitleRef.current;
    document.title = unseen > 0 ? `(${unseen}) ${base}` : base;
  }, [unseen]);

  const markSeen = useCallback(() => setUnseen(0), []);

  return { items, unseen, markSeen, requestPermission };
}

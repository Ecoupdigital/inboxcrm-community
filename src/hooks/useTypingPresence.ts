import { useEffect, useRef, useState, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';

interface TypingUser {
  user_id: string;
  user_name: string;
  started_at: number;
}

interface ContactPresence {
  contact_id: string;
  is_typing: boolean;
  state: string;
  expires_at: number;
}

interface UseTypingPresenceOptions {
  conversationId?: string;
  currentUserId?: string;
  currentUserName?: string;
}

/**
 * Hook to manage typing presence using Supabase Realtime Presence.
 *
 * - Emits typing events with debounce (1s).
 * - TTL-style cleanup: stops broadcasting after 3s of inactivity.
 * - Returns the list of OTHER users currently typing in this conversation.
 */
export function useTypingPresence({
  conversationId,
  currentUserId,
  currentUserName,
}: UseTypingPresenceOptions) {
  const [typingUsers, setTypingUsers] = useState<TypingUser[]>([]);
  const [contactPresence, setContactPresence] = useState<ContactPresence | null>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const stopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isTypingRef = useRef(false);

  // Setup presence channel
  useEffect(() => {
    if (!conversationId || !currentUserId) {
      setTypingUsers([]);
      setContactPresence(null);
      return;
    }

    const channel = supabase.channel(`typing:${conversationId}`, {
      config: { presence: { key: currentUserId } },
    });

    channel
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState<TypingUser>();
        const others: TypingUser[] = [];
        for (const key in state) {
          const presences = state[key];
          presences.forEach((p) => {
            if (p.user_id !== currentUserId) {
              others.push(p);
            }
          });
        }
        setTypingUsers(others);
      })
      .on('broadcast', { event: 'contact_presence' }, (msg) => {
        // Received from UazAPI webhook: contact (the real WhatsApp user) is typing
        const payload = msg.payload as {
          contact_id: string;
          is_typing: boolean;
          state: string;
          timestamp: number;
        };
        if (!payload) return;
        setContactPresence({
          contact_id: payload.contact_id,
          is_typing: payload.is_typing,
          state: payload.state,
          expires_at: Date.now() + 5000, // contact presence TTL: 5s
        });
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await channel.track({
            user_id: currentUserId,
            user_name: currentUserName || 'Atendente',
            started_at: 0,
          });
        }
      });

    channelRef.current = channel;

    return () => {
      if (stopTimerRef.current) {
        clearTimeout(stopTimerRef.current);
        stopTimerRef.current = null;
      }
      supabase.removeChannel(channel);
      channelRef.current = null;
      isTypingRef.current = false;
    };
  }, [conversationId, currentUserId, currentUserName]);

  // Auto-expire contact presence after TTL
  useEffect(() => {
    if (!contactPresence) return;
    const remaining = contactPresence.expires_at - Date.now();
    if (remaining <= 0) {
      setContactPresence(null);
      return;
    }
    const timer = setTimeout(() => setContactPresence(null), remaining);
    return () => clearTimeout(timer);
  }, [contactPresence]);

  // Signal that the user is typing — debounced via TTL
  const signalTyping = useCallback(() => {
    const channel = channelRef.current;
    if (!channel || !currentUserId) return;

    // If not already typing, broadcast start
    if (!isTypingRef.current) {
      isTypingRef.current = true;
      channel.track({
        user_id: currentUserId,
        user_name: currentUserName || 'Atendente',
        started_at: Date.now(),
      });
    }

    // Reset auto-stop timer
    if (stopTimerRef.current) {
      clearTimeout(stopTimerRef.current);
    }
    stopTimerRef.current = setTimeout(() => {
      isTypingRef.current = false;
      channel.track({
        user_id: currentUserId,
        user_name: currentUserName || 'Atendente',
        started_at: 0,
      });
    }, 3000);
  }, [currentUserId, currentUserName]);

  // Explicitly stop typing (e.g., after sending message)
  const stopTyping = useCallback(() => {
    const channel = channelRef.current;
    if (!channel || !currentUserId) return;
    if (stopTimerRef.current) {
      clearTimeout(stopTimerRef.current);
      stopTimerRef.current = null;
    }
    isTypingRef.current = false;
    channel.track({
      user_id: currentUserId,
      user_name: currentUserName || 'Atendente',
      started_at: 0,
    });
  }, [currentUserId, currentUserName]);

  // Filter team members with active typing state
  const activeTypers = typingUsers.filter(
    (u) => u.started_at > 0 && Date.now() - u.started_at < 5000
  );

  // Contact is typing if the broadcast is fresh and is_typing=true
  const isContactTyping = !!contactPresence?.is_typing;

  return {
    typingUsers: activeTypers,
    signalTyping,
    stopTyping,
    isAnyoneTyping: activeTypers.length > 0 || isContactTyping,
    isContactTyping,
    contactPresenceState: contactPresence?.state ?? null,
  };
}

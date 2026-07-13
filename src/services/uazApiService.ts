import { supabase } from '@/integrations/supabase/client';

interface UazChatDetails {
  id: string;
  wa_fastid: string;
  wa_chatid: string;
  wa_archived: boolean;
  wa_contactName: string;
  wa_name: string;
  name: string;
  image: string;
  imagePreview: string;
  wa_ephemeralExpiration: number;
  wa_isBlocked: boolean;
  wa_isGroup: boolean;
  wa_isGroup_admin: boolean;
  wa_isGroup_announce: boolean;
  wa_isGroup_community: boolean;
  wa_isGroup_member: boolean;
  wa_isPinned: boolean;
  wa_label: string;
  wa_lastMessageTextVote: string;
  wa_lastMessageType: string;
  wa_lastMsgTimestamp: number;
  wa_lastMessageSender: string;
  wa_muteEndTime: number;
  owner: string;
  wa_unreadCount: number;
  phone: string;
  wa_common_groups: string;
  lead_name: string;
  lead_fullName: string;
  lead_email: string;
  lead_personalid: string;
  lead_status: string;
  lead_tags: string;
  lead_notes: string;
  lead_isTicketOpen: boolean;
  lead_assignedAttendant_id: string;
  lead_kanbanOrder: number;
  chatbot_agentResetMemoryAt: number;
  chatbot_lastTrigger_id: string;
  chatbot_lastTriggerAt: number;
  chatbot_disableUntil: number;
  created: string;
  updated: string;
}

/**
 * Circuit-breaker state per channel. Fase 82-02: this NO LONGER holds the channel
 * token/config — the token never reaches the browser. We only track the "disconnected"
 * cooldown and the instance name (for UX), both derived from the uazapi-fetch edge response.
 */
interface ChannelState {
  disconnectedUntil: number | null; // circuit breaker: skip requests until this timestamp
  instanceName?: string;
}

/**
 * UazAPI service — multi-tenant aware.
 *
 * Fase 82-02: ALL UazAPI HTTP calls run server-side via the `uazapi-fetch` edge function.
 * The browser never receives or uses the instance token. This service only orchestrates
 * caching, the "disconnected" circuit breaker and routing by channel_id.
 *
 * Key design decisions:
 * 1. Per-channel routing — each org/channel has its own instance. The channel_id is required;
 *    guessing the "first active" channel silently routes requests across tenants.
 * 2. Circuit breaker for "WhatsApp disconnected" — when the edge reports it, skip that channel
 *    for 5 minutes instead of bombing the API.
 * 3. Per-channel cache — avatar/chat data is specific to the WhatsApp instance that fetched it.
 * 4. Honest logging — transient errors are warned, hard errors are errored. No fake fallback.
 */
type DisconnectListener = (info: { channelId: string; instanceName?: string }) => void;

/**
 * Discriminated result for avatar fetch. This lets callers distinguish between:
 * - `found`     -> has a valid URL, cache positively
 * - `no_photo`  -> UazAPI confirmed the contact exists but has no profile photo, cache negatively
 * - `unavailable` -> transient failure (network, 5xx, circuit breaker, disconnected) — DO NOT cache,
 *                   or we poison the DB with a 24h negative-cache window and block recovery
 */
export type AvatarFetchResult =
  | { status: 'found'; url: string }
  | { status: 'no_photo' }
  | { status: 'unavailable' };

class UazApiService {
  private channelStates = new Map<string, ChannelState>(); // key: channel_id
  private chatCache = new Map<string, { data: UazChatDetails; timestamp: number }>(); // key: channel_id + phone
  private disconnectListeners = new Set<DisconnectListener>();
  private alertedChannels = new Set<string>(); // avoid spamming toasts for the same channel
  private readonly CACHE_DURATION = 5 * 60 * 1000; // 5 minutos
  private readonly DISCONNECT_COOLDOWN = 5 * 60 * 1000; // 5 min backoff for disconnected instances

  /**
   * Subscribe to "channel disconnected" events. The callback is invoked once per channel
   * per session when we first detect that WhatsApp is disconnected for that instance.
   */
  onDisconnect(listener: DisconnectListener): () => void {
    this.disconnectListeners.add(listener);
    return () => this.disconnectListeners.delete(listener);
  }

  private emitDisconnect(channelId: string, instanceName?: string) {
    if (this.alertedChannels.has(channelId)) return;
    this.alertedChannels.add(channelId);
    this.disconnectListeners.forEach((listener) => {
      try {
        listener({ channelId, instanceName });
      } catch (err) {
        console.error('Disconnect listener error:', err);
      }
    });
  }

  /**
   * Check if a channel is in the "disconnected" cooldown.
   * When the edge reported "WhatsApp disconnected", we skip requests to it for 5 min.
   */
  private isChannelDisconnected(channelId: string): boolean {
    const state = this.channelStates.get(channelId);
    if (!state?.disconnectedUntil) return false;
    if (Date.now() > state.disconnectedUntil) {
      // Cooldown expired — try again
      state.disconnectedUntil = null;
      return false;
    }
    return true;
  }

  private markChannelDisconnected(channelId: string, instanceName?: string) {
    const state = this.channelStates.get(channelId);
    if (state) {
      state.disconnectedUntil = Date.now() + this.DISCONNECT_COOLDOWN;
      if (instanceName) state.instanceName = instanceName;
    } else {
      this.channelStates.set(channelId, {
        disconnectedUntil: Date.now() + this.DISCONNECT_COOLDOWN,
        instanceName,
      });
    }
  }

  private rememberInstanceName(channelId: string, instanceName?: string) {
    if (!instanceName) return;
    const state = this.channelStates.get(channelId);
    if (state) state.instanceName = instanceName;
    else this.channelStates.set(channelId, { disconnectedUntil: null, instanceName });
  }

  private formatPhoneNumber(phone: string): string {
    const cleanPhone = phone.replace(/\D/g, '');
    if (!cleanPhone.startsWith('55') && cleanPhone.length >= 10) {
      return '55' + cleanPhone;
    }
    return cleanPhone;
  }

  /**
   * Fase 82-02: invoke the `uazapi-fetch` edge (server-side UazAPI read). The token stays
   * server-side. Returns the chat details (full payload) or null, and whether the instance
   * is disconnected (opens the circuit breaker). Mirrors the old client-side error handling.
   */
  private async invokeFetch(
    phone: string,
    channelId: string
  ): Promise<{ data: UazChatDetails | null; disconnected: boolean }> {
    try {
      const { data: resp, error } = await supabase.functions.invoke('uazapi-fetch', {
        body: { channel_id: channelId, action: 'chat_details', phone, preview: true },
      });

      if (error) {
        console.warn(`[UazAPI] uazapi-fetch invoke error for channel ${channelId}:`, error.message);
        return { data: null, disconnected: false };
      }

      const r = resp as {
        ok?: boolean;
        data?: UazChatDetails;
        reason?: string;
        instance_name?: string;
      } | null;

      if (!r || r.ok !== true) {
        if (r?.reason === 'disconnected') {
          console.warn(
            `[UazAPI] Channel ${channelId} (${r.instance_name || 'unknown'}) WhatsApp disconnected. ` +
              `Skipping requests for ${Math.round(this.DISCONNECT_COOLDOWN / 1000)}s. ` +
              `Reconecte a instancia no painel UazAPI.`
          );
          this.markChannelDisconnected(channelId, r.instance_name);
          this.emitDisconnect(channelId, r.instance_name);
          return { data: null, disconnected: true };
        }
        // transient / unavailable — do not cache, do not open breaker
        return { data: null, disconnected: false };
      }

      this.rememberInstanceName(channelId, r.instance_name);
      return { data: r.data ?? null, disconnected: false };
    } catch (error) {
      console.error('[UazAPI] Network error invoking uazapi-fetch:', error);
      return { data: null, disconnected: false };
    }
  }

  /**
   * Fetch chat details for a phone number via the SPECIFIC channel that owns the contact.
   * The channelId is required — without it we'd guess the wrong instance in multi-tenant setups.
   */
  async getChatDetails(
    phone: string,
    channelId: string,
    useCache = true
  ): Promise<UazChatDetails | null> {
    if (!channelId) {
      console.warn('getChatDetails called without channelId — cannot route multi-tenant');
      return null;
    }

    // Circuit breaker: skip if this channel's WhatsApp is known to be disconnected
    if (this.isChannelDisconnected(channelId)) {
      return null;
    }

    const formattedPhone = this.formatPhoneNumber(phone);
    const cacheKey = `${channelId}:${formattedPhone}`;

    if (useCache && this.chatCache.has(cacheKey)) {
      const cached = this.chatCache.get(cacheKey)!;
      if (Date.now() - cached.timestamp < this.CACHE_DURATION) {
        return cached.data;
      }
      this.chatCache.delete(cacheKey);
    }

    const { data } = await this.invokeFetch(phone, channelId);
    if (!data) return null;

    this.chatCache.set(cacheKey, { data, timestamp: Date.now() });
    return data;
  }

  async updateContactWithUazData(
    contactId: string,
    phone: string,
    channelId: string
  ): Promise<boolean> {
    try {
      const uazData = await this.getChatDetails(phone, channelId);
      if (!uazData) return false;

      const { error } = await supabase
        .from('contacts_crmecoup')
        .update({
          avatar_url: uazData.image,
          avatar_preview_url: uazData.imagePreview,
          avatar_cached_at: new Date().toISOString(),
          uaz_wa_chatid: uazData.wa_chatid,
          uaz_data_cached_at: new Date().toISOString(),
          name: uazData.wa_contactName || uazData.wa_name || uazData.name,
        })
        .eq('id', contactId);

      if (error) {
        console.error('Error updating contact with UAZ data:', error);
        return false;
      }

      return true;
    } catch (error) {
      console.error('Error in updateContactWithUazData:', error);
      return false;
    }
  }

  async getContactAvatar(phone: string, channelId: string): Promise<string | null> {
    const uazData = await this.getChatDetails(phone, channelId);
    return uazData?.imagePreview || uazData?.image || null;
  }

  /**
   * Fetch an avatar with explicit status so callers can decide whether the null result
   * is a "real no photo" or an "error/unavailable" (which should NOT poison the cache).
   *
   * IMPORTANT: this returns `unavailable` for circuit-breaker skips, disconnected, transient
   * and network errors. Only `found` and `no_photo` represent *confirmed* states from UazAPI.
   *
   * Fase 82-02: routes through the same edge + shared chatCache as getChatDetails.
   */
  async fetchAvatar(phone: string, channelId: string): Promise<AvatarFetchResult> {
    if (!channelId) {
      console.warn('fetchAvatar called without channelId — cannot route multi-tenant');
      return { status: 'unavailable' };
    }

    if (this.isChannelDisconnected(channelId)) {
      return { status: 'unavailable' };
    }

    const formattedPhone = this.formatPhoneNumber(phone);
    const cacheKey = `${channelId}:${formattedPhone}`;

    // Check in-memory cache for a recent successful fetch
    const cached = this.chatCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < this.CACHE_DURATION) {
      const url = cached.data.imagePreview || cached.data.image || '';
      return url ? { status: 'found', url } : { status: 'no_photo' };
    }

    const { data } = await this.invokeFetch(phone, channelId);
    if (!data) return { status: 'unavailable' };

    this.chatCache.set(cacheKey, { data, timestamp: Date.now() });
    const url = data.imagePreview || data.image || '';
    return url ? { status: 'found', url } : { status: 'no_photo' };
  }

  clearCache() {
    this.chatCache.clear();
    // Preserve channel states but reset circuit breakers
    for (const state of this.channelStates.values()) {
      state.disconnectedUntil = null;
    }
  }

  /**
   * Check if a specific channel is currently in disconnected state.
   * Useful for UI badges/notifications.
   */
  getChannelStatus(channelId: string): 'connected' | 'disconnected' | 'unknown' {
    const state = this.channelStates.get(channelId);
    if (!state) return 'unknown';
    if (state.disconnectedUntil && Date.now() < state.disconnectedUntil) {
      return 'disconnected';
    }
    return 'connected';
  }
}

// Singleton instance
export const uazApiService = new UazApiService();

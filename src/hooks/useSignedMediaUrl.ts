import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';

/**
 * Fase 83-01: resolve a URL de mídia de uma mensagem via edge `media-signed-url`
 * (signed URL server-side, autorizada por org da mensagem). O token/segredo nunca
 * vai ao browser e o bucket pode ser privado.
 *
 * Tolerante: enquanto o bucket é público, o `media_url` legado segue funcionando como
 * fallback (sem flash) até o signed URL resolver. Cache em memória por message_id.
 */
const cache = new Map<string, { url: string; expiresAt: number }>();
const TTL_REFRESH_MS = 55 * 60 * 1000; // renova ~5min antes do TTL de 1h da edge
const CACHE_MAX = 500; // teto p/ evitar crescimento ilimitado em inbox de uso intenso

function cacheSet(messageId: string, url: string) {
  // Evict mais antigo (Map preserva ordem de inserção) ao atingir o teto.
  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(messageId, { url, expiresAt: Date.now() + TTL_REFRESH_MS });
}

/**
 * Limpa o cache de signed URLs. Chamar em logout / troca de org para não servir
 * URL assinada de uma sessão anterior. (Chaves são UUID de mensagem; colisão entre
 * orgs é improvável, mas o clear explícito fecha a janela.)
 */
export function clearSignedMediaCache() {
  cache.clear();
}

type MediaMessage = { id: string; media_url?: string | null };

export function useSignedMediaUrl(message: MediaMessage): {
  url: string | undefined;
  loading: boolean;
  error: boolean;
} {
  const hasMedia = !!message.media_url;
  const [url, setUrl] = useState<string | undefined>(() => cache.get(message.id)?.url);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!hasMedia) {
      setUrl(undefined);
      return;
    }

    const cached = cache.get(message.id);
    if (cached && cached.expiresAt > Date.now()) {
      setUrl(cached.url);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(false);

    supabase.functions
      .invoke('media-signed-url', { body: { message_id: message.id } })
      .then(({ data, error: err }) => {
        if (cancelled) return;
        const resolved = (data as { url?: string } | null)?.url;
        if (err || !resolved) {
          setError(true);
          return;
        }
        cacheSet(message.id, resolved);
        setUrl(resolved);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [message.id, hasMedia]);

  return { url, loading, error };
}

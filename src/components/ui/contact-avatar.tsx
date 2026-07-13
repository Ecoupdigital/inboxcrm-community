import React, { useState, useEffect, useCallback } from 'react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { uazApiService } from '@/services/uazApiService';
import { supabase } from '@/integrations/supabase/client';
import { cn } from '@/lib/utils';

type ImageLoadingStatus = 'idle' | 'loading' | 'loaded' | 'error';

interface ContactAvatarProps {
  contactId?: string;
  contactName?: string;
  contactPhone?: string;
  contactEmail?: string;
  contactInstagramId?: string;
  channelId?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  showOnlineStatus?: boolean;
  cachedAvatarUrl?: string;
  cachedPreviewUrl?: string;
  avatarCachedAt?: string;
  channelProvider?: string;
}

const sizeClasses = {
  sm: 'h-8 w-8',
  md: 'h-10 w-10',
  lg: 'h-12 w-12',
  xl: 'h-16 w-16',
};

export const ContactAvatar = React.memo(function ContactAvatar({
  contactId,
  contactName,
  contactPhone,
  contactEmail,
  contactInstagramId,
  channelId,
  size = 'md',
  className,
  showOnlineStatus = false,
  cachedAvatarUrl,
  cachedPreviewUrl,
  avatarCachedAt,
  channelProvider
}: ContactAvatarProps) {
  const [avatarUrl, setAvatarUrl] = useState<string | null>(cachedPreviewUrl || cachedAvatarUrl || null);
  const [isLoading, setIsLoading] = useState(false);
  const [shouldFetch, setShouldFetch] = useState(false);
  const [shouldFetchInstagram, setShouldFetchInstagram] = useState(false);
  const [fetchAttempted, setFetchAttempted] = useState(false);

  // Reset avatar when contact changes
  useEffect(() => {
    setAvatarUrl(cachedPreviewUrl || cachedAvatarUrl || null);
    setFetchAttempted(false); // Reset fetch attempt flag
  }, [cachedPreviewUrl, cachedAvatarUrl, contactId, contactPhone]);

  // Função para gerar iniciais do nome
  const getInitials = (name?: string, email?: string, phone?: string) => {
    if (name) {
      const names = name.trim().split(' ');
      if (names.length >= 2) {
        return (names[0].charAt(0) + names[names.length - 1].charAt(0)).toUpperCase();
      }
      return name.charAt(0).toUpperCase();
    }
    
    if (email) {
      return email.charAt(0).toUpperCase();
    }
    
    if (phone) {
      return phone.slice(-2);
    }
    
    return '?';
  };

  // Função para buscar avatar da API UAZ
  // IMPORTANTE: channelId e obrigatorio — sem ele nao da para rotear a requisicao
  // para o canal UazAPI correto em ambientes multi-tenant.
  const fetchAvatarFromUaz = async () => {
    if (!contactPhone || !channelId || isLoading || fetchAttempted) return;

    setIsLoading(true);
    setFetchAttempted(true);

    try {
      const result = await uazApiService.fetchAvatar(contactPhone, channelId);

      if (result.status === 'found') {
        setAvatarUrl(result.url);

        if (contactId) {
          await supabase
            .from('contacts_crmecoup')
            .update({
              avatar_preview_url: result.url,
              avatar_cached_at: new Date().toISOString(),
            })
            .eq('id', contactId);
        }
      } else if (result.status === 'no_photo') {
        // UazAPI confirmou: contato existe mas nao tem foto. Cache negativo legitimo.
        if (contactId) {
          await supabase
            .from('contacts_crmecoup')
            .update({
              avatar_cached_at: new Date().toISOString(),
              avatar_preview_url: null,
              avatar_url: null,
            })
            .eq('id', contactId);
        }
      }
      // result.status === 'unavailable' -> transiente (503/disconnected/network/etc).
      // NAO gravar cache negativo — isso bloquearia retry por 24h e pode poluir o banco
      // com um estado falso quando o problema for so temporario.
    } catch (error) {
      // Erros inesperados (nao tratados pelo service) — logar como warning
      console.warn('Unexpected error fetching UAZ avatar:', error);
    } finally {
      setIsLoading(false);
    }
  };

  // Função para buscar avatar do Instagram
  const fetchAvatarFromInstagram = async () => {
    if (!contactInstagramId || !channelId || isLoading || fetchAttempted) return;

    setIsLoading(true);
    setFetchAttempted(true);

    try {
      // Buscar access token do canal
      const { data: channel } = await supabase
        .from('channels_crmecoup')
        .select('config_json')
        .eq('id', channelId)
        .single();

      if (!(channel?.config_json as { access_token?: string })?.access_token) {
        console.error('No access_token found for Instagram channel');
        return;
      }

      const accessToken = (channel!.config_json as { access_token?: string }).access_token;

      // Buscar perfil do Instagram via Instagram Graph API
      const response = await fetch(
        `https://graph.instagram.com/${contactInstagramId}?fields=name,profile_pic&access_token=${accessToken}`
      );

      if (!response.ok) {
        const errorData = await response.json();
        console.error('Instagram API error:', errorData);

        // Se for erro 230 (consent required) ou 100 (campo não existe), é um User ID público (de comentário)
        // Não podemos buscar avatar, apenas marcar como tentado
        if (errorData.error?.code === 230 || errorData.error?.code === 100) {
          if (contactId) {
            await supabase
              .from('contacts_crmecoup')
              .update({
                avatar_cached_at: new Date().toISOString(),
              })
              .eq('id', contactId);
          }
        }
        return;
      }

      const data = await response.json();


      if (data.profile_pic) {
        setAvatarUrl(data.profile_pic);

        // Atualizar cache no banco
        if (contactId) {
          const { error: updateError } = await supabase
            .from('contacts_crmecoup')
            .update({
              avatar_preview_url: data.profile_pic,
              avatar_url: data.profile_pic,
              avatar_cached_at: new Date().toISOString(),
            })
            .eq('id', contactId);

          if (updateError) {
            console.error('Error updating contact avatar cache:', updateError);
          }
        }
      } else {
        // Marcar como "sem avatar" no cache
        if (contactId) {
          await supabase
            .from('contacts_crmecoup')
            .update({
              avatar_cached_at: new Date().toISOString(),
            })
            .eq('id', contactId);
        }
      }
    } catch (error) {
      console.error('Error fetching avatar from Instagram:', error);
    } finally {
      setIsLoading(false);
    }
  };

  // Verificar se deve buscar nova imagem
  useEffect(() => {
    // Só buscar se não tem avatar e não está carregando e ainda não tentou
    const shouldAttemptFetch = !avatarUrl && !isLoading && !fetchAttempted;

    if (shouldAttemptFetch) {
      // Verificar se já foi tentado recentemente usando avatar_cached_at
      const now = new Date().getTime();
      const oneDayInMs = 24 * 60 * 60 * 1000; // 24 horas
      const shouldSkipDueToCache = avatarCachedAt &&
                                   (now - new Date(avatarCachedAt).getTime()) < oneDayInMs;

      // Só tentar se não foi cached recentemente
      if (!shouldSkipDueToCache) {
        // Delay pequeno para evitar muitas requisições simultâneas
        const timer = setTimeout(() => {
          // Verificar qual provider e chamar função apropriada
          // channelId e OBRIGATORIO para ambos providers (multi-tenant routing)
          if ((channelProvider === 'Meta Business' || channelProvider === 'Instagram') && contactInstagramId && channelId) {
            setShouldFetchInstagram(true);
          } else if (channelProvider === 'UazAPI' && contactPhone && channelId) {
            setShouldFetch(true);
          }
        }, Math.random() * 2000); // 0-2 segundos de delay aleatório

        return () => clearTimeout(timer);
      }
    }
  }, [avatarUrl, contactPhone, contactInstagramId, channelId, isLoading, fetchAttempted, avatarCachedAt, channelProvider]);

  // Executar fetch do WhatsApp quando shouldFetch for true
  useEffect(() => {
    if (shouldFetch) {
      fetchAvatarFromUaz();
      setShouldFetch(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldFetch]);

  // Executar fetch do Instagram quando shouldFetchInstagram for true
  useEffect(() => {
    if (shouldFetchInstagram) {
      fetchAvatarFromInstagram();
      setShouldFetchInstagram(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldFetchInstagram]);

  // When image fails to load (e.g. expired WhatsApp CDN 403), clear the URL
  // so subsequent re-renders don't keep retrying the broken URL.
  const handleLoadingStatusChange = useCallback((status: ImageLoadingStatus) => {
    if (status === 'error' && avatarUrl) {
      setAvatarUrl(null);
    }
  }, [avatarUrl]);

  const initials = getInitials(contactName, contactEmail, contactPhone);

  return (
    <div className={cn('relative', className)}>
      <Avatar className={cn(sizeClasses[size], isLoading && 'opacity-50')}>
        <AvatarImage
          src={avatarUrl || undefined}
          alt={contactName || contactEmail || contactPhone || 'Avatar'}
          onLoadingStatusChange={handleLoadingStatusChange}
        />
        <AvatarFallback className="text-xs font-medium bg-muted text-primary-accessible">
          {initials}
        </AvatarFallback>
      </Avatar>
      
      {/* Loading indicator */}
      {isLoading && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
        </div>
      )}
      
      {/* Online status indicator (placeholder for future implementation) */}
      {showOnlineStatus && (
        <div className="absolute -bottom-1 -right-1 w-3 h-3 bg-green-500 border-2 border-white rounded-full" />
      )}

      {/* Channel badge */}
      {channelProvider && (
        <div className="absolute -bottom-0.5 -right-0.5 w-5 h-5 bg-white rounded-full flex items-center justify-center border border-gray-200">
          {channelProvider === 'UazAPI' && (
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="#25D366">
              <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/>
            </svg>
          )}
          {(channelProvider === 'Meta Business' || channelProvider === 'Instagram') && (
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill={`url(#ig-grad-${contactId?.slice(0,8) || 'x'})`}>
              <defs>
                <linearGradient id={`ig-grad-${contactId?.slice(0,8) || 'x'}`} x1="0%" y1="100%" x2="100%" y2="0%">
                  <stop offset="0%" style={{stopColor: '#FED373', stopOpacity: 1}} />
                  <stop offset="15%" style={{stopColor: '#F15245', stopOpacity: 1}} />
                  <stop offset="50%" style={{stopColor: '#D92E7F', stopOpacity: 1}} />
                  <stop offset="85%" style={{stopColor: '#9B36B7', stopOpacity: 1}} />
                  <stop offset="100%" style={{stopColor: '#515ECF', stopOpacity: 1}} />
                </linearGradient>
              </defs>
              <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/>
            </svg>
          )}
        </div>
      )}
    </div>
  );
}, (prev, next) =>
  prev.contactId === next.contactId &&
  prev.cachedPreviewUrl === next.cachedPreviewUrl &&
  prev.cachedAvatarUrl === next.cachedAvatarUrl &&
  prev.channelId === next.channelId &&
  prev.size === next.size &&
  prev.showOnlineStatus === next.showOnlineStatus &&
  prev.channelProvider === next.channelProvider
);

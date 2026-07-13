import { useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

const URL_REGEX = /https?:\/\/[^\s<>"{}|\\^`[\]]+/gi;

// File extensions that are media, not HTML pages — skip unfurling
const MEDIA_EXTENSIONS = new Set([
  '.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.svg',
  '.mp4', '.avi', '.mov', '.wmv', '.mkv', '.webm',
  '.mp3', '.wav', '.ogg', '.aac', '.m4a', '.opus', '.flac',
  '.pdf',
]);

function extractUrls(text: string): string[] {
  const matches = text.match(URL_REGEX);
  if (!matches) return [];

  return matches
    .filter((url) => {
      try {
        const pathname = new URL(url).pathname.toLowerCase();
        return !MEDIA_EXTENSIONS.has(
          pathname.slice(pathname.lastIndexOf('.'))
        );
      } catch {
        return false;
      }
    })
    .slice(0, 3);
}

export function useLinkPreview() {
  const { currentOrganization } = useOrganizationContext();
  const processedRef = useRef<Set<string>>(new Set());

  const triggerUnfurl = useCallback(
    (messageId: string, body: string) => {
      if (!body || !currentOrganization?.id) return;
      if (processedRef.current.has(messageId)) return;

      const urls = extractUrls(body);
      if (urls.length === 0) return;

      processedRef.current.add(messageId);

      // Fire-and-forget: realtime subscription in useMessages will pick up the DB update
      supabase.functions
        .invoke('link-preview-unfurl', {
          body: {
            message_id: messageId,
            urls,
            org_id: currentOrganization.id,
          },
        })
        .catch((err) => {
          console.warn('[LinkPreview] unfurl failed:', err);
          processedRef.current.delete(messageId); // allow retry
        });
    },
    [currentOrganization?.id]
  );

  return { triggerUnfurl };
}

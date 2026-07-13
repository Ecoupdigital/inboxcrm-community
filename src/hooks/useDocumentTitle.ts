import { useEffect } from 'react';

/**
 * Set the document title for the current page.
 * Format: "{page} | InboxCRM" (or just "InboxCRM" if page is empty).
 *
 * Usage:
 *   useDocumentTitle('Inbox');     // → "Inbox | InboxCRM"
 *   useDocumentTitle('');          // → "InboxCRM"
 */
export function useDocumentTitle(page: string, suffix = 'InboxCRM') {
  useEffect(() => {
    const previous = document.title;
    document.title = page ? `${page} | ${suffix}` : suffix;
    return () => {
      document.title = previous;
    };
  }, [page, suffix]);
}

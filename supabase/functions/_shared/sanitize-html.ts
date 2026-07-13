/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
/**
 * Remove all HTML tags from a string, preserving text content.
 * Used to prevent XSS via AI tool inputs (create_contact, update_contact).
 */
export function stripHtmlTags(value: string): string {
  if (typeof value !== 'string') return value;
  // Remove HTML tags, decode common entities, trim whitespace
  return value
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

/**
 * Recursively strip HTML tags from all string values in an object.
 * Handles nested objects and arrays.
 */
export function sanitizeObject<T>(obj: T): T {
  if (typeof obj === 'string') return stripHtmlTags(obj) as unknown as T;
  if (Array.isArray(obj)) return obj.map(sanitizeObject) as unknown as T;
  if (obj !== null && typeof obj === 'object') {
    const result: any = {};
    for (const [key, value] of Object.entries(obj)) {
      result[key] = sanitizeObject(value);
    }
    return result as T;
  }
  return obj;
}

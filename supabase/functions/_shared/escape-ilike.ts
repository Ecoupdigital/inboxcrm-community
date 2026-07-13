// supabase/functions/_shared/escape-ilike.ts

/**
 * Escape special characters for PostgreSQL ILIKE patterns.
 * Prevents users from injecting % or _ wildcards into search terms.
 */
export function escapeIlike(input: string): string {
  return input
    .replace(/\\/g, '\\\\')  // escape backslash first
    .replace(/%/g, '\\%')     // escape %
    .replace(/_/g, '\\_');     // escape _
}

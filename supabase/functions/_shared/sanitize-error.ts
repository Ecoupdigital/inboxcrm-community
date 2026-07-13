// supabase/functions/_shared/sanitize-error.ts

/**
 * Sanitize error for client response.
 * Removes stack traces, internal paths, and sensitive details.
 * Returns a safe generic message for unknown errors.
 */

const SAFE_ERROR_PATTERNS: Array<{ pattern: RegExp; message: string }> = [
  { pattern: /not found/i, message: 'Resource not found' },
  { pattern: /unauthorized|unauthenticated/i, message: 'Unauthorized' },
  { pattern: /forbidden|not allowed/i, message: 'Forbidden' },
  { pattern: /invalid.*param|missing.*field|required/i, message: 'Invalid request parameters' },
  // Portuguese validation messages (from ai-function-executor)
  { pattern: /obrigat[oó]rio/i, message: 'Required field is missing' },
  { pattern: /n[aã]o encontrad[oa]/i, message: 'Resource not found' },
  { pattern: /deve ser.*(?:n[uú]mero|>=|maior|menor|entre)/i, message: 'Invalid value' },
  { pattern: /inv[aá]lid[oa]/i, message: 'Invalid input' },
  { pattern: /tags?\s*html/i, message: 'Invalid characters in input' },
  // Postgres-specific error patterns (more specific, matched before generic duplicates)
  { pattern: /invalid input syntax for type uuid/i, message: 'Invalid ID format' },
  { pattern: /invalid input syntax/i, message: 'Invalid input format' },
  { pattern: /violates check constraint/i, message: 'Value out of allowed range' },
  { pattern: /violates foreign key constraint/i, message: 'Referenced resource not found' },
  { pattern: /violates unique constraint/i, message: 'Resource already exists' },
  { pattern: /violates not-null constraint/i, message: 'Required field is missing' },
  { pattern: /value too long for type/i, message: 'Value exceeds maximum length' },
  { pattern: /null value in column/i, message: 'Required field is missing' },
  // Generic duplicate/unique pattern (after Postgres-specific ones)
  { pattern: /duplicate|already exists|unique/i, message: 'Resource already exists' },
  { pattern: /timeout|timed out/i, message: 'Request timed out' },
];

export function sanitizeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);

  // Check if it matches a known safe pattern
  for (const { pattern, message: safeMessage } of SAFE_ERROR_PATTERNS) {
    if (pattern.test(message)) {
      return safeMessage;
    }
  }

  // For API errors from providers (OpenAI, Claude), pass through the message
  // as it's already user-facing (e.g., "Rate limit exceeded")
  if (/api error|rate limit/i.test(message)) {
    // Strip any path/stack info that might be appended
    return message.split('\n')[0].substring(0, 200);
  }

  // Default: generic message (don't leak internals)
  return 'An internal error occurred';
}

/**
 * Log error details server-side (for debugging) while returning sanitized version.
 * Usage:
 *   const safeMsg = logAndSanitize('ai-chat-with-tools', error);
 *   return new Response(JSON.stringify({ error: safeMsg }), { status: 500 });
 */
export function logAndSanitize(context: string, error: unknown): string {
  console.error(`[${context}]`, error instanceof Error ? error.message : error);
  if (error instanceof Error && error.stack) {
    console.error(`[${context}] Stack:`, error.stack);
  }
  return sanitizeError(error);
}

/**
 * Fase 74-04: ao duplicar OU importar um nó, segredos/identificadores únicos não
 * podem ser copiados verbatim. O `webhook_id` do trigger webhook é resolvido com
 * `.single()` na edge function `automation-webhook`; dois nós com o mesmo id quebram
 * o lookup. Regenera esses campos no config copiado.
 */
export function regenerateNodeSecrets(
  config: Record<string, unknown> | null | undefined,
  subtype: string,
): Record<string, unknown> {
  const next = { ...(config || {}) };
  if (subtype === 'webhook' && next.webhook_id) {
    next.webhook_id =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
  }
  return next;
}

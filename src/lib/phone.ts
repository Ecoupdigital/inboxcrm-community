/**
 * Helpers de telefone compartilhados.
 * Espelha a lógica SQL de normalize_phone_e164 (migration 72-01).
 */

/**
 * Normaliza para E.164 (só dígitos, sem '+'), default DDI Brasil (55).
 * Espelha public.normalize_phone_e164 do PostgreSQL.
 *
 * Exemplos:
 *   normalizePhoneE164('(51) 99999-9999') === '5551999999999'
 *   normalizePhoneE164('5551999999999')   === '5551999999999'  // idempotente
 *   normalizePhoneE164('+55 51 99999-9999') === '5551999999999'
 *   normalizePhoneE164('11 3333-4444')    === '551133334444'   // fixo 10 dígitos
 *   normalizePhoneE164(null)              === null
 *   normalizePhoneE164('')               === null
 */
export function normalizePhoneE164(
  raw: string | null | undefined,
  defaultDdi = '55'
): string | null {
  if (raw == null) return null;
  const d = String(raw).replace(/\D/g, '');
  if (d === '') return null;
  // Já tem o DDI (12 = fixo internacional, 13 = celular internacional BR)
  if ((d.length === 12 || d.length === 13) && d.startsWith(defaultDdi)) return d;
  // Número local sem DDI: fixo (10) ou celular (11)
  if (d.length === 10 || d.length === 11) return defaultDdi + d;
  // Internacional sem ser BR, ou já com DDI diferente — retorna os dígitos como estão
  return d;
}

/**
 * Formata um número E.164 (ou dígitos crus) para exibição amigável (BR).
 * Move a lógica de formatPhone() que estava em ContactsTableView.tsx.
 *
 * Exemplos:
 *   formatPhoneDisplay('5551999999999') === '+55 (51) 99999-9999'
 *   formatPhoneDisplay('551133334444')  === '+55 (11) 3333-4444'
 *   formatPhoneDisplay(null)            === '-'
 */
export function formatPhoneDisplay(phone: string | null | undefined): string {
  if (!phone) return '-';
  const d = phone.replace(/\D/g, '');
  if (d.length === 13) return `+${d.slice(0, 2)} (${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}`;
  if (d.length === 12) return `+${d.slice(0, 2)} (${d.slice(2, 4)}) ${d.slice(4, 8)}-${d.slice(8)}`;
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return phone;
}

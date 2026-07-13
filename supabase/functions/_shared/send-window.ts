/**
 * send-window.ts — modulo compartilhado de janela de envio (quiet hours)
 *
 * Extraido de automation-executor/index.ts (logica de business_hours) e
 * campaigns-process/index.ts (isWithinSendWindow inline).
 *
 * Exporta `isWithinSendWindow(win, orgTimezone)`:
 *   - win === null/undefined → true (sem janela = qualquer horario)
 *   - win com hour_start/hour_end e days_of_week (0=Dom, 6=Sab)
 *   - timezone no proprio win > orgTimezone > 'America/Sao_Paulo'
 */

export interface SendWindow {
  /** Hora de inicio (HH:MM ou H:MM) */
  hour_start?: string;
  /** Hora de fim (HH:MM ou H:MM), exclusivo: envio ocorre ate < end */
  hour_end?: string;
  /** Dias da semana permitidos: 0=Dom, 1=Seg, ..., 6=Sab */
  days_of_week?: number[];
  /** Timezone IANA, ex: 'America/Sao_Paulo'. Sobrepoe orgTimezone. */
  timezone?: string;
}

/**
 * Parseia "HH:MM" ou "H:MM" para minutos desde meia-noite.
 * Retorna 0 em caso de formato invalido.
 */
export function parseHHMM(raw: unknown): number {
  const s = String(raw ?? '').trim();
  const m = s.match(/^(\d{1,2})(?::(\d{1,2}))?$/);
  if (!m) return 0;
  return Math.min(23, parseInt(m[1], 10)) * 60 + Math.min(59, m[2] ? parseInt(m[2], 10) : 0);
}

/**
 * Retorna { day, hour, minute } no timezone especificado.
 * day: 0=Dom, 1=Seg, ..., 6=Sab (alinhado com `days_of_week`)
 */
export function getZonedNowParts(timeZone: string): { day: number; hour: number; minute: number } {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
  const parts = Object.fromEntries(
    fmt.formatToParts(new Date()).map((p) => [p.type, p.value]),
  );
  const dayMap: Record<string, number> = {
    Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6,
  };
  return {
    day: dayMap[parts.weekday] ?? 0,
    hour: parseInt(parts.hour, 10) % 24,
    minute: parseInt(parts.minute, 10),
  };
}

/**
 * Avalia se o momento atual esta dentro da janela de envio.
 *
 * @param win - Configuracao da janela (null = sem janela = sempre permitido)
 * @param orgTimezone - Timezone da org (fallback para 'America/Sao_Paulo')
 * @returns true se dentro da janela (ou sem janela), false se fora
 */
export function isWithinSendWindow(
  win: SendWindow | Record<string, unknown> | null | undefined,
  orgTimezone?: string,
): boolean {
  if (!win) return true; // NULL = sem janela = qualquer horario

  const tz =
    (win as SendWindow).timezone ??
    orgTimezone ??
    'America/Sao_Paulo';

  const now = getZonedNowParts(tz);

  // Checagem de dia da semana
  const days = (win as SendWindow).days_of_week;
  if (days && days.length > 0 && !days.includes(now.day)) return false;

  // Checagem de horario: nowMin deve ser >= start e < end
  const startMin = parseHHMM((win as SendWindow).hour_start ?? '00:00');
  const endMin = parseHHMM((win as SendWindow).hour_end ?? '23:59');
  const nowMin = now.hour * 60 + now.minute;

  return nowMin >= startMin && nowMin < endMin;
}

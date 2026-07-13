// Helper puro (sem I/O) do import incremental do Omie (Fase 93-04).
//
// Decide a janela de datas ("de quando pra ca puxar pedidos") que alimenta o
// filtro de data do ListarPedidos: se ja importou antes, volta alguns dias
// (bufferDays) a partir da ultima importacao pra nao perder pedido alterado
// bem no limite entre duas execucoes do cron; se nunca importou, usa uma
// janela inicial larga (fallbackDays) a partir de hoje.
//
// Toda aritmetica de data e feita em UTC (Date.UTC + getUTC*/setUTCDate) pra
// nao sofrer drift de timezone do runtime (Deno na edge roda em UTC, mas o
// vitest local pode nao rodar).

function toISODateOnly(iso: string): string {
  // Aceita tanto 'YYYY-MM-DD' quanto timestamp ISO completo ('...T12:00:00Z');
  // os 10 primeiros chars sao sempre a data em ambos os formatos.
  return iso.slice(0, 10);
}

function subtractDaysUTC(isoDateOnly: string, days: number): string {
  const [y, m, d] = isoDateOnly.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() - days);
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/** 'YYYY-MM-DD' (ou prefixo de ISO completo) -> 'DD/MM/YYYY' (formato Omie). */
export function toDDMMYYYY(iso: string): string {
  const [y, m, d] = toISODateOnly(iso).split('-');
  return `${d}/${m}/${y}`;
}

export interface IncrementalWindowOptions {
  /** Dias de buffer recuados a partir da ultima importacao. Default 2. */
  bufferDays?: number;
  /** Janela inicial (dias) quando nunca importou antes. Default 30. */
  fallbackDays?: number;
}

export interface IncrementalWindow {
  /** Data "de" no formato Omie (DD/MM/YYYY), pra usar em opts.registroDe do listarPedidos. */
  registroDe: string;
}

/**
 * Computa a janela de datas do import incremental.
 *
 * @param lastImportAtISO timestamp ISO da ultima importacao de pedidos
 *   (omie_integrations_crmecoup.last_orders_import_at), ou null se nunca
 *   importou.
 * @param todayISO data de hoje em 'YYYY-MM-DD' (o caller decide a fonte,
 *   normalmente `new Date().toISOString().slice(0, 10)`).
 */
export function computeIncrementalWindow(
  lastImportAtISO: string | null,
  todayISO: string,
  opts?: IncrementalWindowOptions,
): IncrementalWindow {
  const bufferDays = opts?.bufferDays ?? 2;
  const fallbackDays = opts?.fallbackDays ?? 30;

  const baseDateOnly = lastImportAtISO
    ? subtractDaysUTC(toISODateOnly(lastImportAtISO), bufferDays)
    : subtractDaysUTC(toISODateOnly(todayISO), fallbackDays);

  return { registroDe: toDDMMYYYY(baseDateOnly) };
}

// ============================================================
// Cursor resumivel + budget de wall-clock (Fase 108)
// ============================================================

/** Folga de tempo por invocacao do incremental: para de paginar ~120s antes
 * do idle timeout de 150s do edge, persiste o cursor e retoma no proximo run. */
export const INCREMENTAL_BUDGET_MS = 120_000;

/** true quando o budget de wall-clock acabou (relogio injetado por parametro). */
export function budgetExhausted(nowMs: number, deadlineMs: number): boolean {
  return nowMs >= deadlineMs;
}

/** Maior 'YYYY-MM-DD' de uma lista (comparacao lexicografica = cronologica).
 * null quando a lista e vazia. Ignora strings vazias. */
export function maxDateISO(dates: string[]): string | null {
  let max: string | null = null;
  for (const d of dates) {
    if (!d) continue;
    if (max === null || d > max) max = d;
  }
  return max;
}

export interface CursorAdvanceInput {
  /** true se o loop paginou ate totalPages (janela inteira coberta neste run). */
  finished: boolean;
  /** Datas de REGISTRO (dInc, 'YYYY-MM-DD') VISTAS em paginas TOTALMENTE
   * processadas neste run - inclui pedidos pulados por dedup/B2C. NUNCA
   * inclui data_previsao. O caller (108-04) exclui a pagina cortada pelo deadline. */
  seenRegistrationDates: string[];
  /** Valor atual de last_orders_import_at (ISO), ou null se nunca importou. */
  previousCursorISO: string | null;
  /** Timestamp ISO completo "agora" (o caller decide a fonte). */
  nowISO: string;
  /** Hoje em 'YYYY-MM-DD' (teto do cursor; o caller decide a fonte). */
  todayISO: string;
}

export interface CursorAdvanceResult {
  /** Valor a gravar em last_orders_import_at, ou null = nao gravar. */
  cursorISO: string | null;
  /** true quando ha algo novo a persistir. */
  advanced: boolean;
}

/**
 * Decide o novo cursor apos um run do incremental (puro).
 * - finished            -> nowISO (janela inteira coberta; nunca no futuro).
 * - parcial             -> maior dInc VISTA (paginas full), clampada a <= hoje,
 *                          monotonica (so avanca se viu registro > cursor atual).
 *                          Inclui skips por dedup/B2C => mata o STALL. So dInc
 *                          (nunca data_previsao) + clamp hoje => mata o SKIP.
 * - parcial sem "visto"  -> mantem cursor (sem regressao).
 */
export function computeCursorAdvance(input: CursorAdvanceInput): CursorAdvanceResult {
  if (input.finished) {
    return { cursorISO: input.nowISO, advanced: true };
  }
  const maxSeen = maxDateISO(input.seenRegistrationDates);
  if (maxSeen === null) {
    return { cursorISO: input.previousCursorISO, advanced: false };
  }
  // Clamp <= hoje: uma dInc corrompida no futuro nao pode inflar o cursor.
  const clamped = maxSeen > input.todayISO ? input.todayISO : maxSeen;
  // Monotonico: so avanca se viu registro ESTRITAMENTE alem do cursor atual
  // (compara pela data); nunca retrocede, nem dentro do mesmo dia.
  const prevDate = input.previousCursorISO ? input.previousCursorISO.slice(0, 10) : null;
  if (prevDate !== null && clamped <= prevDate) {
    return { cursorISO: input.previousCursorISO, advanced: false };
  }
  return { cursorISO: `${clamped}T00:00:00.000Z`, advanced: true };
}

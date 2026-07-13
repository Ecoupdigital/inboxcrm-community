// Motor RFM puro (Fase 93). ZERO I/O, ZERO import Deno/Node/supabase-js.
// Fonte unica da matematica: a edge (Deno, plano 93-03) e o vitest (Node, aqui)
// importam este MESMO arquivo, entao qualquer mudanca de regra so precisa
// acontecer num lugar. Todas as funcoes sao puras: recebem dados ja
// agregados e devolvem o resultado, sem tocar em banco/rede/relogio real
// (a data de referencia vem por parametro em RfmConfig.today).

export type RfmSegment =
  | 'campeao'
  | 'leal'
  | 'potencial'
  | 'novo'
  | 'em_risco'
  | 'hibernando'
  | 'perdido';

export type ScoreMethod = 'quintile' | 'absolute';
export type RiskReason = 'cycle_exceeded' | 'recency_fallback' | null;
export type AlertAction = 'raise' | 'clear' | 'none';

/**
 * Entrada por contato ja agregada pela edge (datas 'YYYY-MM-DD' de pedidos
 * QUALIFICADOS = total > sample_min, em ordem ascendente).
 */
export interface ContactRollup {
  contactId: string;
  qualifiedDates: string[]; // todos os pedidos qualificados, all-time, asc
  frequencyWindow: number; // # pedidos qualificados dentro da janela
  monetaryWindow: number; // SUM(total) qualificado dentro da janela
  ordersCount: number; // # pedidos qualificados all-time (= qualifiedDates.length)
}

export interface RfmConfig {
  sampleMin: number; // default 6
  windowMonths: number; // default 12
  today: string; // 'YYYY-MM-DD' data de referencia (CURRENT_DATE)
}

export interface PopulationThresholds {
  method: ScoreMethod;
  rCuts: number[]; // 4 cortes ascendentes de recency_days (menor recency = melhor)
  fCuts: number[]; // 4 cortes ascendentes de frequency
  mCuts: number[]; // 4 cortes ascendentes de monetary
}

export interface RfmResult {
  contactId: string;
  recencyDays: number;
  frequency: number;
  monetary: number;
  rScore: number;
  fScore: number;
  mScore: number; // 1..5
  segment: RfmSegment;
  scoreMethod: ScoreMethod;
  ordersCount: number;
  firstOrderAt: string | null;
  lastOrderAt: string | null;
  avgCycleDays: number | null;
  atRisk: boolean;
  riskReason: RiskReason;
}

/** Recencia usada quando o contato nunca comprou (nao deve ganhar score bom). */
const NEVER_RECENCY_DAYS = 99999;

/** Percentis usados no metodo quintil (20/40/60/80). */
const QUINTILE_PERCENTILES = [20, 40, 60, 80];

/** Ordena datas 'YYYY-MM-DD' de forma ascendente (sort lexicografico = cronologico). */
function sortedAsc(dates: string[]): string[] {
  return [...dates].sort();
}

/** Mediana de um array JA ordenado ascendente de numeros. */
function median(sorted: number[]): number {
  const n = sorted.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  return n % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/**
 * Percentil (interpolacao linear) de um array JA ordenado ascendente de numeros.
 * p em 0..100.
 */
function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const idx = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  const frac = idx - lo;
  return sorted[lo] + (sorted[hi] - sorted[lo]) * frac;
}

/**
 * Diferenca inteira de dias entre duas datas 'YYYY-MM-DD', em UTC (sem
 * timezone drift). Positivo quando toISO e posterior a fromISO.
 */
export function daysBetween(fromISO: string, toISO: string): number {
  const [fy, fm, fd] = fromISO.split('-').map(Number);
  const [ty, tm, td] = toISO.split('-').map(Number);
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((toUtc - fromUtc) / 86400000);
}

/**
 * Ciclo de compra individual a partir de TODAS as datas qualificadas (all-time).
 * n<2: sem ciclo confiavel. n==2: usa o unico gap (fraco, mas usavel). n>=3:
 * mediana dos gaps consecutivos (mais robusta a outlier que a media simples).
 */
export function computeCycle(
  qualifiedDates: string[]
): { avgCycleDays: number | null; reliable: boolean } {
  const n = qualifiedDates.length;
  if (n < 2) return { avgCycleDays: null, reliable: false };

  const sorted = sortedAsc(qualifiedDates);
  const gaps: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    gaps.push(daysBetween(sorted[i - 1], sorted[i]));
  }

  if (n === 2) return { avgCycleDays: gaps[0], reliable: false };

  const sortedGaps = [...gaps].sort((a, b) => a - b);
  return { avgCycleDays: median(sortedGaps), reliable: true };
}

/**
 * Deriva os cortes de score (R/F/M) para a populacao inteira de contatos.
 * Usa quintil (percentis 20/40/60/80) quando ha massa (>=30 contatos) E
 * dispersao real de frequencia (>=5 valores distintos OU maximo >=5); caso
 * contrario cai para faixas absolutas documentadas (base pequena demais pra
 * um quintil fazer sentido estatistico).
 */
export function computePopulationThresholds(
  rollups: ContactRollup[],
  config: RfmConfig
): PopulationThresholds {
  const recencyValues: number[] = [];
  const frequencyValues: number[] = [];
  const monetaryValues: number[] = [];

  for (const r of rollups) {
    const sorted = sortedAsc(r.qualifiedDates);
    const lastDate = sorted.length > 0 ? sorted[sorted.length - 1] : null;
    const recencyDays = lastDate ? daysBetween(lastDate, config.today) : NEVER_RECENCY_DAYS;
    recencyValues.push(recencyDays);
    frequencyValues.push(r.frequencyWindow);
    monetaryValues.push(r.monetaryWindow);
  }

  const distinctFrequencies = new Set(frequencyValues).size;
  const maxFrequency = frequencyValues.length > 0 ? Math.max(...frequencyValues) : 0;
  const hasDispersion = distinctFrequencies >= 5 || maxFrequency >= 5;
  const useQuintile = rollups.length >= 30 && hasDispersion;

  if (useQuintile) {
    const rSorted = [...recencyValues].sort((a, b) => a - b);
    const fSorted = [...frequencyValues].sort((a, b) => a - b);
    const mSorted = [...monetaryValues].sort((a, b) => a - b);
    return {
      method: 'quintile',
      rCuts: QUINTILE_PERCENTILES.map((p) => percentile(rSorted, p)),
      fCuts: QUINTILE_PERCENTILES.map((p) => percentile(fSorted, p)),
      mCuts: QUINTILE_PERCENTILES.map((p) => percentile(mSorted, p)),
    };
  }

  // Base pequena: faixas absolutas fixas e documentadas.
  // Recency (dias): <=30 otimo .. >365 pessimo.
  // Frequency: 1 / 2 / 3 / 4 pedidos na janela (score sobe a cada corte).
  // Monetary: derivado da MEDIANA dos valores positivos da propria base
  // (0.5x/1x/2x/4x a mediana). Se a base inteira for zero (sem monetario
  // positivo), os cortes ficam [0,0,0,0] e todo mundo recebe m_score=1
  // honestamente (nao ha dado suficiente pra diferenciar).
  const positiveMonetary = monetaryValues.filter((v) => v > 0).sort((a, b) => a - b);
  const medianMonetary = positiveMonetary.length > 0 ? median(positiveMonetary) : 0;
  const mCuts =
    positiveMonetary.length > 0
      ? [medianMonetary * 0.5, medianMonetary, medianMonetary * 2, medianMonetary * 4]
      : [0, 0, 0, 0];

  return {
    method: 'absolute',
    rCuts: [30, 90, 180, 365],
    fCuts: [1, 2, 3, 4],
    mCuts,
  };
}

/**
 * Score 1..5 pela posicao de `value` nos 4 cortes ascendentes.
 * higherIsBetter=true (F/M): value<=cuts[0] -> 1 ... value>cuts[3] -> 5.
 * higherIsBetter=false (R, recencia menor = melhor): inverte a faixa,
 * value<=cuts[0] -> 5 (mais recente) ... value>cuts[3] -> 1 (mais antigo).
 */
export function scoreOf(value: number, cuts: number[], higherIsBetter: boolean): number {
  let band = 1; // 1..5: quantos cortes o valor ultrapassa, +1
  for (const cut of cuts) {
    if (value > cut) band += 1;
  }
  return higherIsBetter ? band : 6 - band;
}

/**
 * Matriz de segmentacao (ordem de avaliacao deterministica: a primeira
 * condicao que casar vence). `at_risk` NAO entra aqui: segmento e posicao
 * relativa, risco e saude do ciclo individual (ortogonais, ver computeRisk).
 */
export function segmentOf(
  rScore: number,
  fScore: number,
  ordersCount: number,
  recencyDays: number
): RfmSegment {
  if (recencyDays > 180 || rScore <= 1) return 'perdido';
  if (ordersCount <= 1) return rScore >= 4 ? 'novo' : 'hibernando';
  if (rScore >= 4 && fScore >= 4) return 'campeao';
  if (fScore >= 3 && rScore <= 2) return 'em_risco'; // bom comprador esfriando
  if (fScore >= 4 || (rScore >= 3 && fScore >= 3)) return 'leal';
  if (rScore >= 4) return 'potencial'; // recente, frequencia ainda baixa
  return 'hibernando';
}

/**
 * Risco individual, ORTOGONAL ao segmento. Com ciclo confiavel (>=2 pedidos):
 * estourou 1,5x o ciclo medio -> at_risk (um campeao PODE cair aqui, e o
 * "comprava todo mes e parou"). Sem ciclo (pedido unico): fallback pro
 * quintil de recencia (documentado como recency_fallback).
 */
export function computeRisk(
  recencyDays: number,
  cycle: { avgCycleDays: number | null },
  rScore: number
): { atRisk: boolean; riskReason: RiskReason } {
  if (cycle.avgCycleDays != null) {
    const atRisk = recencyDays > 1.5 * cycle.avgCycleDays;
    return { atRisk, riskReason: atRisk ? 'cycle_exceeded' : null };
  }
  const atRisk = rScore <= 2;
  return { atRisk, riskReason: atRisk ? 'recency_fallback' : null };
}

/** Calcula o RFM completo de um contato a partir do rollup e dos cortes populacionais. */
export function computeContactRfm(
  rollup: ContactRollup,
  thr: PopulationThresholds,
  config: RfmConfig
): RfmResult {
  const sorted = sortedAsc(rollup.qualifiedDates);
  const firstOrderAt = sorted.length > 0 ? sorted[0] : null;
  const lastOrderAt = sorted.length > 0 ? sorted[sorted.length - 1] : null;
  const recencyDays = lastOrderAt ? daysBetween(lastOrderAt, config.today) : NEVER_RECENCY_DAYS;

  const rScore = scoreOf(recencyDays, thr.rCuts, false);
  const fScore = scoreOf(rollup.frequencyWindow, thr.fCuts, true);
  const mScore = scoreOf(rollup.monetaryWindow, thr.mCuts, true);

  const cycle = computeCycle(rollup.qualifiedDates);
  const segment = segmentOf(rScore, fScore, rollup.ordersCount, recencyDays);
  const risk = computeRisk(recencyDays, cycle, rScore);

  return {
    contactId: rollup.contactId,
    recencyDays,
    frequency: rollup.frequencyWindow,
    monetary: rollup.monetaryWindow,
    rScore,
    fScore,
    mScore,
    segment,
    scoreMethod: thr.method,
    ordersCount: rollup.ordersCount,
    firstOrderAt,
    lastOrderAt,
    avgCycleDays: cycle.avgCycleDays,
    atRisk: risk.atRisk,
    riskReason: risk.riskReason,
  };
}

/**
 * Decide a acao de alerta POR TRANSICAO (nunca por recompute simples).
 * saudavel->risco = raise (dispara task + selo). risco->saudavel = clear
 * (cliente comprou de novo, auto-cancela task pendente). Resto = none
 * (idempotencia: nao re-dispara todo dia so porque o cron rodou de novo).
 */
export function decideAlertAction(prevAtRisk: boolean | null, nextAtRisk: boolean): AlertAction {
  if (!prevAtRisk && nextAtRisk) return 'raise';
  if (prevAtRisk && !nextAtRisk) return 'clear';
  return 'none';
}

/**
 * GUARD DE SEED (Fase 93-03, exigencia do gate de execucao I1). decideAlertAction()
 * pura trata prevAtRisk=null como "nao estava em risco" -> 'raise' imediato. Isso e
 * CORRETO quando o contato ja tinha linha em contact_rfm_crmecoup antes (ex: linha
 * some por algum motivo e volta). Mas na PRIMEIRA computacao de um contato/org (a
 * linha em contact_rfm_crmecoup ainda nao existe) esse mesmo comportamento faria a
 * primeira recompute de uma org inteira levantar uma task por cliente ja em risco
 * de uma vez so (potencialmente centenas no dia 1 de ativacao da flag).
 *
 * O caller (edge rfm-recompute) passa hasPriorRow=false quando NAO havia linha
 * previa para aquele contato_id em contact_rfm_crmecoup ANTES deste recompute.
 * Nesse caso a acao e sempre 'none': o at_risk calculado ainda e gravado no upsert
 * (estabelece o baseline), so o ALERTA (task) fica silencioso. A partir do PROXIMO
 * recompute (ja com linha previa, hasPriorRow=true) as transicoes reais voltam a
 * disparar raise/clear normalmente via decideAlertAction.
 */
export function decideAlertActionSeeded(
  hasPriorRow: boolean,
  prevAtRisk: boolean | null,
  nextAtRisk: boolean
): AlertAction {
  if (!hasPriorRow) return 'none';
  return decideAlertAction(prevAtRisk, nextAtRisk);
}

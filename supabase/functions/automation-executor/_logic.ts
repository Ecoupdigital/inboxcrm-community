// Fase 100-03: lógica pura do executor (COND-03, CRMW-04, MSG-01, COND-04). ZERO imports.
// Importado por ./index.ts (Deno) e por src/lib/automation/executorLogic.test.ts (vitest, .ts explícito).

/** COND-03: janela de horário que pode cruzar a meia-noite. Minutos 0..1439.
 *  normal (start<=end): now>=start && now<end | circular (start>end): now>=start || now<end */
export function isWithinHourWindow(nowMin: number, startMin: number, endMin: number): boolean {
  return startMin <= endMin
    ? (nowMin >= startMin && nowMin < endMin)
    : (nowMin >= startMin || nowMin < endMin);
}

/** CRMW-04: rowcount de um UPDATE move_deal com .select('id'). */
export function interpretMoveResult(rowCount: number): { deal_moved: boolean; reason?: string } {
  return rowCount > 0 ? { deal_moved: true } : { deal_moved: false, reason: 'deal_not_found' };
}

/** MSG-01: dispatch de campaigns-process. invokeErrMsg=FunctionsHttpError|null; dataError=corpo.error|null. */
export function interpretCampaignDispatch(
  invokeErrMsg: string | null,
  dataError: string | null,
): { ok: boolean; error: string | null } {
  const err = invokeErrMsg || dataError;
  return err ? { ok: false, error: err } : { ok: true, error: null };
}

/** COND-04: normaliza p/ text_contains. Sem case_sensitive: lowercase. SEMPRE remove
 *  marcas combinantes (acentos) via faixa Unicode EXPLICITA, codepoints hex u0300-u036f
 *  (U+0300 a U+036F). Usa numeros hex (0x0300..0x036f) em vez de escape/caractere
 *  literal de acento fragil no source -> 'preco' casa 'preço'. */
const COMBINING_MARK_START = 0x0300;
const COMBINING_MARK_END = 0x036f;

export function foldForMatch(s: string, caseSensitive: boolean): string {
  const base = caseSensitive ? s : s.toLowerCase();
  const normalized = base.normalize('NFD');
  let out = '';
  for (const ch of normalized) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp < COMBINING_MARK_START || cp > COMBINING_MARK_END) out += ch;
  }
  return out;
}

// Fase 101-01: infra + 5 decisões puras da Onda 1 (has_tag, has_open_deal, is_customer,
// contact_age, message_matches_regex). ZERO imports novos. `now` SEMPRE injetado.
const UNIT_MS: Record<string, number> = { seconds: 1_000, minutes: 60_000, hours: 3_600_000, days: 86_400_000, weeks: 604_800_000 };

function toEpochMs(ts: string | number | Date | null | undefined): number | null {
  if (ts == null) return null;
  if (ts instanceof Date) { const t = ts.getTime(); return Number.isFinite(t) ? t : null; }
  if (typeof ts === 'number') return Number.isFinite(ts) ? ts : null;
  const p = Date.parse(String(ts)); return Number.isFinite(p) ? p : null;
}

/** Grupo B (tempo relativo, ondas 3-4): (now - from) > amount*unit. from ausente/inválido => false. */
export function elapsedExceeds(from: string | number | Date | null | undefined, amount: number, unit: string, nowMs: number): boolean {
  const f = toEpochMs(from); if (f === null) return false;
  return (nowMs - f) > (Number(amount) || 0) * (UNIT_MS[unit] ?? UNIT_MS.days);
}

/** #20 contact_age: só-math (dado já no contexto). from ausente/inválido => false. */
export function contactAgeMatches(createdAt: string | number | Date | null | undefined, operator: string, amount: number, unit: string, nowMs: number): boolean {
  const f = toEpochMs(createdAt); if (f === null) return false;
  const elapsed = nowMs - f, threshold = (Number(amount) || 0) * (UNIT_MS[unit] ?? UNIT_MS.days);
  return operator === 'less_than' ? elapsed < threshold : elapsed > threshold;
}

/** #1 has_tag: any/all/none. wanted vazio => false (config incompleta). */
export function hasTagDecision(presentTagIds: readonly string[] | null | undefined, wantedTagIds: readonly string[] | null | undefined, mode: string): boolean {
  const present = new Set((presentTagIds ?? []).map((t) => String(t)));
  const wanted = (wantedTagIds ?? []).map((t) => String(t)).filter((t) => t.length > 0);
  if (wanted.length === 0) return false;
  const anyMatch = wanted.some((t) => present.has(t));
  if (mode === 'all') return wanted.every((t) => present.has(t));
  if (mode === 'none') return !anyMatch;
  return anyMatch;
}

/** #4/#5 has_open_deal / is_customer: existe deal com outcome-alvo. */
export function anyDealWithOutcome(deals: ReadonlyArray<{ outcome?: string | null }> | null | undefined, outcome: string): boolean {
  return Array.isArray(deals) && deals.some((d) => d?.outcome === outcome);
}

/** #17 message_matches_regex: guard ReDoS — input truncado, flags i/m/s/u (descarta g/y),
 *  pattern cap, try/catch. ausente => matched:false, sem erro. */
export function safeRegexTest(pattern: string | null | undefined, flags: string | null | undefined, text: string | null | undefined, maxTextLen = 5_000, maxPatternLen = 1_000): { matched: boolean; error: string | null } {
  const pat = String(pattern ?? ''); if (!pat) return { matched: false, error: null };
  if (pat.length > maxPatternLen) return { matched: false, error: 'pattern_too_long' };
  const src = String(text ?? ''); if (!src) return { matched: false, error: null };
  const safeFlags = String(flags ?? '').split('').filter((f) => 'imsu'.includes(f)).join('');
  const bounded = src.length > maxTextLen ? src.slice(0, maxTextLen) : src;
  try { return { matched: new RegExp(pat, safeFlags).test(bounded), error: null }; }
  catch (e) { return { matched: false, error: e instanceof Error ? e.message : 'invalid_regex' }; }
}

// ===== Fase 101-02: Deals/Pipeline + tags (Onda 2) =====
export function compareNumbers(actual: number, operator: 'greater_than'|'less_than'|'greater_or_equal'|'less_or_equal'|'equals', threshold: number): boolean {
  switch (operator) {
    case 'greater_than': return actual > threshold;
    case 'less_than': return actual < threshold;
    case 'greater_or_equal': return actual >= threshold;
    case 'less_or_equal': return actual <= threshold;
    case 'equals': return actual === threshold;
    default: return false;
  }
}
export function aggregateValues(values: number[], agg: 'sum'|'max'): number {
  const n = values.filter((v) => typeof v === 'number' && !Number.isNaN(v));
  if (n.length === 0) return 0;
  return agg === 'max' ? Math.max(...n) : n.reduce((s, v) => s + v, 0);
}
/** #6: 1o stage_id selecionado (ordem do config) presente em algum deal; senão defaultHandle. */
export function decideDealInStage(dealStageIds: string[], selectedStageIds: string[], defaultHandle = 'default'): string {
  const present = new Set(dealStageIds.filter(Boolean));
  for (const sid of selectedStageIds) if (sid && present.has(sid)) return sid;
  return defaultHandle;
}
/** #8/#9: true se ALGUM ts passou do limite. nowMs = Date.now(). null/'' ignorados. */
export function anyElapsedExceeds(ts: Array<string|null|undefined>, amount: number, unit: string, nowMs: number): boolean {
  return ts.some((t) => !!t && elapsedExceeds(t as string, amount, unit, nowMs));
}
/** #2: true se ALGUM ts está DENTRO da janela (recente). */
export function anyWithinWindow(ts: Array<string|null|undefined>, amount: number, unit: string, nowMs: number): boolean {
  return ts.some((t) => !!t && !elapsedExceeds(t as string, amount, unit, nowMs));
}

// Fase 101-03: decisões puras Conversa/SLA/Inbox. Usam elapsedExceeds (101-01), 4o arg nowMs em ms. Null-guard antes do math.
export type Fase101TimeUnit = 'seconds' | 'minutes' | 'hours' | 'days';

// #11: breached só se firstReplyAt nulo E waitingSince não-nulo E excede o limite.
export function decideSlaWaiting(i: {
  firstReplyAt: string | Date | null | undefined; waitingSince: string | Date | null | undefined;
  amount: number; unit: Fase101TimeUnit; nowMs: number;
}): { breached: boolean; reason: string } {
  if (i.firstReplyAt != null) return { breached: false, reason: 'already_replied' };
  if (i.waitingSince == null) return { breached: false, reason: 'not_waiting' };
  const breached = elapsedExceeds(i.waitingSince, i.amount, i.unit, i.nowMs);
  return { breached, reason: breached ? 'breached' : 'within' };
}
// #12
export function decideConversationIdle(lastMessageAt: string | Date | null | undefined, amount: number, unit: Fase101TimeUnit, nowMs: number): { idle: boolean; reason: string } {
  if (lastMessageAt == null) return { idle: false, reason: 'no_last_message' };
  const idle = elapsedExceeds(lastMessageAt, amount, unit, nowMs);
  return { idle, reason: idle ? 'idle' : 'active' };
}
// #13: unread se is_read===false OU unread_count>0.
export function decideUnreadAging(isRead: boolean | null | undefined, unreadCount: number | null | undefined, lastMessageAt: string | Date | null | undefined, amount: number, unit: Fase101TimeUnit, nowMs: number): { aging: boolean; reason: string } {
  const unread = isRead === false || (typeof unreadCount === 'number' && unreadCount > 0);
  if (!unread) return { aging: false, reason: 'read' };
  if (lastMessageAt == null) return { aging: false, reason: 'no_last_message' };
  const aging = elapsedExceeds(lastMessageAt, amount, unit, nowMs);
  return { aging, reason: aging ? 'aging' : 'recent' };
}
// #10: count>threshold => retorno (default 1).
export function decideReturning(count: number, threshold: number): { returning: boolean } {
  const t = Number.isFinite(threshold) ? threshold : 1;
  return { returning: (count ?? 0) > t };
}
// #14
export function decideHasOpenTask(openCount: number): { hasOpen: boolean } {
  return { hasOpen: (openCount ?? 0) > 0 };
}

// ===== Fase 101-04: decisoes puras das condicoes de mensagem/entrega + anti-spam =====

/** #15 message_count: contagem de mensagens da conversa >= minimo. */
export function messageCountReached(count: number, minCount: number): boolean {
  return count >= minCount;
}

/** #16 unanswered_streak: quantas 'in' consecutivas a partir da MAIS RECENTE
 *  (dirs ordenado do mais novo para o mais antigo) ate a primeira nao-'in'. */
export function inboundStreakFromLatest(dirsNewestFirst: string[]): number {
  let streak = 0;
  for (const d of dirsNewestFirst) {
    if (d === 'in') streak++;
    else break;
  }
  return streak;
}

/** #16 threshold do streak de inbound sem resposta. */
export function unansweredStreakReached(dirsNewestFirst: string[], minStreak: number): boolean {
  return inboundStreakFromLatest(dirsNewestFirst) >= minStreak;
}

/** #18 delivery_failing: status da ULTIMA mensagem out da conversa e 'failed'. */
export function lastOutboundIsFailed(lastOutStatus: string | null): boolean {
  return lastOutStatus === 'failed';
}

/** #19 replied_to_template: inbound APOS o ultimo template out. Ambos ISO UTC
 *  (comparacao lexicografica de ISO UTC equivale a cronologica). */
export function repliedAfterTemplate(templateSentAt: string | null, lastInboundAt: string | null): boolean {
  if (!templateSentAt || !lastInboundAt) return false;
  return lastInboundAt > templateSentAt;
}

/** #21 frequency_cap: runsInWindow INCLUI a execucao atual (ja 'running' antes dos nodes).
 *  Passar do teto (> maxRuns) = spam -> desvia (branch true). */
export function frequencyCapReached(runsInWindow: number, maxRuns: number): boolean {
  return runsInWindow > maxRuns;
}

/** #26 in_active_campaign: contato tem >=1 mensagem de campanha ativa. */
export function contactInActiveCampaign(activeCampaignMsgCount: number): boolean {
  return activeCampaignMsgCount > 0;
}

// Fase 101-05: datas, roteamento por vendedor e presenca de chave. ZERO imports.

/** #22 hoje (YYYY-MM-DD) casa a lista. 'MM-DD'=dia/mes (sempre recorrente);
 *  'YYYY-MM-DD'=cheia (recurring=true casa por MM-DD). */
export function matchesDateList(todayISO: string, dates: string[], recurring: boolean): boolean {
  if (!todayISO || !Array.isArray(dates) || dates.length === 0) return false;
  const mmdd = todayISO.slice(5);
  for (const raw of dates) {
    const d = String(raw ?? '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) { if (recurring ? d.slice(5) === mmdd : d === todayISO) return true; }
    else if (/^\d{2}-\d{2}$/.test(d)) { if (d === mmdd) return true; }
  }
  return false;
}

/** interno: 'YYYY-MM-DD'|'DD/MM/YYYY'|'MM-DD'|'DD/MM'. year null quando ausente. */
function parseCalendarDate(s: string): { year: number | null; month: number; day: number } | null {
  let m: RegExpMatchArray | null; let o: { year: number | null; month: number; day: number } | null = null;
  if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/))) o = { year: +m[1], month: +m[2], day: +m[3] };
  else if ((m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/))) o = { year: +m[3], month: +m[2], day: +m[1] };
  else if ((m = s.match(/^(\d{2})-(\d{2})$/))) o = { year: null, month: +m[1], day: +m[2] };
  else if ((m = s.match(/^(\d{2})\/(\d{2})$/))) o = { year: null, month: +m[2], day: +m[1] };
  if (!o || o.month < 1 || o.month > 12 || o.day < 1 || o.day > 31) return null;
  return o;
}

/** #23 data-alvo a +/-days de hoje. recurring=true: aniversario (mes/dia), ocorrencia mais
 *  proxima (+/-1 ano). Nao parseavel/vazio => false. Date.UTC (sem DST). */
export function withinDateProximity(todayISO: string, targetRaw: string, days: number, recurring: boolean): boolean {
  const p = parseCalendarDate(String(targetRaw ?? '').trim());
  if (!p) return false;
  const [ty, tm, td] = todayISO.split('-').map(Number);
  if (!ty || !tm || !td) return false;
  const win = Math.max(0, Number(days) || 0); const DAY = 86400000;
  const today = Date.UTC(ty, tm - 1, td);
  if (recurring) {
    let best = Infinity;
    for (const yr of [ty - 1, ty, ty + 1]) best = Math.min(best, Math.abs(Date.UTC(yr, p.month - 1, p.day) - today));
    return best / DAY <= win;
  }
  return Math.abs(Date.UTC(p.year ?? ty, p.month - 1, p.day) - today) / DAY <= win;
}

/** #24 role do responsavel pertence a roles-alvo. */
export function roleMatches(role: string | null | undefined, targetRoles: string[]): boolean {
  if (!role || !Array.isArray(targetRoles) || targetRoles.length === 0) return false;
  const r = String(role).trim();
  return targetRoles.map((x) => String(x).trim()).includes(r);
}

/** #25 contagem vs limite. Default greater_than. */
export function compareLoad(count: number, operator: string, threshold: number): boolean {
  const c = Number(count) || 0, t = Number(threshold) || 0;
  switch (operator) {
    case 'greater_equal': return c >= t;
    case 'less_than': return c < t;
    case 'less_equal': return c <= t;
    case 'equals': return c === t;
    default: return c > t;
  }
}

/** EXT: a chave final do path EXISTE no objeto pai (presente mesmo se vazia/null),
 *  via hasOwnProperty. Intermediario null/nao-objeto => false. */
export function keyExistsAtPath(root: unknown, path: string): boolean {
  if (!path || root == null || typeof root !== 'object') return false;
  const parts = String(path).split('.').filter((p) => p.length > 0);
  if (parts.length === 0) return false;
  let cur: unknown = root;
  for (let i = 0; i < parts.length - 1; i++) {
    cur = (cur as Record<string, unknown>)?.[parts[i]];
    if (cur == null || typeof cur !== 'object') return false;
  }
  return Object.prototype.hasOwnProperty.call(cur as object, parts[parts.length - 1]);
}

// =====================================================================
// Fase 104-01: node_subtype 'conversation' (bloco composto DataCrazy-like)
// + infra generica de resume por branch (GAP2/GAP3). ZERO imports novos.
// `now` NUNCA e lido internamente (Date.now()/new Date() proibidos aqui).
// =====================================================================

export interface ConversationButton { id: string; title: string }

export interface ConversationResumeState {
  node_id: string; step_index: number; awaiting: 'buttons' | 'input' | 'delay';
  buttons?: ConversationButton[]; degraded?: boolean; save_to?: string; invalid_response_message?: string;
}

export interface ConversationResumeSignal {
  answer_received?: boolean; timeout_no_answer?: boolean;
  raw_answer?: string | null; interactive_id?: string | null; interactive_title?: string | null;
}

export type ConversationResumeDecision =
  | { kind: 'branch'; handle: string; clicked?: ConversationButton }
  | { kind: 'continue'; step_index: number; save?: { name: string; value: string } }
  | { kind: 'reask'; step_index: number; message: string | null };

/** Normaliza texto de resposta pra comparacao: lower + NFD sem diacriticos + trim,
 *  removendo o prefixo de fallback "[botao] "/"[lista] " que os webhooks Cloud
 *  gravam no body quando o clique nao tem metadata estruturada (ver 5.1 do CONTEXT). */
export function normalizeReplyText(s: string | null | undefined): string {
  if (s == null) return '';
  const semPrefixo = String(s).trim().replace(/^\[(botao|lista)\]\s*/i, '');
  let out = '';
  for (const ch of semPrefixo.toLowerCase().normalize('NFD')) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp < COMBINING_MARK_START || cp > COMBINING_MARK_END) out += ch;
  }
  return out.trim();
}

/** Ordem de match (SEMANTICA #5 do plano): interactive_id===button.id > titulo
 *  normalizado (interactive_title) > texto normalizado === titulo > degradado
 *  numero 1-based (so quando degraded=true) > containment unico (ambiguo => null). */
export function matchConversationButton(
  buttons: ConversationButton[] | null | undefined,
  signal: ConversationResumeSignal,
  degraded?: boolean
): ConversationButton | null {
  const list = Array.isArray(buttons) ? buttons : [];
  if (list.length === 0) return null;

  if (signal.interactive_id) {
    const byId = list.find((b) => b.id === signal.interactive_id);
    if (byId) return byId;
  }

  if (signal.interactive_title) {
    const normTitle = normalizeReplyText(signal.interactive_title);
    const byTitle = list.find((b) => normalizeReplyText(b.title) === normTitle);
    if (byTitle) return byTitle;
  }

  const rawNorm = normalizeReplyText(signal.raw_answer);
  if (!rawNorm) return null;

  const byText = list.find((b) => normalizeReplyText(b.title) === rawNorm);
  if (byText) return byText;

  if (degraded) {
    const n = Number(rawNorm);
    if (Number.isInteger(n) && n >= 1 && n <= list.length) return list[n - 1];
  }

  const contained = list.filter((b) => {
    const t = normalizeReplyText(b.title);
    return t.length > 0 && rawNorm.includes(t);
  });
  return contained.length === 1 ? contained[0] : null;
}

/** Decisao de resume de um step pausado (send_text com botoes / user_input / delay).
 *  timeout sempre vence (checado antes de qualquer outra coisa); delay so avanca. */
export function decideConversationResume(
  state: ConversationResumeState,
  signal: ConversationResumeSignal
): ConversationResumeDecision {
  if (signal.timeout_no_answer && (state.awaiting === 'buttons' || state.awaiting === 'input')) {
    return { kind: 'branch', handle: 'timeout' };
  }
  if (state.awaiting === 'delay') {
    return { kind: 'continue', step_index: state.step_index + 1 };
  }

  const texto = typeof signal.raw_answer === 'string' ? signal.raw_answer.trim() : '';

  if (state.awaiting === 'input') {
    if (!texto) {
      return { kind: 'reask', step_index: state.step_index, message: state.invalid_response_message ?? null };
    }
    return {
      kind: 'continue',
      step_index: state.step_index + 1,
      save: { name: state.save_to || 'conversation_reply', value: texto },
    };
  }

  // awaiting === 'buttons'
  const clicked = matchConversationButton(state.buttons, signal, state.degraded);
  if (clicked) return { kind: 'branch', handle: clicked.id, clicked };
  if (texto) return { kind: 'continue', step_index: state.step_index + 1 };
  return { kind: 'reask', step_index: state.step_index, message: null };
}

/** Degradacao pra canais sem interactive nativo (ig/desconhecido): lista numerada
 *  no texto, so titulos nao-vazios, numeracao pela posicao ORIGINAL no array (mesma
 *  base do match degradado "N" 1-based em matchConversationButton). */
export function renderButtonsFallbackText(text: string, buttons: ConversationButton[]): string {
  const list = Array.isArray(buttons) ? buttons : [];
  const lines: string[] = [];
  list.forEach((b, i) => {
    const title = (b?.title ?? '').trim();
    if (title) lines.push(`${i + 1}. ${title}`);
  });
  return lines.length === 0 ? text : `${text}\n\n${lines.join('\n')}`;
}

const INTERACTIVE_BUTTON_CHANNELS = new Set(['whatsapp', 'whatsapp_cloud', 'whatsapp_gupshup']);

/** uazapi/cloud/gupshup tem payload interactive nativo; resto (ig/desconhecido)
 *  degrada pra lista numerada em texto (SEMANTICA #6). */
export function conversationButtonDeliveryMode(channelType: string | null | undefined): 'interactive' | 'numbered' {
  return channelType && INTERACTIVE_BUTTON_CHANNELS.has(channelType) ? 'interactive' : 'numbered';
}

const CONVERSATION_TIMEOUT_DEFAULT_MS = 86_400_000; // 24h
const CONVERSATION_TIMEOUT_MIN_MS = 60_000; // 1 min
const CONVERSATION_TIMEOUT_MAX_MS = 604_800_000; // 168h

/** Timeout por step, clampado [1min, 168h]. value/unit invalido ou ausente => default 24h. */
export function conversationTimeoutMs(value: unknown, unit: unknown): number {
  const n = Number(value);
  const perUnitMs = unit === 'hours' ? 3_600_000 : unit === 'minutes' ? 60_000 : null;
  if (!Number.isFinite(n) || n < 0 || perUnitMs === null) return CONVERSATION_TIMEOUT_DEFAULT_MS;
  const ms = n * perUnitMs;
  return Math.min(Math.max(ms, CONVERSATION_TIMEOUT_MIN_MS), CONVERSATION_TIMEOUT_MAX_MS);
}

const DELAY_MIN_S = 1;
const DELAY_MAX_S = 86_400;

/** delay do step 'delay': inline se coube dentro do teto do motor (maxInlineMs, hoje
 *  WAIT_INPROCESS_MAX_MS=30s); senao pausa sem awaiting_*. seconds invalido/<=0 => inline 0ms. */
export function conversationDelayPlan(seconds: unknown, maxInlineMs: number): { inline: boolean; ms: number } {
  const n = Number(seconds);
  if (!Number.isFinite(n) || n <= 0) return { inline: true, ms: 0 };
  const clampedS = Math.min(Math.max(n, DELAY_MIN_S), DELAY_MAX_S);
  const ms = clampedS * 1000;
  return { inline: ms <= maxInlineMs, ms };
}

/** Payload interactive nativo Meta (Cloud/uazapi /send/menu tipo button). Max 3 botoes,
 *  title truncado em 20 chars (limite Meta reply buttons). */
export function buildMetaInteractiveButtons(text: string, buttons: ConversationButton[]): Record<string, unknown> {
  const list = Array.isArray(buttons) ? buttons : [];
  return {
    type: 'button',
    body: { text },
    action: {
      buttons: list.slice(0, 3).map((b) => ({ type: 'reply', reply: { id: b.id, title: (b.title ?? '').slice(0, 20) } })),
    },
  };
}

/** Payload quick_reply Gupshup (gupshup-send: contrato payload.quick_reply). Max 3 opcoes. */
export function buildGupshupQuickReply(
  text: string,
  buttons: ConversationButton[]
): { content: { type: 'text'; text: string }; options: Array<{ type: 'text'; title: string }> } {
  const list = Array.isArray(buttons) ? buttons : [];
  return {
    content: { type: 'text', text },
    options: list.slice(0, 3).map((b) => ({ type: 'text' as const, title: b.title })),
  };
}

/** GAP2+GAP3: semantica UNICA de selecao de edges por branch (roteamento inline
 *  historico @720-727 do index.ts, extraido pra pura reutilizavel pelos dois gaps).
 *  branch falsy => edges inalteradas. senao: hasSpecific = existe edge com
 *  source_handle===branch; mantem edges com source_handle===branch OU handle nulo OU
 *  ('default' so quando nenhum case especifico casou). */
export function selectEdgesForBranch<E extends { source_handle?: string | null }>(
  edges: E[],
  branch: string | null | undefined
): E[] {
  if (!branch) return edges;
  const hasSpecificMatch = edges.some((e) => e.source_handle === branch);
  return edges.filter((e) => {
    if (e.source_handle === branch) return true;
    if (e.source_handle == null) return true;
    if (e.source_handle === 'default' && !hasSpecificMatch) return true;
    return false;
  });
}

/** GAP3: quais node_type/node_subtype tem saida MULTIPLA (precisam escolher branch).
 *  condition sempre roteia por branch; action so os subtypes na allowlist do caller. */
export function shouldRouteByBranch(
  nodeType: string,
  nodeSubtype: string,
  multiOutputActionSubtypes: ReadonlySet<string>
): boolean {
  if (nodeType === 'condition') return true;
  if (nodeType === 'action') return multiOutputActionSubtypes.has(nodeSubtype);
  return false;
}

// ===== Fase 104-02: buttons do send_message (P0-2) =====
/** Config {id,text} do send_message -> ConversationButton {id,title} do pipeline da Onda 1.
 * Impõe a convenção de handle travada pela Onda 1 (contrato no header do dynamicHandles.ts):
 * id = ^btn_[a-z0-9]+$ (o regex já exclui os handles reservados timeout/true/false/default).
 * Filtra id fora da convenção, sem texto ou duplicado; trunca texto em 20 (limite Meta
 * reply button); corta em 3 (denominador Meta/Gupshup). */
const SEND_MSG_BUTTON_ID_RE = /^btn_[a-z0-9]+$/;
export function sanitizeSendMessageButtons(raw: unknown): ConversationButton[] {
  if (!Array.isArray(raw)) return [];
  const out: ConversationButton[] = [];
  const seen = new Set<string>();
  for (const b of raw) {
    if (!b || typeof b !== 'object') continue;
    const rec = b as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    const text = typeof rec.text === 'string' ? rec.text.trim().slice(0, 20) : '';
    if (!SEND_MSG_BUTTON_ID_RE.test(id) || !text || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, title: text });
    if (out.length >= 3) break;
  }
  return out;
}

// ===== Fase 107-02: botões de template do send_template (Onda 2) =====
/** Config {id,index,text} do send_template -> {id,index,title}. VARIANTE própria (não reusa
 * sanitizeSendMessageButtons) porque o shape diverge em 3 pontos: (1) carrega `index`
 * (posição do botão no array de botões do template, obrigatório pra injetar o payload
 * Cloud/postback Gupshup no envio); (2) limite Meta de TEMPLATE quick_reply é 10 botões
 * (sessão é 3); (3) texto de botão de template aceita até 25 chars (sessão trunca em 20).
 * Convenção de id idêntica (contrato no header do dynamicHandles.ts): ^btn_[a-z0-9]+$.
 * Dedupe por id E por index (2 botões no mesmo índice do template não fazem sentido). */
export interface SendTemplateButton { id: string; index: number; title: string }
export function sanitizeSendTemplateButtons(raw: unknown): SendTemplateButton[] {
  if (!Array.isArray(raw)) return [];
  const out: SendTemplateButton[] = [];
  const seenIds = new Set<string>();
  const seenIdx = new Set<number>();
  for (const b of raw) {
    if (!b || typeof b !== 'object') continue;
    const rec = b as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    const index = typeof rec.index === 'number' && Number.isInteger(rec.index) && rec.index >= 0 ? rec.index : -1;
    const title = typeof rec.text === 'string' ? rec.text.trim().slice(0, 25) : '';
    if (!SEND_MSG_BUTTON_ID_RE.test(id) || index < 0 || !title || seenIds.has(id) || seenIdx.has(index)) continue;
    seenIds.add(id);
    seenIdx.add(index);
    out.push({ id, index, title });
    if (out.length >= 10) break;
  }
  return out;
}

// ===== Fase 104-05: deal actions + date_format + for_each =====
/** Fórmula canônica DealProductsSection.tsx:227. Arredonda a 2 casas. */
export function computeDealTotal(items: ReadonlyArray<{ quantity?: number | null; unit_price?: number | null }>, adj: { discount?: number | null; addition?: number | null; freight?: number | null }): number {
  const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
  const subtotal = items.reduce((acc, it) => acc + n(it.quantity) * n(it.unit_price), 0);
  return Math.round((subtotal - n(adj.discount) + n(adj.addition) + n(adj.freight)) * 100) / 100;
}
/** Replica useDeals.ts:183-188. nowISO injetado. */
export function resolveOutcomeUpdates(outcome: 'won' | 'lost' | 'open', lossReasonId: string | null, nowISO: string): { outcome: string; closed_at: string | null; loss_reason_id: string | null } {
  return { outcome, closed_at: outcome === 'open' ? null : nowISO, loss_reason_id: outcome === 'lost' ? lossReasonId : null };
}
/** Só para outcome='lost'. NUNCA cria loss_reason. anyRequired = some(is_required), DealOutcomeDialog.tsx:46. */
export function decideLossReason(providedName: string, foundId: string | null, anyRequired: boolean): { ok: boolean; loss_reason_id: string | null; error?: string } {
  if (providedName && foundId) return { ok: true, loss_reason_id: foundId };
  if (providedName && !foundId) return { ok: false, loss_reason_id: null, error: `motivo de perda "${providedName}" não encontrado na organização (a ação não cria motivos)` };
  if (anyRequired) return { ok: false, loss_reason_id: null, error: 'a organização exige motivo de perda (loss_reasons.is_required) e nenhum foi configurado' };
  return { ok: true, loss_reason_id: null };
}
/** ''/null/undefined => absent; não-numérico => invalid. Aceita vírgula decimal. */
export function parseInterpolatedNumber(raw: unknown): { kind: 'absent' } | { kind: 'invalid'; raw: string } | { kind: 'number'; value: number } {
  if (raw === undefined || raw === null || String(raw).trim() === '') return { kind: 'absent' };
  const v = Number(String(raw).trim().replace(',', '.'));
  return Number.isFinite(v) ? { kind: 'number', value: v } : { kind: 'invalid', raw: String(raw) };
}
/** ISO/epoch-ms/Date => ms UTC; inválido => null. */
export function parseDateInput(raw: unknown): number | null {
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw.getTime();
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'string' && raw.trim()) { const s = raw.trim(); if (/^\d{12,}$/.test(s)) return Number(s); const t = Date.parse(s); return Number.isNaN(t) ? null : t; }
  return null;
}
/** Tokens: YYYY YY MM DD HH mm ss. Intl (padrão do executor, SEM date-fns). Hora 24 => 00. */
export function formatDateInTimezone(ms: number, pattern: string, timeZone: string): string {
  const fmt = new Intl.DateTimeFormat('en-GB', { timeZone, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const hh = String(parseInt(p.hour, 10) % 24).padStart(2, '0');
  const map: Record<string, string> = { YYYY: p.year, YY: p.year.slice(-2), MM: p.month, DD: p.day, HH: hh, mm: p.minute, ss: p.second };
  return pattern.replace(/YYYY|YY|MM|DD|HH|mm|ss/g, (tok) => map[tok] ?? tok);
}
/** Teto duro do for_each: default 100, clamp [1,100] (CONTEXT §5.7). */
export function resolveLoopCap(configured: unknown): number {
  const n = Number(configured);
  if (!Number.isFinite(n) || n <= 0) return 100;
  return Math.min(Math.floor(n), 100);
}
/** Array direto; string tenta JSON.parse; vazio graceful; resto erro honesto. */
export function resolveLoopItems(raw: unknown): { items: unknown[]; reason?: 'source_empty' } | { items: null; reason: 'source_not_array' } {
  if (raw === undefined || raw === null || raw === '') return { items: [], reason: 'source_empty' };
  if (Array.isArray(raw)) return { items: raw };
  if (typeof raw === 'string') { try { const j = JSON.parse(raw); if (Array.isArray(j)) return { items: j }; } catch { /* cai no erro */ } }
  return { items: null, reason: 'source_not_array' };
}
/** BFS a partir das edges source_handle==='loop'; segue TODAS as saídas dos nós do corpo. */
export function collectForEachBodyNodeIds(loopNodeId: string, edges: ReadonlyArray<{ source_node_id: string; target_node_id: string; source_handle?: string | null }>): Set<string> {
  const body = new Set<string>();
  const queue = edges.filter((e) => e.source_node_id === loopNodeId && e.source_handle === 'loop').map((e) => e.target_node_id);
  while (queue.length) {
    const id = queue.shift() as string;
    if (id === loopNodeId || body.has(id)) continue;
    body.add(id);
    for (const e of edges) if (e.source_node_id === id) queue.push(e.target_node_id);
  }
  return body;
}
// ===== Fase 104-06: field_operations puras (persistência, fecha field-ops-frageis.md) =====
/** As 5 ops PURAS do field_operations (sem I/O). phone_parse/date_format (104-05c) são IMPURAS
 * (dependem de _shared/phone.ts e resolveOrgTimezone) e ficam inline no shell (index.ts), fora
 * desta lista. */
export const PURE_FIELD_OP_TYPES = ['set', 'increment', 'append', 'concat', 'delete'] as const;

/** Aplica UMA op pura no host (mutação in-place). Extraído do case original (index.ts, pré-fase
 * ~4400-4443) preservando semântica, exceto o FIX: subPath vazio em set/increment/append/concat
 * agora reporta applied:false (antes o setValue virava no-op silencioso mas o case marcava
 * applied:true). */
export function applyPureFieldOp(
  type: string,
  host: Record<string, unknown>,
  subPath: string[],
  value: unknown,
): { applied: boolean; reason?: string } {
  const get = (): unknown => subPath.reduce((acc: any, k: string) => acc?.[k], host);
  const setValue = (v: unknown): void => {
    let cur: any = host;
    for (let i = 0; i < subPath.length - 1; i++) {
      cur[subPath[i]] = cur[subPath[i]] ?? {};
      cur = cur[subPath[i]];
    }
    cur[subPath[subPath.length - 1]] = v;
  };

  switch (type) {
    case 'set':
      if (subPath.length === 0) return { applied: false, reason: 'invalid_target' };
      setValue(value);
      return { applied: true };
    case 'increment': {
      if (subPath.length === 0) return { applied: false, reason: 'invalid_target' };
      const current = Number(get()) || 0;
      const delta = Number(value);
      setValue(current + (Number.isFinite(delta) ? delta : 1));
      return { applied: true };
    }
    case 'append': {
      if (subPath.length === 0) return { applied: false, reason: 'invalid_target' };
      const cur = get();
      if (Array.isArray(cur)) {
        cur.push(value);
        setValue(cur);
      } else if (cur === undefined || cur === null) {
        setValue([value]);
      } else {
        setValue([cur, value]);
      }
      return { applied: true };
    }
    case 'concat':
      if (subPath.length === 0) return { applied: false, reason: 'invalid_target' };
      setValue(String(get() ?? '') + String(value ?? ''));
      return { applied: true };
    case 'delete': {
      if (subPath.length === 0) return { applied: false, reason: 'invalid_target' };
      let cur: any = host;
      for (let i = 0; i < subPath.length - 1; i++) {
        cur = cur?.[subPath[i]];
        if (!cur) break;
      }
      if (cur) delete cur[subPath[subPath.length - 1]];
      return { applied: true };
    }
    default:
      return { applied: false, reason: 'unknown_op' };
  }
}

/** Decide colunas diretas vs attributes_json pra persistir os campos touched de field_operations
 * (contact/deal), espelhando a whitelist+merge do update_contact (index.ts ~3061-3081). Por
 * touched key: em allowedDirect vira coluna direta (undefined vira null — supabase-js dropa
 * undefined em silêncio, NULL é o delete correto de coluna); 'attributes_json' com objeto
 * espalha o CONTEÚDO em attrs (não aninha attributes_json.attributes_json); resto vai pra attrs
 * (undefined = marcador de delete de chave, resolvido por mergeAttrsPatch). */
export function planFieldOpsPersist(
  host: Record<string, unknown>,
  touchedKeys: string[],
  allowedDirect: readonly string[],
): { direct: Record<string, unknown>; attrs: Record<string, unknown | undefined>; hasChanges: boolean } {
  const direct: Record<string, unknown> = {};
  const attrs: Record<string, unknown | undefined> = {};
  for (const k of touchedKeys) {
    const value = host[k];
    if (allowedDirect.includes(k)) {
      direct[k] = value === undefined ? null : value;
    } else if (k === 'attributes_json' && value !== null && typeof value === 'object' && !Array.isArray(value)) {
      for (const [ak, av] of Object.entries(value as Record<string, unknown>)) attrs[ak] = av;
    } else {
      attrs[k] = value;
    }
  }
  return { direct, attrs, hasChanges: Object.keys(direct).length > 0 || Object.keys(attrs).length > 0 };
}

/** Merge simples de attributes_json: valor undefined no patch REMOVE a chave (marcador de
 * delete vindo de planFieldOpsPersist quando a op 'delete' apagou um campo custom). */
export function mergeAttrsPatch(
  cur: Record<string, unknown>,
  patch: Record<string, unknown | undefined>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...cur };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete out[k];
    else out[k] = v;
  }
  return out;
}

/** Proibidos no corpo do loop (pausa é slot único, sem estado de iteração; nested explode node_executions).
 * SINCRONIA TRIPLA (107-02): mesma semântica CONFIG-AWARE do predicado nodeIsPausable(subtype, config)
 * do validator e do espelho em forEachBody.ts (os dois entram na 107-02b): send_message/send_template só
 * são pausáveis quando interativos E aguardando resposta (buttons.length > 0 && wait_for_reply !== false).
 * Sem botões, ou fire-and-forget com wait_for_reply === false, é PERMITIDO no corpo. Mudou algum dos três
 * lados? Sincronizar os outros dois. */
export function isForbiddenInLoopBody(subtype: string, config: Record<string, unknown> | null | undefined): boolean {
  if (['wait_time', 'wait_random', 'wait_until_time', 'ai_question', 'conversation', 'for_each'].includes(subtype)) return true;
  if (subtype === 'send_message' || subtype === 'send_template') {
    const b = config?.buttons;
    if (Array.isArray(b) && b.length > 0 && config?.wait_for_reply !== false) return true;
  }
  return false;
}

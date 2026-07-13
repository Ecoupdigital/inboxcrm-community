// Batch/dedup puro do import de pedidos do Omie (Fase 108).
// ZERO I/O: recebe a pagina de pedidos + os resultados de lookup ja resolvidos
// (Sets/Map montados pelo edge a partir de 3 queries .in()) e devolve uma
// DECISAO por pedido. Fonte unica da semantica de skip/dedup: o edge
// (importOrdersPage, 108-02) e o vitest importam este MESMO arquivo. Mantem
// EXATAMENTE a ordem de checagem do importOrdersPage legado (Fase 92-94).

import type { OmiePedidoRaw } from './omie.ts';

/** 'DD/MM/YYYY' -> 'YYYY-MM-DD'. null quando nao parseavel (caller decide default). */
export function parseOmieDate(s: string | undefined | null): string | null {
  if (!s) return null;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s.trim());
  if (!m) return null;
  const [, dd, mm, yyyy] = m;
  return `${yyyy}-${mm}-${dd}`;
}

export function isUuid(s: string | undefined | null): boolean {
  if (!s) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
}

/** Chaves a serem resolvidas por 3 queries .in() (dedupadas). */
export interface OrderPageKeys {
  bornHereUuids: string[]; // codigo_pedido_integracao que sao uuid valido
  omieOrderIds: number[]; // codigo_pedido (nao-null)
  customerCodes: number[]; // codigo_cliente (nao-null)
}

/** Resultado das 3 queries .in() (montado pelo edge). */
export interface OrderPageLookups {
  bornHereIds: Set<string>; // ids de orders_crmecoup achados para bornHereUuids
  importedOmieOrderIds: Set<number>; // omie_order_id ja existentes p/ a org
  contactByCustomerCode: Map<number, string>; // codigo_cliente -> contact_id
}

export type OrderDecisionAction =
  | 'skip_no_cabecalho'
  | 'skip_born_here'
  | 'skip_already_imported'
  | 'skip_no_contact'
  | 'insert';

export interface OrderDecision {
  action: OrderDecisionAction;
  pedido: OmiePedidoRaw;
  contactId: string | null; // preenchido so quando action === 'insert'
  omieOrderId: number | null;
  orderDate: string; // 'YYYY-MM-DD' quando insert; '' caso contrario
}

/** Coleta (dedupada) as chaves de lookup de uma pagina de pedidos. */
export function collectOrderPageKeys(pedidos: OmiePedidoRaw[]): OrderPageKeys {
  const bornHere = new Set<string>();
  const omieIds = new Set<number>();
  const custCodes = new Set<number>();
  for (const p of pedidos || []) {
    const cab = p?.cabecalho;
    if (!cab) continue;
    if (isUuid(cab.codigo_pedido_integracao)) bornHere.add(cab.codigo_pedido_integracao as string);
    if (cab.codigo_pedido != null) omieIds.add(cab.codigo_pedido);
    if (cab.codigo_cliente != null) custCodes.add(cab.codigo_cliente);
  }
  return {
    bornHereUuids: Array.from(bornHere),
    omieOrderIds: Array.from(omieIds),
    customerCodes: Array.from(custCodes),
  };
}

/**
 * Datas de REGISTRO (dInc) VISTAS em toda a pagina - de TODOS os pedidos que
 * parseiam, inclusive os que a classificacao vai pular por dedup/B2C (skip_*).
 * Usa SO `infoCadastro.dInc` (data de registro no Omie), NUNCA
 * `cabecalho.data_previsao` (que pode ser data futura e inflaria o cursor).
 * E a fonte do cursor resumivel (108-03/108-04): o cursor precisa avancar
 * pelo maior dInc VISTO na pagina, nao so pelo dInc dos pedidos efetivamente
 * inseridos - senao uma pagina inteira de ja-importados/B2C-skip trava o
 * avanco (MAJOR-1 da auditoria de planejamento da Fase 108).
 */
export function collectSeenRegistrationDates(pedidos: OmiePedidoRaw[]): string[] {
  return (pedidos || [])
    .map((p) => parseOmieDate(p?.infoCadastro?.dInc))
    .filter((d): d is string => d != null);
}

/**
 * Classifica cada pedido da pagina preservando a ordem de checagem do
 * importOrdersPage legado. NAO faz I/O: os lookups ja vem resolvidos.
 * @param todayISO 'YYYY-MM-DD' default do orderDate (sem relogio real).
 */
export function planOrdersPage(
  pedidos: OmiePedidoRaw[],
  lookups: OrderPageLookups,
  todayISO: string,
): OrderDecision[] {
  const out: OrderDecision[] = [];
  for (const p of pedidos || []) {
    const cab = p?.cabecalho;
    if (!cab) {
      out.push({ action: 'skip_no_cabecalho', pedido: p, contactId: null, omieOrderId: null, orderDate: '' });
      continue;
    }
    const omieOrderId = cab.codigo_pedido ?? null;
    const integracaoUuid = cab.codigo_pedido_integracao;

    if (isUuid(integracaoUuid) && lookups.bornHereIds.has(integracaoUuid as string)) {
      out.push({ action: 'skip_born_here', pedido: p, contactId: null, omieOrderId, orderDate: '' });
      continue;
    }
    if (omieOrderId != null && lookups.importedOmieOrderIds.has(omieOrderId)) {
      out.push({ action: 'skip_already_imported', pedido: p, contactId: null, omieOrderId, orderDate: '' });
      continue;
    }
    const contactId = cab.codigo_cliente != null
      ? (lookups.contactByCustomerCode.get(cab.codigo_cliente) ?? null)
      : null;
    if (!contactId) {
      out.push({ action: 'skip_no_contact', pedido: p, contactId: null, omieOrderId, orderDate: '' });
      continue;
    }
    const orderDate =
      parseOmieDate((p.infoCadastro as { dInc?: string } | undefined)?.dInc) ||
      parseOmieDate(cab.data_previsao) ||
      todayISO;
    out.push({ action: 'insert', pedido: p, contactId, omieOrderId, orderDate });
  }
  return out;
}

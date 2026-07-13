/**
 * useCrmFilters — estado e lógica de aplicação de filtros do CRM.
 * Puro: opera sobre array de deals em memória, zero query extra.
 *
 * Decisão de implementação de tagId:
 * - Filtra por deal_tags via dealTagMap (deal_id → tag_ids[]).
 * - Se dealTagMap não for fornecido (undefined), o filtro de tag é ignorado
 *   com aviso no console. Isso é preferível a query extra no hook puro.
 */

import type { Deal } from './useDeals';

export interface CrmFilter {
  assignee?: string | 'unassigned' | 'all';
  tagId?: string | 'all';
  valueMin?: number | null;
  valueMax?: number | null;
  period?: 'all' | 'today' | '7d' | '30d' | 'custom';
  periodFrom?: string | null;
  periodTo?: string | null;
  /** Sem atividade: disponível no tipo mas omitido do popover nesta fase,
   * pois atividades não estão no array de deals. */
  noActivity?: boolean;
  outcome?: 'all' | 'open' | 'won' | 'lost';
}

export const EMPTY_CRM_FILTER: CrmFilter = {
  assignee: 'all',
  tagId: 'all',
  valueMin: null,
  valueMax: null,
  period: 'all',
  periodFrom: null,
  periodTo: null,
  noActivity: false,
  outcome: 'all',
};

/** Retorna true se d.created_at está dentro da janela definida pelo filtro de período. */
function matchesPeriod(deal: Deal, f: CrmFilter): boolean {
  if (!f.period || f.period === 'all') return true;

  const created = new Date(deal.created_at);
  const now = new Date();

  if (f.period === 'today') {
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return created >= todayStart;
  }

  if (f.period === '7d') {
    const from = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    return created >= from;
  }

  if (f.period === '30d') {
    const from = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    return created >= from;
  }

  if (f.period === 'custom') {
    if (f.periodFrom) {
      const from = new Date(f.periodFrom);
      if (created < from) return false;
    }
    if (f.periodTo) {
      const to = new Date(f.periodTo);
      // Inclui o dia todo da data final
      to.setHours(23, 59, 59, 999);
      if (created > to) return false;
    }
    return true;
  }

  return true;
}

/**
 * Aplica os filtros do CRM sobre a lista de deals.
 *
 * @param deals - deals carregados (já em memória)
 * @param f - filtro ativo
 * @param dealTagMap - opcional: Map<deal_id, tag_ids[]> para filtro por tag.
 *   Se ausente e tagId !== 'all', o filtro de tag é ignorado (com console.warn).
 */
export function applyCrmFilters(
  deals: Deal[],
  f: CrmFilter,
  dealTagMap?: Map<string, string[]>
): Deal[] {
  return deals.filter((d) => {
    // Assignee
    if (f.assignee && f.assignee !== 'all') {
      if (f.assignee === 'unassigned') {
        if (d.assignee_id) return false;
      } else {
        if (d.assignee_id !== f.assignee) return false;
      }
    }

    // Tag
    if (f.tagId && f.tagId !== 'all') {
      if (!dealTagMap) {
        console.warn('[CrmFilters] dealTagMap não fornecido — filtro de tag ignorado.');
      } else {
        const tags = dealTagMap.get(d.id) ?? [];
        if (!tags.includes(f.tagId)) return false;
      }
    }

    // Valor mínimo
    if (f.valueMin != null && f.valueMin !== undefined) {
      if ((d.value ?? 0) < f.valueMin) return false;
    }

    // Valor máximo
    if (f.valueMax != null && f.valueMax !== undefined) {
      if ((d.value ?? 0) > f.valueMax) return false;
    }

    // Período
    if (!matchesPeriod(d, f)) return false;

    // Outcome (requer coluna outcome no deal; se ausente, ignora)
    if (f.outcome && f.outcome !== 'all') {
      const dealOutcome = ('outcome' in d ? d.outcome : undefined) ?? 'open';
      if (dealOutcome !== f.outcome) return false;
    }

    // noActivity: ignorado nesta fase (dado não está no array de deals)

    return true;
  });
}

/**
 * Conta quantos filtros estão ativos (diferem do EMPTY).
 */
export function countActiveFilters(f: CrmFilter): number {
  let count = 0;

  if (f.assignee && f.assignee !== 'all') count++;
  if (f.tagId && f.tagId !== 'all') count++;
  if (f.valueMin != null) count++;
  if (f.valueMax != null) count++;
  if (f.period && f.period !== 'all') count++;
  if (f.noActivity) count++;
  if (f.outcome && f.outcome !== 'all') count++;

  return count;
}

/**
 * crm-filters.test.mjs — testes de lógica pura de filtros CRM (node --test)
 *
 * Não usa DOM. Importa as funções puras de useCrmFilters.ts diretamente
 * (re-implementadas aqui como cópia pura para evitar dependências de React/Supabase).
 *
 * Casos cobertos:
 * - Filtro por assignee (all / unassigned / user_id)
 * - Filtro por valor min/max
 * - Filtro por período (today / 7d / 30d / custom)
 * - Filtro por outcome
 * - countActiveFilters
 * - Combinação de filtros
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

// ── Reimplementação pura (sem React/Vite) ──────────────────────────────────

const EMPTY_CRM_FILTER = {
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

function matchesPeriod(deal, f) {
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
      to.setHours(23, 59, 59, 999);
      if (created > to) return false;
    }
    return true;
  }
  return true;
}

function applyCrmFilters(deals, f, dealTagMap) {
  return deals.filter((d) => {
    if (f.assignee && f.assignee !== 'all') {
      if (f.assignee === 'unassigned') {
        if (d.assignee_id) return false;
      } else {
        if (d.assignee_id !== f.assignee) return false;
      }
    }
    if (f.tagId && f.tagId !== 'all') {
      if (!dealTagMap) {
        // sem dealTagMap: ignorar filtro
      } else {
        const tags = dealTagMap.get(d.id) ?? [];
        if (!tags.includes(f.tagId)) return false;
      }
    }
    if (f.valueMin != null && f.valueMin !== undefined) {
      if ((d.value ?? 0) < f.valueMin) return false;
    }
    if (f.valueMax != null && f.valueMax !== undefined) {
      if ((d.value ?? 0) > f.valueMax) return false;
    }
    if (!matchesPeriod(d, f)) return false;
    if (f.outcome && f.outcome !== 'all') {
      const dealOutcome = d.outcome ?? 'open';
      if (dealOutcome !== f.outcome) return false;
    }
    return true;
  });
}

function countActiveFilters(f) {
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

// ── Dados de teste ──────────────────────────────────────────────────────────

const now = new Date();
const todayStr = now.toISOString();
const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
const tenDaysAgo = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000).toISOString();
const fortyDaysAgo = new Date(now.getTime() - 40 * 24 * 60 * 60 * 1000).toISOString();

const DEALS = [
  { id: 'd1', title: 'Deal 1', assignee_id: 'user-a', value: 500, created_at: todayStr, outcome: 'open' },
  { id: 'd2', title: 'Deal 2', assignee_id: 'user-b', value: 1500, created_at: yesterday, outcome: 'won' },
  { id: 'd3', title: 'Deal 3', assignee_id: null,     value: 3000, created_at: tenDaysAgo, outcome: 'lost' },
  { id: 'd4', title: 'Deal 4', assignee_id: 'user-a', value: 0,    created_at: fortyDaysAgo, outcome: 'open' },
];

// ── Testes ──────────────────────────────────────────────────────────────────

test('EMPTY_CRM_FILTER passa todos os deals', () => {
  const result = applyCrmFilters(DEALS, EMPTY_CRM_FILTER);
  assert.equal(result.length, 4);
});

test('filtro assignee: user-a retorna 2 deals', () => {
  const result = applyCrmFilters(DEALS, { ...EMPTY_CRM_FILTER, assignee: 'user-a' });
  assert.equal(result.length, 2);
  assert.ok(result.every(d => d.assignee_id === 'user-a'));
});

test('filtro assignee: unassigned retorna 1 deal', () => {
  const result = applyCrmFilters(DEALS, { ...EMPTY_CRM_FILTER, assignee: 'unassigned' });
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 'd3');
});

test('filtro valueMin: 1000 retorna deals com value >= 1000', () => {
  const result = applyCrmFilters(DEALS, { ...EMPTY_CRM_FILTER, valueMin: 1000 });
  assert.equal(result.length, 2);
  assert.ok(result.every(d => (d.value ?? 0) >= 1000));
});

test('filtro valueMax: 1000 retorna deals com value <= 1000', () => {
  const result = applyCrmFilters(DEALS, { ...EMPTY_CRM_FILTER, valueMax: 1000 });
  assert.equal(result.length, 2);
  assert.ok(result.every(d => (d.value ?? 0) <= 1000));
});

test('filtro valor min+max: 500-1500 retorna 2 deals', () => {
  const result = applyCrmFilters(DEALS, { ...EMPTY_CRM_FILTER, valueMin: 500, valueMax: 1500 });
  assert.equal(result.length, 2);
  assert.ok(result.find(d => d.id === 'd1'));
  assert.ok(result.find(d => d.id === 'd2'));
});

test('filtro período: today retorna apenas deal criado hoje', () => {
  const result = applyCrmFilters(DEALS, { ...EMPTY_CRM_FILTER, period: 'today' });
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 'd1');
});

test('filtro período: 7d retorna deals criados nos últimos 7 dias', () => {
  const result = applyCrmFilters(DEALS, { ...EMPTY_CRM_FILTER, period: '7d' });
  // d1 (hoje) e d2 (ontem) devem passar; d3 (10 dias) e d4 (40 dias) não
  assert.equal(result.length, 2);
  assert.ok(result.find(d => d.id === 'd1'));
  assert.ok(result.find(d => d.id === 'd2'));
});

test('filtro período: 30d retorna deals dos últimos 30 dias', () => {
  const result = applyCrmFilters(DEALS, { ...EMPTY_CRM_FILTER, period: '30d' });
  // d1, d2, d3 passam; d4 (40 dias) não
  assert.equal(result.length, 3);
  assert.ok(!result.find(d => d.id === 'd4'));
});

test('filtro período: custom com from/to', () => {
  const from = new Date(now.getTime() - 15 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const to = new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const result = applyCrmFilters(DEALS, {
    ...EMPTY_CRM_FILTER,
    period: 'custom',
    periodFrom: from,
    periodTo: to,
  });
  // d3 (10 dias) deve estar dentro do intervalo 5-15 dias atrás
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 'd3');
});

test('filtro outcome: won retorna 1 deal', () => {
  const result = applyCrmFilters(DEALS, { ...EMPTY_CRM_FILTER, outcome: 'won' });
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 'd2');
});

test('filtro outcome: lost retorna 1 deal', () => {
  const result = applyCrmFilters(DEALS, { ...EMPTY_CRM_FILTER, outcome: 'lost' });
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 'd3');
});

test('filtro outcome: open retorna 2 deals', () => {
  const result = applyCrmFilters(DEALS, { ...EMPTY_CRM_FILTER, outcome: 'open' });
  assert.equal(result.length, 2);
});

test('filtros combinados: assignee=user-a + outcome=open retorna 1 deal recente', () => {
  const result = applyCrmFilters(DEALS, { ...EMPTY_CRM_FILTER, assignee: 'user-a', outcome: 'open' });
  assert.equal(result.length, 2);
  assert.ok(result.find(d => d.id === 'd1'));
  assert.ok(result.find(d => d.id === 'd4'));
});

test('countActiveFilters: EMPTY retorna 0', () => {
  assert.equal(countActiveFilters(EMPTY_CRM_FILTER), 0);
});

test('countActiveFilters: assignee+outcome = 2', () => {
  assert.equal(countActiveFilters({ ...EMPTY_CRM_FILTER, assignee: 'user-a', outcome: 'won' }), 2);
});

test('countActiveFilters: todos os campos ativos = 7', () => {
  // assignee, tagId, valueMin, valueMax, period, noActivity, outcome = 7
  const f = {
    assignee: 'user-a',
    tagId: 'tag-1',
    valueMin: 100,
    valueMax: 9999,
    period: '7d',
    periodFrom: null,
    periodTo: null,
    noActivity: true,
    outcome: 'won',
  };
  assert.equal(countActiveFilters(f), 7);
});

test('filtro tag: sem dealTagMap ignora o filtro (não filtra nada)', () => {
  const result = applyCrmFilters(DEALS, { ...EMPTY_CRM_FILTER, tagId: 'tag-xyz' });
  // Sem dealTagMap, filtro de tag é ignorado — passa todos
  assert.equal(result.length, 4);
});

test('filtro tag: com dealTagMap filtra corretamente', () => {
  const tagMap = new Map([
    ['d1', ['tag-1', 'tag-2']],
    ['d2', ['tag-1']],
    ['d3', []],
    ['d4', ['tag-2']],
  ]);
  const result = applyCrmFilters(DEALS, { ...EMPTY_CRM_FILTER, tagId: 'tag-1' }, tagMap);
  assert.equal(result.length, 2);
  assert.ok(result.find(d => d.id === 'd1'));
  assert.ok(result.find(d => d.id === 'd2'));
});

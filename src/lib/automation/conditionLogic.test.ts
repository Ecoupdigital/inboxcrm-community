import { describe, it, expect } from 'vitest';
import {
  elapsedExceeds, contactAgeMatches, hasTagDecision, anyDealWithOutcome, safeRegexTest,
} from '../../../supabase/functions/automation-executor/_logic.ts';

const NOW = Date.parse('2026-07-09T12:00:00Z');
const daysAgo = (n: number) => new Date(NOW - n * 86_400_000).toISOString();

describe('elapsedExceeds (Fase 101-01 infra grupo B)', () => {
  it('positivo: from 40 dias atrás, amount=30 dias → true', () => {
    expect(elapsedExceeds(daysAgo(40), 30, 'days', NOW)).toBe(true);
  });
  it('negativo: from 10 dias atrás, amount=30 dias → false', () => {
    expect(elapsedExceeds(daysAgo(10), 30, 'days', NOW)).toBe(false);
  });
  it('dado ausente: from null → false', () => {
    expect(elapsedExceeds(null, 30, 'days', NOW)).toBe(false);
  });
  it('string inválida → false (nunca lança)', () => {
    expect(elapsedExceeds('nao-e-uma-data', 30, 'days', NOW)).toBe(false);
  });
});

describe('contactAgeMatches (#20 contact_age)', () => {
  it('positivo: operator greater_than, contato criado há 40 dias, amount=30 → true', () => {
    expect(contactAgeMatches(daysAgo(40), 'greater_than', 30, 'days', NOW)).toBe(true);
  });
  it('negativo: operator greater_than, contato criado há 10 dias, amount=30 → false', () => {
    expect(contactAgeMatches(daysAgo(10), 'greater_than', 30, 'days', NOW)).toBe(false);
  });
  it('less_than positivo: contato criado há 5 dias, amount=30 → true', () => {
    expect(contactAgeMatches(daysAgo(5), 'less_than', 30, 'days', NOW)).toBe(true);
  });
  it('dado ausente: created_at undefined → false', () => {
    expect(contactAgeMatches(undefined, 'greater_than', 30, 'days', NOW)).toBe(false);
  });
});

describe('hasTagDecision (#1 has_tag)', () => {
  it('positivo: mode any, uma tag presente → true', () => {
    expect(hasTagDecision(['a', 'b'], ['b', 'c'], 'any')).toBe(true);
  });
  it('negativo: mode any, nenhuma presente → false', () => {
    expect(hasTagDecision(['x', 'y'], ['a', 'b'], 'any')).toBe(false);
  });
  it('dado ausente: presentTagIds null → false (any)', () => {
    expect(hasTagDecision(null, ['a'], 'any')).toBe(false);
  });
  it('mode all: todas presentes → true', () => {
    expect(hasTagDecision(['a', 'b', 'c'], ['a', 'b'], 'all')).toBe(true);
  });
  it('mode all: falta uma → false', () => {
    expect(hasTagDecision(['a'], ['a', 'b'], 'all')).toBe(false);
  });
  it('mode none NÃO-ÓBVIO: entidade vazia (sem nenhuma tag) → true', () => {
    expect(hasTagDecision([], ['a'], 'none')).toBe(true);
  });
  it('mode none: tag presente → false', () => {
    expect(hasTagDecision(['a'], ['a'], 'none')).toBe(false);
  });
  it('config vazia NÃO-ÓBVIO: wantedTagIds=[] → false (mesmo com present preenchido)', () => {
    expect(hasTagDecision(['a'], [], 'any')).toBe(false);
  });
});

describe('anyDealWithOutcome (#4 has_open_deal / #5 is_customer)', () => {
  it('positivo: existe deal com outcome=open → true', () => {
    expect(anyDealWithOutcome([{ outcome: 'won' }, { outcome: 'open' }], 'open')).toBe(true);
  });
  it('negativo NÃO-ÓBVIO: só won/lost, buscando open → false', () => {
    expect(anyDealWithOutcome([{ outcome: 'won' }, { outcome: 'lost' }], 'open')).toBe(false);
  });
  it('dado ausente: deals null → false', () => {
    expect(anyDealWithOutcome(null, 'won')).toBe(false);
  });
  it('dado ausente: deals array vazio → false', () => {
    expect(anyDealWithOutcome([], 'won')).toBe(false);
  });
});

describe('safeRegexTest (#17 message_matches_regex, guard ReDoS)', () => {
  it('positivo: pattern casa texto → matched true, error null', () => {
    expect(safeRegexTest('preco', 'i', 'qual o Preco?')).toEqual({ matched: true, error: null });
  });
  it('negativo: pattern não casa → matched false, error null', () => {
    expect(safeRegexTest('xyz123', 'i', 'ola mundo')).toEqual({ matched: false, error: null });
  });
  it('dado ausente: pattern vazio → matched false, error null', () => {
    expect(safeRegexTest('', 'i', 'texto qualquer')).toEqual({ matched: false, error: null });
  });
  it('dado ausente: text vazio → matched false, error null', () => {
    expect(safeRegexTest('abc', 'i', '')).toEqual({ matched: false, error: null });
  });
  it('NÃO-ÓBVIO: regex inválido → matched false + error truthy, nunca lança', () => {
    const r = safeRegexTest('(', 'i', 'qualquer coisa');
    expect(r.matched).toBe(false);
    expect(r.error).toBeTruthy();
  });
  it('NÃO-ÓBVIO: flag g é descartada mas match ainda funciona (whitelist imsu)', () => {
    expect(safeRegexTest('a', 'gi', 'aaa').matched).toBe(true);
  });
  it('pattern longo demais → matched false + error pattern_too_long', () => {
    const longPattern = 'a'.repeat(1_001);
    expect(safeRegexTest(longPattern, 'i', 'aaa')).toEqual({ matched: false, error: 'pattern_too_long' });
  });
});

import { describe, it, expect } from 'vitest';
import {
  isWithinHourWindow, interpretMoveResult, interpretCampaignDispatch, foldForMatch,
} from '../../../supabase/functions/automation-executor/_logic.ts';

const h = (hh: number, mm = 0) => hh * 60 + mm;

describe('COND-03 business_hours (faixa circular)', () => {
  it('normal 09:00-18:00', () => {
    expect(isWithinHourWindow(h(10), h(9), h(18))).toBe(true);
    expect(isWithinHourWindow(h(8), h(9), h(18))).toBe(false);
    expect(isWithinHourWindow(h(18), h(9), h(18))).toBe(false);
  });
  it('overnight 22:00-06:00 (bug antigo = sempre false)', () => {
    expect(isWithinHourWindow(h(23), h(22), h(6))).toBe(true);
    expect(isWithinHourWindow(h(2), h(22), h(6))).toBe(true);
    expect(isWithinHourWindow(h(12), h(22), h(6))).toBe(false);
    expect(isWithinHourWindow(h(6), h(22), h(6))).toBe(false);
  });
});

describe('CRMW-04 interpretMoveResult', () => {
  it('0 linhas → false + reason', () => {
    expect(interpretMoveResult(0)).toEqual({ deal_moved: false, reason: 'deal_not_found' });
  });
  it('>=1 → true', () => { expect(interpretMoveResult(1)).toEqual({ deal_moved: true }); });
});

describe('MSG-01 interpretCampaignDispatch', () => {
  it('invokeErr → ok:false', () => {
    expect(interpretCampaignDispatch('Edge Function returned 400', null).ok).toBe(false);
  });
  it('data.error → ok:false', () => {
    expect(interpretCampaignDispatch(null, 'canal gupshup não suportado').ok).toBe(false);
  });
  it('sem erro → ok:true', () => {
    expect(interpretCampaignDispatch(null, null)).toEqual({ ok: true, error: null });
  });
});

describe('COND-04 foldForMatch', () => {
  it('acento + case-insensitive por padrão', () => {
    expect(foldForMatch('Preço', false)).toBe('preco');
    expect(foldForMatch('preco', false)).toBe('preco');
  });
  it('case_sensitive mantém caixa, dobra acento', () => {
    expect(foldForMatch('Preço', true)).toBe('Preco');
  });
});

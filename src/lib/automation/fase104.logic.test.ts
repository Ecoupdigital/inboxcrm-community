import { describe, it, expect } from 'vitest';
import {
  computeDealTotal, resolveOutcomeUpdates, decideLossReason, parseInterpolatedNumber,
  parseDateInput, formatDateInTimezone, resolveLoopCap, resolveLoopItems,
  collectForEachBodyNodeIds, isForbiddenInLoopBody,
} from '../../../supabase/functions/automation-executor/_logic.ts';

const NOW = Date.parse('2026-07-10T15:00:00Z');
const NOW_ISO = new Date(NOW).toISOString();

describe('Fase 104-05: computeDealTotal', () => {
  it('2 itens + ajustes', () => {
    expect(computeDealTotal([{ quantity: 2, unit_price: 10 }, { quantity: 1, unit_price: 5 }], { discount: 3, addition: 2, freight: 1 })).toBe(25);
  });
  it('só ajustes (sem itens)', () => {
    expect(computeDealTotal([], { discount: 5, addition: 0, freight: 0 })).toBe(-5);
  });
  it('quantity null vira 0', () => {
    expect(computeDealTotal([{ quantity: null, unit_price: 10 }], {})).toBe(0);
  });
  it('arredondamento a 2 casas', () => {
    expect(computeDealTotal([{ quantity: 3, unit_price: 0.1 }], {})).toBe(0.3);
  });
});

describe('Fase 104-05: resolveOutcomeUpdates', () => {
  it('won: closed_at preenchido, loss_reason_id null', () => {
    expect(resolveOutcomeUpdates('won', null, NOW_ISO)).toEqual({ outcome: 'won', closed_at: NOW_ISO, loss_reason_id: null });
  });
  it('lost: closed_at preenchido, loss_reason_id propagado', () => {
    expect(resolveOutcomeUpdates('lost', 'reason-1', NOW_ISO)).toEqual({ outcome: 'lost', closed_at: NOW_ISO, loss_reason_id: 'reason-1' });
  });
  it('open: closed_at null, loss_reason_id sempre null (ignora argumento)', () => {
    expect(resolveOutcomeUpdates('open', 'reason-1', NOW_ISO)).toEqual({ outcome: 'open', closed_at: null, loss_reason_id: null });
  });
});

describe('Fase 104-05: decideLossReason', () => {
  it('nome fornecido + encontrado -> ok', () => {
    expect(decideLossReason('Preço', 'reason-1', true)).toEqual({ ok: true, loss_reason_id: 'reason-1' });
  });
  it('nome fornecido + não encontrado -> erro honesto (não cria motivo)', () => {
    const r = decideLossReason('Inexistente', null, false);
    expect(r.ok).toBe(false);
    expect(r.loss_reason_id).toBeNull();
    expect(r.error).toMatch(/não encontrado/);
  });
  it('nome ausente + org exige motivo -> erro', () => {
    const r = decideLossReason('', null, true);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/exige motivo/);
  });
  it('nome ausente + org não exige -> ok sem motivo', () => {
    expect(decideLossReason('', null, false)).toEqual({ ok: true, loss_reason_id: null });
  });
});

describe('Fase 104-05: parseInterpolatedNumber', () => {
  it("'' -> absent", () => { expect(parseInterpolatedNumber('')).toEqual({ kind: 'absent' }); });
  it('null/undefined -> absent', () => {
    expect(parseInterpolatedNumber(null)).toEqual({ kind: 'absent' });
    expect(parseInterpolatedNumber(undefined)).toEqual({ kind: 'absent' });
  });
  it("'abc' -> invalid", () => { expect(parseInterpolatedNumber('abc')).toEqual({ kind: 'invalid', raw: 'abc' }); });
  it("'12,5' -> number 12.5 (vírgula decimal)", () => { expect(parseInterpolatedNumber('12,5')).toEqual({ kind: 'number', value: 12.5 }); });
  it("'10' -> number 10", () => { expect(parseInterpolatedNumber('10')).toEqual({ kind: 'number', value: 10 }); });
});

describe('Fase 104-05: parseDateInput', () => {
  it('ISO string -> ms', () => { expect(parseDateInput('2026-07-10T15:00:00Z')).toBe(NOW); });
  it('epoch em string -> ms', () => { expect(parseDateInput(String(NOW))).toBe(NOW); });
  it('Date object -> ms', () => { expect(parseDateInput(new Date(NOW))).toBe(NOW); });
  it('número -> mesmo valor', () => { expect(parseDateInput(NOW)).toBe(NOW); });
  it('lixo -> null', () => { expect(parseDateInput('lixo')).toBeNull(); });
  it('null/undefined -> null', () => { expect(parseDateInput(null)).toBeNull(); expect(parseDateInput(undefined)).toBeNull(); });
});

describe('Fase 104-05: formatDateInTimezone', () => {
  it('America/Sao_Paulo (UTC-3, sem DST em julho)', () => {
    expect(formatDateInTimezone(NOW, 'DD/MM/YYYY HH:mm', 'America/Sao_Paulo')).toBe('10/07/2026 12:00');
  });
  it('UTC', () => {
    expect(formatDateInTimezone(NOW, 'DD/MM/YYYY HH:mm', 'UTC')).toBe('10/07/2026 15:00');
  });
  it('token desconhecido é preservado', () => {
    expect(formatDateInTimezone(NOW, 'DD/MM/YYYY XX', 'UTC')).toBe('10/07/2026 XX');
  });
});

describe('Fase 104-05: resolveLoopCap', () => {
  it('undefined -> 100 (default)', () => { expect(resolveLoopCap(undefined)).toBe(100); });
  it('500 -> clamp 100', () => { expect(resolveLoopCap(500)).toBe(100); });
  it('0 -> 100 (inválido, cai no default)', () => { expect(resolveLoopCap(0)).toBe(100); });
  it('25 -> 25', () => { expect(resolveLoopCap(25)).toBe(25); });
});

describe('Fase 104-05: resolveLoopItems', () => {
  it('array direto', () => { expect(resolveLoopItems([1, 2, 3])).toEqual({ items: [1, 2, 3] }); });
  it('string JSON de array', () => { expect(resolveLoopItems('[1,2]')).toEqual({ items: [1, 2] }); });
  it("'{}' (JSON válido mas não-array) -> erro honesto", () => {
    expect(resolveLoopItems('{}')).toEqual({ items: null, reason: 'source_not_array' });
  });
  it('vazio/null/undefined -> graceful (source_empty)', () => {
    expect(resolveLoopItems('')).toEqual({ items: [], reason: 'source_empty' });
    expect(resolveLoopItems(null)).toEqual({ items: [], reason: 'source_empty' });
    expect(resolveLoopItems(undefined)).toEqual({ items: [], reason: 'source_empty' });
  });
});

describe('Fase 104-05: collectForEachBodyNodeIds', () => {
  it('corpo linear', () => {
    const edges = [
      { source_node_id: 'loop1', target_node_id: 'n1', source_handle: 'loop' },
      { source_node_id: 'n1', target_node_id: 'n2' },
      { source_node_id: 'n2', target_node_id: 'n3' },
    ];
    expect(collectForEachBodyNodeIds('loop1', edges)).toEqual(new Set(['n1', 'n2', 'n3']));
  });
  it('corpo em diamante', () => {
    const edges = [
      { source_node_id: 'loop1', target_node_id: 'n1', source_handle: 'loop' },
      { source_node_id: 'n1', target_node_id: 'n2' },
      { source_node_id: 'n1', target_node_id: 'n3' },
      { source_node_id: 'n2', target_node_id: 'n4' },
      { source_node_id: 'n3', target_node_id: 'n4' },
    ];
    expect(collectForEachBodyNodeIds('loop1', edges)).toEqual(new Set(['n1', 'n2', 'n3', 'n4']));
  });
  it("ignora handle 'done' (só entra pela saída loop)", () => {
    const edges = [
      { source_node_id: 'loop1', target_node_id: 'n1', source_handle: 'loop' },
      { source_node_id: 'loop1', target_node_id: 'after1', source_handle: 'done' },
    ];
    expect(collectForEachBodyNodeIds('loop1', edges)).toEqual(new Set(['n1']));
  });
  it('exclui o próprio loop mesmo com ciclo de volta', () => {
    const edges = [
      { source_node_id: 'loop1', target_node_id: 'n1', source_handle: 'loop' },
      { source_node_id: 'n1', target_node_id: 'loop1' },
    ];
    expect(collectForEachBodyNodeIds('loop1', edges)).toEqual(new Set(['n1']));
  });
});

describe('Fase 104-05: isForbiddenInLoopBody', () => {
  it('wait_time é proibido', () => { expect(isForbiddenInLoopBody('wait_time', {})).toBe(true); });
  it('for_each aninhado é proibido', () => { expect(isForbiddenInLoopBody('for_each', {})).toBe(true); });
  it('send_message com botões e wait_for_reply omitido (default true) é proibido', () => {
    expect(isForbiddenInLoopBody('send_message', { buttons: [{ id: 'btn_a', text: 'Sim' }] })).toBe(true);
  });
  it('send_message com botões e wait_for_reply===false (fire-and-forget) é permitido', () => {
    expect(isForbiddenInLoopBody('send_message', { buttons: [{ id: 'btn_a', text: 'Sim' }], wait_for_reply: false })).toBe(false);
  });
  it('send_message sem botões é permitido', () => {
    expect(isForbiddenInLoopBody('send_message', {})).toBe(false);
  });
  it('create_deal é permitido', () => { expect(isForbiddenInLoopBody('create_deal', {})).toBe(false); });
});

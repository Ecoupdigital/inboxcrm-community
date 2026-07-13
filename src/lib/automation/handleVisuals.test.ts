import { describe, it, expect } from 'vitest';
import { getHandleKind, getHandleColor, getHandleClass } from './handleVisuals';

describe('getHandleKind', () => {
  it.each([
    ['true', 'positive'],
    ['false', 'negative'],
    ['timeout', 'timeout'],
    ['btn_a1b2c3d4', 'button'],
  ])('id %s vira kind %s', (id, expected) => {
    expect(getHandleKind(id)).toBe(expected);
  });

  it.each([
    [null],
    [undefined],
    [''],
  ])('id vazio/ausente (%s) vira neutral', (id) => {
    expect(getHandleKind(id)).toBe('neutral');
  });

  it("'default' (saída final do conversation) vira neutral", () => {
    expect(getHandleKind('default')).toBe('neutral');
  });

  it.each([
    ['btn_'], // sem sufixo
    ['btn_A1B2'], // maiúscula fora do contrato
    ['button_x'], // prefixo errado
    ['timeout_no_answer'], // NÃO é o literal 'timeout'
    ['caso_vip'], // id arbitrário de switch
  ])("id fora do contrato (%s) vira neutral", (id) => {
    expect(getHandleKind(id)).toBe('neutral');
  });
});

describe('getHandleColor', () => {
  it.each([
    ['positive', 'hsl(var(--success))'],
    ['negative', 'hsl(var(--destructive))'],
    ['timeout', 'hsl(var(--warning))'],
    ['button', 'hsl(var(--primary))'],
    ['neutral', 'hsl(var(--border-visible))'],
  ] as const)('kind %s vira cor %s', (kind, expected) => {
    expect(getHandleColor(kind)).toBe(expected);
  });
});

describe('getHandleClass', () => {
  it.each([
    ['positive', '!bg-success !border-success-foreground/30'],
    ['negative', '!bg-destructive !border-destructive-foreground/30'],
    ['timeout', '!bg-warning !border-warning-foreground/30'],
    ['button', '!bg-primary !border-primary-foreground/30'],
    ['neutral', ''],
  ] as const)('kind %s vira classe %s', (kind, expected) => {
    expect(getHandleClass(kind)).toBe(expected);
  });
});

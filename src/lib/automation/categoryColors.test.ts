import { describe, it, expect } from 'vitest';
import { categoryToken, categoryColor } from './categoryColors';

describe('categoryToken', () => {
  it.each([
    ['triggers', '--node-trigger'],
    ['ai', '--node-ai'],
    ['conditions', '--node-condition'],
    ['actions', '--node-action'],
    ['delays', '--node-delay'],
    ['advanced', '--node-advanced'],
    ['utilities', '--node-utility'],
  ])('categoria %s devolve o token %s', (category, expected) => {
    expect(categoryToken(category)).toBe(expected);
  });

  it.each([
    ['trigger', '--node-trigger'],
    ['condition', '--node-condition'],
    ['action', '--node-action'],
    ['delay', '--node-delay'],
    ['utility', '--node-utility'],
  ])('categoria desconhecida com nodeType %s cai no fallback %s', (nodeType, expected) => {
    expect(categoryToken(undefined, nodeType)).toBe(expected);
    expect(categoryToken('categoria-inexistente', nodeType)).toBe(expected);
  });

  it('sem categoria e sem nodeType devolve --node-action', () => {
    expect(categoryToken(undefined)).toBe('--node-action');
    expect(categoryToken('categoria-inexistente')).toBe('--node-action');
    expect(categoryToken('categoria-inexistente', 'tipo-inexistente')).toBe('--node-action');
  });
});

describe('categoryColor', () => {
  it('sem alpha gera hsl(var(--node-x))', () => {
    expect(categoryColor('triggers')).toBe('hsl(var(--node-trigger))');
  });

  it('com alpha gera hsl(var(--node-x) / alpha)', () => {
    expect(categoryColor('triggers', { alpha: 0.12 })).toBe('hsl(var(--node-trigger) / 0.12)');
  });

  it('repassa nodeType como fallback quando a categoria é desconhecida', () => {
    expect(categoryColor(undefined, { nodeType: 'action' })).toBe('hsl(var(--node-action))');
    expect(categoryColor(undefined, { alpha: 0.25, nodeType: 'action' })).toBe('hsl(var(--node-action) / 0.25)');
  });
});

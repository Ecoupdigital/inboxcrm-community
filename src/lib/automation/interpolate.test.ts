import { describe, it, expect } from 'vitest';
// Fase 100-02: importa a MESMA função Deno que o automation-executor usa (fonte única).
import { getValueFromContext, interpolateTemplate } from '../../../supabase/functions/_shared/interpolate.ts';

const context = {
  contact: { name: 'Maria' },
  channel_type: 'whatsapp_cloud',
  variables: { ai_response: 'olá', token: 'abc123' },
};

describe('interpolateTemplate (legado + F4 blankUnresolved)', () => {
  it('resolve caminho existente igual com ou sem blank', () => {
    expect(interpolateTemplate('Oi {{contact.name}}', context)).toBe('Oi Maria');
    expect(interpolateTemplate('Oi {{contact.name}}', context, { blankUnresolved: true })).toBe('Oi Maria');
  });

  it('LEGADO (sem blank): não-resolvido mantém o literal {{...}}', () => {
    expect(interpolateTemplate('{{contact.nome}}', context)).toBe('{{contact.nome}}');
  });

  it('F4 (blankUnresolved=true): não-resolvido vira string vazia', () => {
    expect(interpolateTemplate('Oi {{contact.nome}}', context, { blankUnresolved: true })).toBe('Oi ');
  });

  it('template vazio retorna string vazia', () => {
    expect(interpolateTemplate('', context)).toBe('');
  });

  it('múltiplos placeholders, um resolvido e outro não (F4 só o não-resolvido some)', () => {
    expect(
      interpolateTemplate('Nome: {{contact.name}} Cupom: {{variables.cupom}}', context, { blankUnresolved: true })
    ).toBe('Nome: Maria Cupom: ');
  });
});

describe('getValueFromContext', () => {
  it('caminho de 1 segmento cai em variables quando não existe na raiz', () => {
    expect(getValueFromContext('token', context)).toBe('abc123');
  });

  it('caminho pontilhado explícito variables.<nome>', () => {
    expect(getValueFromContext('variables.ai_response', context)).toBe('olá');
  });

  it('path vazio retorna null', () => {
    expect(getValueFromContext('', context)).toBeNull();
  });

  it('caminho inexistente retorna null', () => {
    expect(getValueFromContext('contact.sobrenome', context)).toBeNull();
  });
});

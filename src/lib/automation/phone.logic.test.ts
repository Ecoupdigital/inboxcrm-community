import { describe, it, expect } from 'vitest';
import { normalizePhoneNumber, normalizeBrazilianNumber, getPhoneVariations, parsePhone } from '../../../supabase/functions/_shared/phone.ts';

describe('Fase 104-05: phone.ts fonte única', () => {
  it('normalizePhoneNumber preserva internacional (sem 55 cego)', () => {
    expect(normalizePhoneNumber('34600111222')).toBe('34600111222');
  });

  it('normalizePhoneNumber celular local de 11 dígitos ganha 55', () => {
    expect(normalizePhoneNumber('51999887766')).toBe('5551999887766');
  });

  it('normalizePhoneNumber fixo local de 10 dígitos ganha 55', () => {
    expect(normalizePhoneNumber('5133224455')).toBe('555133224455');
  });

  it('normalizeBrazilianNumber NÃO adiciona 9º dígito (regressão BUG-001)', () => {
    expect(normalizeBrazilianNumber('5195877046')).toBe('5195877046');
  });

  it('normalizePhoneNumber limpa não-dígitos antes de normalizar', () => {
    expect(normalizePhoneNumber('+55 (51) 99988-7766')).toBe('5551999887766');
  });

  it('getPhoneVariations de celular com 9º dígito contém versão sem o 9º', () => {
    const variations = getPhoneVariations('5551999887766');
    expect(variations).toContain('555199887766');
    expect(variations).toContain('5199887766');
  });

  it('getPhoneVariations de fixo (sem 9º, não celular) não gera versão com 9º', () => {
    const variations = getPhoneVariations('555133224455');
    expect(variations).toEqual(['555133224455', '5133224455']);
  });

  it('getPhoneVariations de celular de 10 dígitos (sem 9º) adiciona versão com 9º', () => {
    const variations = getPhoneVariations('555199887766');
    expect(variations).toContain('5551999887766');
    expect(variations).toContain('51999887766');
  });

  it('parsePhone internacional preservado, is_br false', () => {
    const p = parsePhone('34600111222');
    expect(p.e164).toBe('34600111222');
    expect(p.is_br).toBe(false);
    expect(p.ddd).toBeNull();
    expect(p.local).toBeNull();
    expect(p.has_ninth_digit).toBe(false);
  });

  it('parsePhone celular local vira BR com 9º dígito', () => {
    const p = parsePhone('51999887766');
    expect(p.e164).toBe('5551999887766');
    expect(p.is_br).toBe(true);
    expect(p.ddd).toBe('51');
    expect(p.local).toBe('999887766');
    expect(p.has_ninth_digit).toBe(true);
  });

  it('parsePhone fixo local vira BR sem 9º dígito', () => {
    const p = parsePhone('5133224455');
    expect(p.e164).toBe('555133224455');
    expect(p.is_br).toBe(true);
    expect(p.ddd).toBe('51');
    expect(p.local).toBe('33224455');
    expect(p.has_ninth_digit).toBe(false);
  });

  it('parsePhone NÃO adiciona 9º dígito em número legado de 8 dígitos (regressão BUG-001)', () => {
    const p = parsePhone('555195877046');
    expect(p.e164).toBe('555195877046');
    expect(p.is_br).toBe(true);
    expect(p.local).toBe('95877046');
    expect(p.has_ninth_digit).toBe(false);
  });

  it('parsePhone limpa formatação (+55, parênteses, hífen)', () => {
    const p = parsePhone('+55 (51) 99988-7766');
    expect(p.e164).toBe('5551999887766');
    expect(p.is_br).toBe(true);
    expect(p.ddd).toBe('51');
    expect(p.has_ninth_digit).toBe(true);
  });

  it('parsePhone vazio/null retorna e164 vazio e variations []', () => {
    expect(parsePhone('')).toEqual({ e164: '', is_br: false, ddd: null, local: null, has_ninth_digit: false, variations: [] });
    expect(parsePhone(null)).toEqual({ e164: '', is_br: false, ddd: null, local: null, has_ninth_digit: false, variations: [] });
    expect(parsePhone(undefined)).toEqual({ e164: '', is_br: false, ddd: null, local: null, has_ninth_digit: false, variations: [] });
  });
});

// Fase 104-06a: migração de campaigns-process/boosts-process (só usavam a cópia legada
// de getPhoneVariations, agora removida, pra matching de supressão) pra esta fonte única.
// Casos complementares que provam que a troca NÃO muda a supressão para números BR
// (paridade byte-a-byte com o que a cópia legada gerava) e fecha os gaps não cobertos
// acima (12 dígitos já com 55 sem 9º, número curto demais, variações de internacional).
describe('Fase 104-06a: paridade com a normalização legada (migração campaigns/boosts)', () => {
  it('normalizePhoneNumber 10 dígitos local não injeta 9º dígito', () => {
    expect(normalizePhoneNumber('1187654321')).toBe('551187654321');
  });

  it('normalizePhoneNumber 12 dígitos já com 55 não injeta 9º dígito', () => {
    expect(normalizePhoneNumber('551187654321')).toBe('551187654321');
  });

  it('normalizePhoneNumber número curto demais é preservado', () => {
    expect(normalizePhoneNumber('123')).toBe('123');
  });

  it('getPhoneVariations: mesmo SET para forma com e sem 55 (paridade BR, celular)', () => {
    const withCountry = new Set(getPhoneVariations('11987654321'));
    const withoutCountry = new Set(getPhoneVariations('1187654321'));
    const expected = new Set(['5511987654321', '11987654321', '551187654321', '1187654321']);
    expect(withCountry).toEqual(expected);
    expect(withoutCountry).toEqual(expected);
  });

  it('getPhoneVariations: internacional não gera variações BR-ificadas corrompidas', () => {
    expect(new Set(getPhoneVariations('34612345678'))).toEqual(new Set(['34612345678']));
  });

  it('getPhoneVariations: fixo de 10 dígitos (DDD + fixo cru, sem 55) não ganha forma com 9º', () => {
    expect(new Set(getPhoneVariations('1132654321'))).toEqual(new Set(['551132654321', '1132654321']));
  });
});

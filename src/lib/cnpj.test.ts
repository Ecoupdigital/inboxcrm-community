import { describe, it, expect } from 'vitest';
import { normalizeCnpj, isValidCnpj, formatCnpj } from './cnpj';

describe('normalizeCnpj', () => {
  it('remove mascara e retorna 14 digitos', () => {
    expect(normalizeCnpj('04.252.011/0001-10')).toBe('04252011000110');
  });

  it('retorna null se nao sobrarem exatamente 14 digitos', () => {
    expect(normalizeCnpj('123')).toBeNull();
    expect(normalizeCnpj('')).toBeNull();
  });
});

describe('isValidCnpj', () => {
  it('aceita CNPJ valido (formatado)', () => {
    expect(isValidCnpj('04.252.011/0001-10')).toBe(true);
  });

  it('aceita o mesmo CNPJ valido limpo (sem mascara)', () => {
    expect(isValidCnpj('04252011000110')).toBe(true);
  });

  it('rejeita CNPJ com digito verificador errado', () => {
    expect(isValidCnpj('04.252.011/0001-11')).toBe(false);
  });

  it('rejeita sequencia de 14 digitos iguais', () => {
    expect(isValidCnpj('11111111111111')).toBe(false);
  });

  it('rejeita entrada sem 14 digitos', () => {
    expect(isValidCnpj('123')).toBe(false);
    expect(isValidCnpj('')).toBe(false);
  });
});

describe('formatCnpj', () => {
  it('formata 14 digitos para XX.XXX.XXX/XXXX-XX', () => {
    expect(formatCnpj('04252011000110')).toBe('04.252.011/0001-10');
  });

  it('retorna o input original se nao tiver 14 digitos', () => {
    expect(formatCnpj('123')).toBe('123');
  });
});

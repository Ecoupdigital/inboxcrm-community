import { describe, it, expect } from 'vitest';
import {
  formatContactAddress,
  hasAnyContactInfo,
  isReservedContactAttrKey,
  attrString,
} from './contactInfoDisplay';

describe('attrString', () => {
  it('retorna null para vazio', () => {
    expect(attrString({ a: '' }, 'a')).toBeNull();
    expect(attrString({ a: '  ' }, 'a')).toBeNull();
    expect(attrString(null, 'a')).toBeNull();
  });
  it('trim', () => {
    expect(attrString({ a: '  x  ' }, 'a')).toBe('x');
  });
});

describe('formatContactAddress', () => {
  it('prioriza address string', () => {
    expect(
      formatContactAddress({
        address: 'Rua A, 1',
        municipio: 'POA',
      })
    ).toBe('Rua A, 1');
  });
  it('monta de peças', () => {
    expect(
      formatContactAddress({
        logradouro: 'Av Bruno',
        numero: '1330',
        municipio: 'São Sebastião do Caí',
        uf: 'RS',
        cep: '95760000',
      })
    ).toBe('Av Bruno, 1330 · São Sebastião do Caí/RS · 95760-000');
  });
});

describe('hasAnyContactInfo', () => {
  it('false quando vazio', () => {
    expect(hasAnyContactInfo({})).toBe(false);
  });
  it('true com cnpj ou omie', () => {
    expect(hasAnyContactInfo({ cnpj: '28180051000161' })).toBe(true);
    expect(hasAnyContactInfo({ omie_customer_code: 6410524412 })).toBe(true);
  });
  it('true com email', () => {
    expect(hasAnyContactInfo({ email: 'a@b.com' })).toBe(true);
  });
});

describe('isReservedContactAttrKey', () => {
  it('company e address reservados', () => {
    expect(isReservedContactAttrKey('company')).toBe(true);
    expect(isReservedContactAttrKey('address')).toBe(true);
    expect(isReservedContactAttrKey('industry')).toBe(false);
  });
});

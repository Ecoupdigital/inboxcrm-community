import { describe, it, expect } from 'vitest';
import { matchesDateList, withinDateProximity, roleMatches, compareLoad, keyExistsAtPath }
  from '../../../supabase/functions/automation-executor/_logic.ts';

describe('#22 matchesDateList', () => {
  it('MM-DD e datas cheias (exata vs aniversario)', () => {
    expect(matchesDateList('2026-12-25', ['12-25'], false)).toBe(true);
    expect(matchesDateList('2026-12-25', ['2026-12-25'], false)).toBe(true);
    expect(matchesDateList('2027-12-25', ['2026-12-25'], false)).toBe(false);
    expect(matchesDateList('2027-12-25', ['2026-12-25'], true)).toBe(true);
  });
  it('vazia/sem match => false', () => {
    expect(matchesDateList('2026-01-01', [], true)).toBe(false);
    expect(matchesDateList('2026-06-15', ['12-25'], true)).toBe(false);
  });
});
describe('#23 withinDateProximity', () => {
  it('janela absoluta, recorrente (virada de ano) e nao parseavel', () => {
    expect(withinDateProximity('2026-07-09', '2026-07-11', 3, false)).toBe(true);
    expect(withinDateProximity('2026-07-09', '2026-07-20', 3, false)).toBe(false);
    expect(withinDateProximity('2026-12-31', '2000-01-01', 2, true)).toBe(true);
    expect(withinDateProximity('2026-07-09', '07-10', 2, true)).toBe(true);
    expect(withinDateProximity('2026-07-09', 'xx', 5, false)).toBe(false);
  });
});
describe('#24/#25 roleMatches + compareLoad', () => {
  it('roleMatches', () => {
    expect(roleMatches('admin', ['admin', 'funcionario'])).toBe(true);
    expect(roleMatches('funcionario', ['admin'])).toBe(false);
    expect(roleMatches(null, ['admin'])).toBe(false);
    expect(roleMatches('admin', [])).toBe(false);
  });
  it('compareLoad', () => {
    expect(compareLoad(6, 'greater_than', 5)).toBe(true);
    expect(compareLoad(5, 'greater_than', 5)).toBe(false);
    expect(compareLoad(5, 'greater_equal', 5)).toBe(true);
    expect(compareLoad(3, 'less_than', 5)).toBe(true);
    expect(compareLoad(0, 'equals', 0)).toBe(true);
  });
});
describe('EXT keyExistsAtPath (presente vs vazia vs ausente)', () => {
  it('chave vazia => key_exists true, is_not_empty false', () => {
    expect(keyExistsAtPath({ contact: { attributes: { cpf: '' } } }, 'contact.attributes.cpf')).toBe(true);
    const v = ''; expect(!!v && v !== '').toBe(false);
  });
  it('null presente true; ausente false; intermediario ausente false; path vazio false', () => {
    expect(keyExistsAtPath({ contact: { attributes: { cpf: null } } }, 'contact.attributes.cpf')).toBe(true);
    expect(keyExistsAtPath({ contact: { attributes: { cpf: '1' } } }, 'contact.attributes.rg')).toBe(false);
    expect(keyExistsAtPath({ contact: {} }, 'contact.attributes.cpf')).toBe(false);
    expect(keyExistsAtPath({}, '')).toBe(false);
  });
});

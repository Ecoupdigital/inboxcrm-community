import { describe, it, expect } from 'vitest';
import {
  UNGROUPED_KEY,
  normalizeGroupName,
  hasGroupColumn,
  distinctGroupNames,
  groupKey,
  groupAutomations,
  parseCollapsedGroups,
  serializeCollapsedGroups,
} from './groupAutomations';

describe('normalizeGroupName', () => {
  it('trima espaços das pontas', () => {
    expect(normalizeGroupName('  Vendas  ')).toBe('Vendas');
  });

  it('string vazia/só espaços/null/undefined viram null', () => {
    expect(normalizeGroupName('')).toBeNull();
    expect(normalizeGroupName('   ')).toBeNull();
    expect(normalizeGroupName(null)).toBeNull();
    expect(normalizeGroupName(undefined)).toBeNull();
  });
});

describe('hasGroupColumn', () => {
  it('lista vazia -> false (nada a agrupar)', () => {
    expect(hasGroupColumn([])).toBe(false);
  });

  it('row sem a chave group_name -> false (migration não aplicada)', () => {
    expect(hasGroupColumn([{ id: '1' }])).toBe(false);
  });

  it('row com group_name null -> true (coluna existe, valor nulo)', () => {
    expect(hasGroupColumn([{ id: '1', group_name: null }])).toBe(true);
  });

  it('row com group_name preenchido -> true', () => {
    expect(hasGroupColumn([{ id: '1', group_name: 'X' }])).toBe(true);
  });
});

describe('groupAutomations', () => {
  it('agrupa nomeados em ordem alfabética pt-BR (com acento) e "Sem grupo" ao final', () => {
    const items = [
      { id: '1', group_name: 'Base' },
      { id: '2', group_name: null },
      { id: '3', group_name: 'Ávila' },
    ];
    const sections = groupAutomations(items);
    expect(sections.map((s) => s.name)).toEqual(['Ávila', 'Base', null]);
    expect(sections[sections.length - 1].key).toBe(UNGROUPED_KEY);
  });

  it('todos null -> 1 única seção null', () => {
    const items = [
      { id: '1', group_name: null },
      { id: '2', group_name: undefined },
    ];
    const sections = groupAutomations(items);
    expect(sections).toHaveLength(1);
    expect(sections[0].name).toBeNull();
    expect(sections[0].items).toHaveLength(2);
  });

  it('nenhum null -> sem seção "Sem grupo"', () => {
    const items = [
      { id: '1', group_name: 'Vendas' },
      { id: '2', group_name: 'Suporte' },
    ];
    const sections = groupAutomations(items);
    expect(sections.some((s) => s.name === null)).toBe(false);
  });

  it('ordem interna dos itens é preservada dentro de cada seção', () => {
    const items = [
      { id: '1', group_name: 'Vendas' },
      { id: '2', group_name: 'Vendas' },
      { id: '3', group_name: 'Vendas' },
    ];
    const sections = groupAutomations(items);
    expect(sections[0].items.map((i) => i.id)).toEqual(['1', '2', '3']);
  });

  it('"  Vendas " agrupa junto de "Vendas" (normalize)', () => {
    const items = [
      { id: '1', group_name: 'Vendas' },
      { id: '2', group_name: '  Vendas ' },
    ];
    const sections = groupAutomations(items);
    expect(sections).toHaveLength(1);
    expect(sections[0].name).toBe('Vendas');
    expect(sections[0].items).toHaveLength(2);
  });
});

describe('groupKey', () => {
  it('null vira UNGROUPED_KEY, nome vira o próprio nome', () => {
    expect(groupKey(null)).toBe(UNGROUPED_KEY);
    expect(groupKey('Vendas')).toBe('Vendas');
  });
});

describe('distinctGroupNames', () => {
  it('únicos, ordenados, ignora null/vazio/espaços', () => {
    const items = [
      { group_name: 'Vendas' },
      { group_name: 'Base' },
      { group_name: 'Vendas' },
      { group_name: null },
      { group_name: '' },
      { group_name: '   ' },
      { group_name: undefined },
    ];
    expect(distinctGroupNames(items)).toEqual(['Base', 'Vendas']);
  });
});

describe('parseCollapsedGroups / serializeCollapsedGroups', () => {
  it('round-trip preserva o conteúdo do Set', () => {
    const original = new Set(['Vendas', UNGROUPED_KEY]);
    const parsed = parseCollapsedGroups(serializeCollapsedGroups(original));
    expect(parsed).toEqual(original);
  });

  it('JSON quebrado -> Set vazio, nunca throw', () => {
    expect(parseCollapsedGroups('not json')).toEqual(new Set());
  });

  it('JSON válido mas não-array -> Set vazio', () => {
    expect(parseCollapsedGroups('{"a":1}')).toEqual(new Set());
    expect(parseCollapsedGroups('null')).toEqual(new Set());
  });

  it('null (localStorage vazio) -> Set vazio', () => {
    expect(parseCollapsedGroups(null)).toEqual(new Set());
  });
});

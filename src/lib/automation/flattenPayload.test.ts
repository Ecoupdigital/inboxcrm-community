import { describe, it, expect } from 'vitest';
import { flattenPayloadPaths, parseExamplePayload } from './flattenPayload';

describe('flattenPayloadPaths', () => {
  it('achata objeto plano em paths com sample', () => {
    const vars = flattenPayloadPaths({ nome: 'Joao', idade: 30, ativo: true });
    expect(vars).toEqual([
      { path: 'nome', sample: 'Joao' },
      { path: 'idade', sample: '30' },
      { path: 'ativo', sample: 'true' },
    ]);
  });

  it('achata objeto aninhado com dot-path', () => {
    const vars = flattenPayloadPaths({ lead: { email: 'a@b.com', origem: { fonte: 'meta' } } });
    const paths = vars.map((v) => v.path);
    expect(paths).toContain('lead.email');
    expect(paths).toContain('lead.origem.fonte');
  });

  it('arrays: registra o path do array e desce no primeiro item', () => {
    const vars = flattenPayloadPaths({ items: [{ sku: 'X1', qtd: 2 }, { sku: 'X2' }] });
    const paths = vars.map((v) => v.path);
    expect(paths).toContain('items');
    expect(paths).toContain('items.0.sku');
    expect(paths).toContain('items.0.qtd');
    // segundo item NÃO gera paths (shape representativo)
    expect(paths).not.toContain('items.1.sku');
  });

  it('null vira sample "null" e mantém o path', () => {
    const vars = flattenPayloadPaths({ obs: null });
    expect(vars).toEqual([{ path: 'obs', sample: 'null' }]);
  });

  it('trunca sample longo', () => {
    const vars = flattenPayloadPaths({ texto: 'x'.repeat(200) });
    expect(vars[0].sample!.length).toBeLessThanOrEqual(61); // 60 + ellipsis
  });

  it('limita profundidade: objeto fundo vira preview JSON', () => {
    const deep = { a: { b: { c: { d: { e: { f: 'fundo' } } } } } };
    const vars = flattenPayloadPaths(deep);
    const paths = vars.map((v) => v.path);
    // desce até MAX_DEPTH (4) e para com preview
    expect(paths.some((p) => p.startsWith('a.b.c.d'))).toBe(true);
    expect(paths).not.toContain('a.b.c.d.e.f');
  });

  it('limita número de paths a 50', () => {
    const wide: Record<string, number> = {};
    for (let i = 0; i < 120; i++) wide[`campo_${i}`] = i;
    const vars = flattenPayloadPaths(wide);
    expect(vars.length).toBe(50);
  });

  it('objeto vazio na raiz gera zero paths', () => {
    expect(flattenPayloadPaths({})).toEqual([]);
  });
});

describe('parseExamplePayload', () => {
  it('aceita objeto JSON válido', () => {
    expect(parseExamplePayload('{"a": 1}')).toEqual({ a: 1 });
  });

  it('aceita array JSON válido', () => {
    expect(parseExamplePayload('[{"a": 1}]')).toEqual([{ a: 1 }]);
  });

  it('rejeita JSON inválido com null (sem lançar)', () => {
    expect(parseExamplePayload('{a: 1}')).toBeNull();
    expect(parseExamplePayload('nao é json')).toBeNull();
  });

  it('rejeita primitivos soltos e vazio', () => {
    expect(parseExamplePayload('42')).toBeNull();
    expect(parseExamplePayload('"str"')).toBeNull();
    expect(parseExamplePayload('')).toBeNull();
    expect(parseExamplePayload('   ')).toBeNull();
  });
});

import { describe, it, expect } from 'vitest';
import {
  applyPureFieldOp, PURE_FIELD_OP_TYPES, planFieldOpsPersist, mergeAttrsPatch,
} from '../../../supabase/functions/automation-executor/_logic.ts';

// Fase 104-06 (A1): red-green das 5 ops puras do field_operations (extraídas do case do
// executor, index.ts ~4400-4443 pré-fase) + do planejamento de persistência (fecha o bug
// "field_operations muta contact/deal só em memória", research/field-ops-frageis.md).
// phone_parse/date_format (impuras, 104-05c) NÃO entram aqui — ficam inline no shell.

describe('Fase 104-06: PURE_FIELD_OP_TYPES', () => {
  it('lista exatamente as 5 ops puras (phone_parse/date_format ficam de fora)', () => {
    expect(PURE_FIELD_OP_TYPES).toEqual(['set', 'increment', 'append', 'concat', 'delete']);
  });
});

describe('Fase 104-06: applyPureFieldOp — set', () => {
  it('subPath simples: host mutado, applied:true', () => {
    const host: Record<string, unknown> = {};
    const res = applyPureFieldOp('set', host, ['name'], 'Ana');
    expect(res).toEqual({ applied: true });
    expect(host.name).toBe('Ana');
  });

  it('subPath nested: cria caminho intermediário', () => {
    const host: Record<string, unknown> = {};
    const res = applyPureFieldOp('set', host, ['attributes_json', 'origem'], 'site');
    expect(res).toEqual({ applied: true });
    expect(host.attributes_json).toEqual({ origem: 'site' });
  });

  it('subPath VAZIO (o FIX): applied:false invalid_target, host intocado', () => {
    const host: Record<string, unknown> = { name: 'original' };
    const res = applyPureFieldOp('set', host, [], 'qualquer');
    expect(res).toEqual({ applied: false, reason: 'invalid_target' });
    expect(host.name).toBe('original');
  });
});

describe('Fase 104-06: applyPureFieldOp — increment', () => {
  it('subPath VAZIO: applied:false invalid_target', () => {
    const host: Record<string, unknown> = {};
    expect(applyPureFieldOp('increment', host, [], 1)).toEqual({ applied: false, reason: 'invalid_target' });
  });

  it('não-numérico usa base 0', () => {
    const host: Record<string, unknown> = { attributes_json: { pontos: 'abc' } };
    applyPureFieldOp('increment', host, ['attributes_json', 'pontos'], 5);
    expect((host.attributes_json as Record<string, unknown>).pontos).toBe(5);
  });

  it('delta não-finito vira 1', () => {
    const host: Record<string, unknown> = { attributes_json: { pontos: 10 } };
    applyPureFieldOp('increment', host, ['attributes_json', 'pontos'], NaN);
    expect((host.attributes_json as Record<string, unknown>).pontos).toBe(11);
  });
});

describe('Fase 104-06: applyPureFieldOp — append', () => {
  it('subPath VAZIO: applied:false invalid_target', () => {
    const host: Record<string, unknown> = {};
    expect(applyPureFieldOp('append', host, [], 'x')).toEqual({ applied: false, reason: 'invalid_target' });
  });

  it('array existente: push', () => {
    const host: Record<string, unknown> = { attributes_json: { tags: ['a'] } };
    applyPureFieldOp('append', host, ['attributes_json', 'tags'], 'b');
    expect((host.attributes_json as Record<string, unknown>).tags).toEqual(['a', 'b']);
  });

  it('null/undefined vira [value]', () => {
    const host: Record<string, unknown> = { attributes_json: {} };
    applyPureFieldOp('append', host, ['attributes_json', 'tags'], 'a');
    expect((host.attributes_json as Record<string, unknown>).tags).toEqual(['a']);
  });

  it('escalar vira [cur, value]', () => {
    const host: Record<string, unknown> = { attributes_json: { tags: 'a' } };
    applyPureFieldOp('append', host, ['attributes_json', 'tags'], 'b');
    expect((host.attributes_json as Record<string, unknown>).tags).toEqual(['a', 'b']);
  });
});

describe('Fase 104-06: applyPureFieldOp — concat', () => {
  it('subPath VAZIO: applied:false invalid_target', () => {
    const host: Record<string, unknown> = {};
    expect(applyPureFieldOp('concat', host, [], 'x')).toEqual({ applied: false, reason: 'invalid_target' });
  });

  it('String(get() ?? "") + String(value)', () => {
    const host: Record<string, unknown> = { name: 'Ana' };
    applyPureFieldOp('concat', host, ['name'], ' Silva');
    expect(host.name).toBe('Ana Silva');
  });

  it('get() ausente vira string vazia', () => {
    const host: Record<string, unknown> = {};
    applyPureFieldOp('concat', host, ['name'], 'Ana');
    expect(host.name).toBe('Ana');
  });
});

describe('Fase 104-06: applyPureFieldOp — delete', () => {
  it('subPath VAZIO: applied:false invalid_target (não o FIX, comportamento preservado)', () => {
    const host: Record<string, unknown> = { name: 'Ana' };
    expect(applyPureFieldOp('delete', host, [], undefined)).toEqual({ applied: false, reason: 'invalid_target' });
  });

  it('delete de chave folha', () => {
    const host: Record<string, unknown> = { attributes_json: { temp: 'x', name: 'Ana' } };
    const res = applyPureFieldOp('delete', host, ['attributes_json', 'temp'], undefined);
    expect(res).toEqual({ applied: true });
    expect(host.attributes_json).toEqual({ name: 'Ana' });
  });
});

describe('Fase 104-06: applyPureFieldOp — type desconhecido', () => {
  it('unknown_op quando o shell não tratou antes (phone_parse/date_format nunca chegam aqui)', () => {
    const host: Record<string, unknown> = {};
    expect(applyPureFieldOp('phone_parse', host, ['phone'], '11999999999')).toEqual({ applied: false, reason: 'unknown_op' });
  });
});

describe('Fase 104-06: planFieldOpsPersist — contact', () => {
  const ALLOWED_CONTACT = ['name', 'email', 'phone', 'avatar_url'] as const;

  it('chave em whitelist vira direct', () => {
    const host = { name: 'Ana' };
    const plan = planFieldOpsPersist(host, ['name'], ALLOWED_CONTACT);
    expect(plan).toEqual({ direct: { name: 'Ana' }, attrs: {}, hasChanges: true });
  });

  it('chave fora da whitelist (custom) vira attrs', () => {
    const host = { origem: 'site' };
    const plan = planFieldOpsPersist(host, ['origem'], ALLOWED_CONTACT);
    expect(plan).toEqual({ direct: {}, attrs: { origem: 'site' }, hasChanges: true });
  });

  it('delete de coluna direta (host.name===undefined) vira direct.name=null', () => {
    const host: Record<string, unknown> = {};
    const plan = planFieldOpsPersist(host, ['name'], ALLOWED_CONTACT);
    expect(plan.direct).toEqual({ name: null });
  });

  it('touched "attributes_json" com objeto espalha o CONTEUDO em attrs (não aninha)', () => {
    const host = { attributes_json: { origem: 'site', pontos: 5 } };
    const plan = planFieldOpsPersist(host, ['attributes_json'], ALLOWED_CONTACT);
    expect(plan.attrs).toEqual({ origem: 'site', pontos: 5 });
    expect(plan.attrs.attributes_json).toBeUndefined();
  });

  it('caso de integração com a O5c: touched de phone_parse escrevendo em contact', () => {
    const host = {
      phone_info: { e164: '5511999999999', ddd: '11' },
      phone: '5511999999999',
    };
    const plan = planFieldOpsPersist(host, ['phone_info', 'phone'], ALLOWED_CONTACT);
    expect(plan.attrs).toEqual({ phone_info: { e164: '5511999999999', ddd: '11' } });
    expect(plan.direct).toEqual({ phone: '5511999999999' });
    expect(plan.hasChanges).toBe(true);
  });

  it('sem touched: hasChanges false', () => {
    const plan = planFieldOpsPersist({}, [], ALLOWED_CONTACT);
    expect(plan).toEqual({ direct: {}, attrs: {}, hasChanges: false });
  });
});

describe('Fase 104-06: planFieldOpsPersist — deal', () => {
  const ALLOWED_DEAL = ['title', 'value'] as const;

  it('title/value diretos, resto attrs', () => {
    const host = { title: 'Negócio X', value: 100, prioridade: 'alta' };
    const plan = planFieldOpsPersist(host, ['title', 'value', 'prioridade'], ALLOWED_DEAL);
    expect(plan.direct).toEqual({ title: 'Negócio X', value: 100 });
    expect(plan.attrs).toEqual({ prioridade: 'alta' });
  });
});

describe('Fase 104-06: mergeAttrsPatch', () => {
  it('merge simples', () => {
    expect(mergeAttrsPatch({ a: 1 }, { b: 2 })).toEqual({ a: 1, b: 2 });
  });

  it('patch sobrescreve chave existente', () => {
    expect(mergeAttrsPatch({ a: 1 }, { a: 2 })).toEqual({ a: 2 });
  });

  it('valor undefined no patch REMOVE a chave', () => {
    expect(mergeAttrsPatch({ a: 1, b: 2 }, { a: undefined })).toEqual({ b: 2 });
  });
});

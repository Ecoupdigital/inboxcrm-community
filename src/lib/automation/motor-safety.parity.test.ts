import { describe, it, expect } from 'vitest';
import * as cyclesB from './graph-cycles';
import * as cyclesD from '../../../supabase/functions/_shared/graph-cycles.ts';
import * as safeB from './executor-safety';
import * as safeD from '../../../supabase/functions/_shared/executor-safety.ts';

const N = (ids: string[]) => ids.map((id) => ({ id }));
const E = (pairs: [string, string][]) => pairs.map(([s, t]) => ({ source_node_id: s, target_node_id: t }));

describe('ENG-02 detectCycle (src/lib ↔ Deno)', () => {
  it('ciclo A→B→A: hasCycle true + cycleNodeId definido', () => {
    const r = cyclesB.detectCycle(N(['A', 'B']), E([['A', 'B'], ['B', 'A']]));
    expect(r.hasCycle).toBe(true);
    expect(r.cycleNodeId).toBeDefined();
    expect(cyclesD.detectCycle(N(['A', 'B']), E([['A', 'B'], ['B', 'A']]))).toEqual(r);
  });

  it('diamante SEM falso-positivo (merge não é ciclo)', () => {
    const nodes = N(['A', 'B', 'C', 'D']);
    const edges = E([['A', 'B'], ['A', 'C'], ['B', 'D'], ['C', 'D']]);
    expect(cyclesB.detectCycle(nodes, edges).hasCycle).toBe(false);
    expect(cyclesD.detectCycle(nodes, edges).hasCycle).toBe(false);
  });

  it('linear: sem ciclo', () => {
    const nodes = N(['t', 'a', 'b']);
    const edges = E([['t', 'a'], ['a', 'b']]);
    expect(cyclesB.detectCycle(nodes, edges).hasCycle).toBe(false);
    expect(cyclesD.detectCycle(nodes, edges).hasCycle).toBe(false);
  });
});

describe('INT-01 sandbox JS: "use strict" na directive prologue + this/Reflect/Proxy bloqueados', () => {
  it('"use strict" é a PRIMEIRA instrução do wrapper (paridade src/lib ↔ Deno)', () => {
    const w = safeB.buildJsSandboxWrapper('return 1;', ['fetch', 'Deno']);
    expect(w.trimStart().startsWith('"use strict"')).toBe(true);
    expect(safeD.buildJsSandboxWrapper('return 1;', ['fetch', 'Deno'])).toBe(w);
  });

  it('this é undefined dentro do sandbox (executa new Function de verdade)', () => {
    const wrapped = safeB.buildJsSandboxWrapper('return String(typeof this);', ['fetch', 'Deno']);
    const fn = new Function('input', wrapped);
    expect(fn({})).toBe('undefined');
  });

  it('this.fetch e this.Deno ficam inertes (undefined, não escapam o guard)', () => {
    const wrappedFetch = safeB.buildJsSandboxWrapper(
      'return (typeof this === "undefined") ? "blocked" : String(typeof this.fetch);',
      ['fetch', 'Deno'],
    );
    const fnFetch = new Function('input', wrappedFetch);
    // Em strict mode, `this` é undefined numa chamada sem receiver — `this.fetch`
    // nem chega a ser avaliado (o guard acima já retorna 'blocked'). Provamos as
    // duas pontas: this é undefined E, se alguém tentasse this.fetch direto, estouraria.
    expect(fnFetch({})).toBe('blocked');

    const wrappedThrows = safeB.buildJsSandboxWrapper('return this.fetch("http://169.254.169.254");', ['fetch', 'Deno']);
    const fnThrows = new Function('input', wrappedThrows);
    expect(() => fnThrows({})).toThrow();
  });

  it('pattern block: this/Reflect/Proxy detectados (mesmo antes de rodar)', () => {
    expect(safeB.matchDangerousPattern('return this.fetch("x")')).not.toBeNull();
    expect(safeB.matchDangerousPattern('Reflect.get(a, "b")')).not.toBeNull();
    expect(safeB.matchDangerousPattern('new Proxy({}, {})')).not.toBeNull();
    expect(safeB.matchDangerousPattern('return input.variables.x + 1')).toBeNull();
    expect(safeD.matchDangerousPattern('return this.fetch("x")')).toBe(safeB.matchDangerousPattern('return this.fetch("x")'));
  });
});

describe('INT-06 resolveWebhookBody: body vazio não vaza contexto', () => {
  const ctx = { variables: { access_token: 'SEGREDO' } };

  it("body vazio/ausente → '{}' (nunca serializa o contexto)", () => {
    const out = safeB.resolveWebhookBody('', ctx, (t) => t);
    expect(out).toBe('{}');
    expect(out).not.toContain('SEGREDO');
    expect(safeD.resolveWebhookBody('', ctx, (t) => t)).toBe('{}');
  });

  it('body preenchido é interpolado normalmente', () => {
    expect(safeB.resolveWebhookBody('{"x":1}', {}, (t) => t)).toBe('{"x":1}');
    expect(safeD.resolveWebhookBody('{"x":1}', {}, (t) => t)).toBe('{"x":1}');
  });
});

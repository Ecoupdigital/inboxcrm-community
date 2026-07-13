import { describe, it, expect } from 'vitest';
import * as bodyB from './forEachBody';
import * as bodyD from '../../../supabase/functions/automation-executor/_logic.ts';

type Edge = { source_node_id: string; target_node_id: string; source_handle?: string | null };
const E = (list: Array<[string, string, string | null | undefined]>): Edge[] =>
  list.map(([source_node_id, target_node_id, source_handle]) => ({ source_node_id, target_node_id, source_handle }));

describe('Fase 104-05b: collectForEachBodyNodeIds (paridade src/lib <-> executor)', () => {
  it('corpo linear (loop -> A -> B)', () => {
    const edges = E([
      ['loop1', 'A', 'loop'],
      ['A', 'B', null],
    ]);
    const expected = new Set(['A', 'B']);
    expect(bodyB.collectForEachBodyNodeIds('loop1', edges)).toEqual(expected);
    expect(bodyD.collectForEachBodyNodeIds('loop1', edges)).toEqual(expected);
  });

  it('diamante (A -> C, B -> C) sem duplicar nem faltar', () => {
    const edges = E([
      ['loop1', 'A', 'loop'],
      ['loop1', 'B', 'loop'],
      ['A', 'C', null],
      ['B', 'C', null],
    ]);
    const expected = new Set(['A', 'B', 'C']);
    expect(bodyB.collectForEachBodyNodeIds('loop1', edges)).toEqual(expected);
    expect(bodyD.collectForEachBodyNodeIds('loop1', edges)).toEqual(expected);
  });

  it('edges do handle done são ignoradas (não entram no corpo)', () => {
    const edges = E([
      ['loop1', 'A', 'loop'],
      ['loop1', 'Z', 'done'],
    ]);
    const expected = new Set(['A']);
    expect(bodyB.collectForEachBodyNodeIds('loop1', edges)).toEqual(expected);
    expect(bodyD.collectForEachBodyNodeIds('loop1', edges)).toEqual(expected);
  });

  it('corpo vazio (sem edge no handle loop)', () => {
    const edges = E([['loop1', 'Z', 'done']]);
    expect(bodyB.collectForEachBodyNodeIds('loop1', edges)).toEqual(new Set());
    expect(bodyD.collectForEachBodyNodeIds('loop1', edges)).toEqual(new Set());
  });
});

describe('Fase 104-05b: isForbiddenInLoopBody (paridade src/lib <-> executor)', () => {
  it('send_message com buttons e wait_for_reply omitido é PROIBIDO', () => {
    const cfg = { buttons: [{ id: 'btn_a', text: 'Sim' }] };
    expect(bodyB.isForbiddenInLoopBody('send_message', cfg)).toBe(true);
    expect(bodyD.isForbiddenInLoopBody('send_message', cfg)).toBe(true);
  });

  it('send_message com buttons e wait_for_reply === false é PERMITIDO (fire-and-forget)', () => {
    const cfg = { buttons: [{ id: 'btn_a', text: 'Sim' }], wait_for_reply: false };
    expect(bodyB.isForbiddenInLoopBody('send_message', cfg)).toBe(false);
    expect(bodyD.isForbiddenInLoopBody('send_message', cfg)).toBe(false);
  });

  it('send_message sem buttons é PERMITIDO', () => {
    expect(bodyB.isForbiddenInLoopBody('send_message', {})).toBe(false);
    expect(bodyD.isForbiddenInLoopBody('send_message', {})).toBe(false);
  });

  it('wait_time é PROIBIDO', () => {
    expect(bodyB.isForbiddenInLoopBody('wait_time', {})).toBe(true);
    expect(bodyD.isForbiddenInLoopBody('wait_time', {})).toBe(true);
  });

  it('for_each aninhado é PROIBIDO', () => {
    expect(bodyB.isForbiddenInLoopBody('for_each', {})).toBe(true);
    expect(bodyD.isForbiddenInLoopBody('for_each', {})).toBe(true);
  });

  it('conversation é PROIBIDO', () => {
    expect(bodyB.isForbiddenInLoopBody('conversation', {})).toBe(true);
    expect(bodyD.isForbiddenInLoopBody('conversation', {})).toBe(true);
  });

  it('ai_question é PROIBIDO', () => {
    expect(bodyB.isForbiddenInLoopBody('ai_question', {})).toBe(true);
    expect(bodyD.isForbiddenInLoopBody('ai_question', {})).toBe(true);
  });

  it('create_deal é PERMITIDO', () => {
    expect(bodyB.isForbiddenInLoopBody('create_deal', {})).toBe(false);
    expect(bodyD.isForbiddenInLoopBody('create_deal', {})).toBe(false);
  });
});

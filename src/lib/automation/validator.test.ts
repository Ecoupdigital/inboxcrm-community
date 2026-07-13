import { describe, it, expect } from 'vitest';
import { validateAutomation } from './validator';
import type { AutomationNode, AutomationEdge, Automation } from '@/types/automation';

const auto = { name: 'T', trigger_type: 'new_message' } as unknown as Automation;
const n = (id: string, sub: string, cfg: Record<string, unknown> = {}, type = 'action') =>
  ({ id, node_type: type, node_subtype: sub, config: cfg, label: id } as unknown as AutomationNode);
const e = (id: string, s: string, t: string, h?: string) =>
  ({ id, source_node_id: s, target_node_id: t, source_handle: h } as unknown as AutomationEdge);

const trg = n('t', 'new_message', {}, 'trigger');
const sw = () => n('sw', 'switch', { cases: [{ value: 'x', handle: 'x' }], default_handle: 'default' }, 'condition');

describe('validator — Fase 100-05 (F10/F11)', () => {
  it('F10: switch com 6 saídas NÃO acusa loop', () => {
    const cs = ['a', 'b', 'c', 'd', 'e', 'f'].map((h) => ({ value: h, handle: h }));
    const r = validateAutomation(
      auto,
      [trg, n('sw', 'switch', { cases: cs, default_handle: 'default' }, 'condition'), ...cs.map((_, i) => n(`o${i}`, 'note', {}, 'utility'))],
      [e('e0', 't', 'sw'), ...cs.map((c, i) => e(`ec${i}`, 'sw', `o${i}`, c.handle))]
    );
    expect(r.warnings.some((w) => /loop|ciclo/i.test(w.message))).toBe(false);
  });

  it('F10: ciclo real A→B→A é sinalizado', () => {
    const r = validateAutomation(
      auto,
      [trg, n('a', 'send_message', { message_template: 'x' }), n('b', 'send_message', { message_template: 'y' })],
      [e('e0', 't', 'a'), e('e1', 'a', 'b'), e('e2', 'b', 'a')]
    );
    expect([...r.warnings, ...r.errors].some((x) => /ciclo|loop/i.test(x.message))).toBe(true);
  });

  it('F11: handle removido gera aviso', () => {
    const r = validateAutomation(auto, [trg, sw(), n('d', 'note', {}, 'utility')], [e('e0', 't', 'sw'), e('eorf', 'sw', 'd', 'handle_removido')]);
    expect(r.warnings.some((w) => w.edgeId === 'eorf' && /inexistente|removid/i.test(w.message))).toBe(true);
  });

  it('F11: handle válido NÃO acusa órfão', () => {
    const r = validateAutomation(auto, [trg, sw(), n('d', 'note', {}, 'utility')], [e('e0', 't', 'sw'), e('ex', 'sw', 'd', 'x')]);
    expect(r.warnings.some((w) => w.edgeId === 'ex' && /inexistente|removid/i.test(w.message))).toBe(false);
  });
});

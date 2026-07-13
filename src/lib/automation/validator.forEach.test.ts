import { describe, it, expect } from 'vitest';
import { validateAutomation } from './validator';
import type { AutomationNode, AutomationEdge, Automation } from '@/types/automation';

const auto = { name: 'T', trigger_type: 'new_message' } as unknown as Automation;
const n = (id: string, sub: string, cfg: Record<string, unknown> = {}, type = 'action') =>
  ({ id, node_type: type, node_subtype: sub, config: cfg, label: id } as unknown as AutomationNode);
const e = (id: string, s: string, t: string, h?: string) =>
  ({ id, source_node_id: s, target_node_id: t, source_handle: h } as unknown as AutomationEdge);

const trg = n('t', 'new_message', {}, 'trigger');
const loop = (cfg: Record<string, unknown> = { source: '{{variables.items}}' }) => n('loop', 'for_each', cfg);

describe('validator — Fase 104-05b (seção 13, corpo do for_each)', () => {
  it('wait_time no corpo => 1 ERROR bloqueante', () => {
    const r = validateAutomation(
      auto,
      [trg, loop(), n('w', 'wait_time', { duration_value: 5, duration_unit: 'minutes' })],
      [e('e0', 't', 'loop'), e('e1', 'loop', 'w', 'loop')]
    );
    expect(r.errors.filter((x) => /não é permitido dentro do loop/i.test(x.message))).toHaveLength(1);
  });

  it('corpo limpo (create_deal) => 0 ERROR desse tipo', () => {
    const r = validateAutomation(
      auto,
      [trg, loop(), n('cd', 'create_deal', { pipeline_id: 'p1', stage_id: 's1' })],
      [e('e0', 't', 'loop'), e('e1', 'loop', 'cd', 'loop')]
    );
    expect(r.errors.filter((x) => /não é permitido dentro do loop/i.test(x.message))).toHaveLength(0);
  });

  it('for_each sem source => ERROR de campo obrigatório', () => {
    const r = validateAutomation(auto, [trg, loop({})], [e('e0', 't', 'loop')]);
    expect(r.errors.some((x) => x.nodeId === 'loop' && /campo obrigatório/i.test(x.message))).toBe(true);
  });

  it('for_each aninhado no corpo => ERROR', () => {
    const r = validateAutomation(
      auto,
      [trg, loop(), n('inner', 'for_each', { source: '{{variables.x}}' })],
      [e('e0', 't', 'loop'), e('e1', 'loop', 'inner', 'loop')]
    );
    expect(r.errors.some((x) => x.nodeId === 'inner' && /não é permitido dentro do loop/i.test(x.message))).toBe(true);
  });

  it('send_message com buttons e wait_for_reply omitido no corpo => ERROR', () => {
    const r = validateAutomation(
      auto,
      [trg, loop(), n('sm', 'send_message', { message_template: 'oi', buttons: [{ id: 'btn_a', text: 'Sim' }] })],
      [e('e0', 't', 'loop'), e('e1', 'loop', 'sm', 'loop')]
    );
    expect(r.errors.some((x) => x.nodeId === 'sm' && /não é permitido dentro do loop/i.test(x.message))).toBe(true);
  });

  it('send_message com buttons + wait_for_reply=false (fire-and-forget) no corpo => SEM error', () => {
    const r = validateAutomation(
      auto,
      [trg, loop(), n('sm', 'send_message', { message_template: 'oi', buttons: [{ id: 'btn_a', text: 'Sim' }], wait_for_reply: false })],
      [e('e0', 't', 'loop'), e('e1', 'loop', 'sm', 'loop')]
    );
    expect(r.errors.some((x) => x.nodeId === 'sm' && /não é permitido dentro do loop/i.test(x.message))).toBe(false);
  });

  it('for_each sem ramo "loop" conectado => WARNING de corpo vazio', () => {
    const r = validateAutomation(auto, [trg, loop()], [e('e0', 't', 'loop')]);
    expect(r.warnings.some((x) => x.nodeId === 'loop' && /corpo vazio/i.test(x.message))).toBe(true);
  });
});

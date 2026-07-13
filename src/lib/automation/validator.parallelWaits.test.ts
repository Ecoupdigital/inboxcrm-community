import { describe, it, expect } from 'vitest';
import { validateAutomation } from './validator';
import type { Automation, AutomationNode, AutomationEdge } from '@/types/automation';

// Fase 100-04 ENG-01 (Opção B): validator BLOQUEIA fan-out → 2+ waits paralelos
// (o motor não suporta — estado de pausa é slot único, o último branch a pausar
// sobrescreve os outros). Fixtures mínimas (shapes de @/types/automation).

function makeAutomation(overrides: Partial<Automation> = {}): Automation {
  return {
    id: 'auto-1',
    org_id: 'org-1',
    name: 'Automação de teste',
    is_active: false,
    trigger_type: 'manual',
    trigger_config: {},
    canvas_data: { zoom: 1, position: [0, 0] },
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    execution_count: 0,
    success_count: 0,
    failure_count: 0,
    ...overrides,
  };
}

function makeNode(id: string, node_type: AutomationNode['node_type'], node_subtype: string, extra: Partial<AutomationNode> = {}): AutomationNode {
  return {
    id,
    automation_id: 'auto-1',
    node_type,
    node_subtype,
    label: id,
    config: {} as unknown as AutomationNode['config'],
    position_x: 0,
    position_y: 0,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...extra,
  };
}

function makeEdge(id: string, source: string, target: string): AutomationEdge {
  return {
    id,
    automation_id: 'auto-1',
    source_node_id: source,
    target_node_id: target,
    created_at: new Date().toISOString(),
  };
}

describe('ENG-01 (Opção B): validator bloqueia fan-out com 2+ waits paralelos', () => {
  it('RED → bloqueado: fork em 2 branches, cada um com um wait', () => {
    const automation = makeAutomation();
    const nodes: AutomationNode[] = [
      makeNode('trigger', 'trigger', 'manual'),
      makeNode('fork', 'condition', 'if_else'),
      makeNode('waitA', 'delay', 'wait_time'),
      makeNode('waitB', 'delay', 'wait_random'),
      makeNode('sendA', 'action', 'send_message'),
      makeNode('sendB', 'action', 'send_message'),
    ];
    const edges: AutomationEdge[] = [
      makeEdge('e1', 'trigger', 'fork'),
      makeEdge('e2', 'fork', 'waitA'),
      makeEdge('e3', 'fork', 'waitB'),
      makeEdge('e4', 'waitA', 'sendA'),
      makeEdge('e5', 'waitB', 'sendB'),
    ];
    const result = validateAutomation(automation, nodes, edges);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.message.includes('caminhos paralelos'))).toBe(true);
  });

  it('GREEN: fork com wait em UM só ramo', () => {
    const automation = makeAutomation();
    const nodes: AutomationNode[] = [
      makeNode('trigger', 'trigger', 'manual'),
      makeNode('fork', 'condition', 'if_else'),
      makeNode('waitA', 'delay', 'wait_time'),
      makeNode('sendB', 'action', 'send_message'),
    ];
    const edges: AutomationEdge[] = [
      makeEdge('e1', 'trigger', 'fork'),
      makeEdge('e2', 'fork', 'waitA'),
      makeEdge('e3', 'fork', 'sendB'),
    ];
    const result = validateAutomation(automation, nodes, edges);
    expect(result.errors.some((e) => e.message.includes('caminhos paralelos'))).toBe(false);
  });

  it('GREEN: wait linear (trigger → wait_time → send_message, sem fan-out)', () => {
    const automation = makeAutomation();
    const nodes: AutomationNode[] = [
      makeNode('trigger', 'trigger', 'manual'),
      makeNode('wait', 'delay', 'wait_time'),
      makeNode('send', 'action', 'send_message'),
    ];
    const edges: AutomationEdge[] = [
      makeEdge('e1', 'trigger', 'wait'),
      makeEdge('e2', 'wait', 'send'),
    ];
    const result = validateAutomation(automation, nodes, edges);
    expect(result.errors.some((e) => e.message.includes('caminhos paralelos'))).toBe(false);
  });

  it('GREEN: fork com 2 ramos SEM wait', () => {
    const automation = makeAutomation();
    const nodes: AutomationNode[] = [
      makeNode('trigger', 'trigger', 'manual'),
      makeNode('fork', 'condition', 'if_else'),
      makeNode('sendA', 'action', 'send_message'),
      makeNode('sendB', 'action', 'send_message'),
    ];
    const edges: AutomationEdge[] = [
      makeEdge('e1', 'trigger', 'fork'),
      makeEdge('e2', 'fork', 'sendA'),
      makeEdge('e3', 'fork', 'sendB'),
    ];
    const result = validateAutomation(automation, nodes, edges);
    expect(result.errors.some((e) => e.message.includes('caminhos paralelos'))).toBe(false);
  });
});

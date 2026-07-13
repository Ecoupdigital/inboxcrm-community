import { describe, it, expect } from 'vitest';
import { validateAutomation } from './validator';
import type { Automation, AutomationNode, AutomationEdge } from '@/types/automation';

// Fase 107 O3b: red-green da seção 14 (warning anti-loop trigger <-> ação da mesma entidade).
// Molde copiado de validator.sendMessageButtons.test.ts.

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

function makeEdge(id: string, source: string, target: string, source_handle?: string): AutomationEdge {
  return {
    id,
    automation_id: 'auto-1',
    source_node_id: source,
    target_node_id: target,
    source_handle,
    created_at: new Date().toISOString(),
  };
}

describe('validateAutomation — 14: warning anti-loop (Fase 107 O3)', () => {
  it('RED → warning: trigger deal_outcome + ação set_deal_outcome conectados', () => {
    const automation = makeAutomation({ trigger_type: 'deal_outcome' });
    const nodes: AutomationNode[] = [
      makeNode('trigger', 'trigger', 'deal_outcome'),
      makeNode('action', 'action', 'set_deal_outcome', { config: { outcome: 'won' } as unknown as AutomationNode['config'] }),
    ];
    const edges: AutomationEdge[] = [makeEdge('e1', 'trigger', 'action')];
    const result = validateAutomation(automation, nodes, edges);
    expect(result.warnings.some((w) => w.message.includes('re-disparar') && w.nodeId === 'action')).toBe(true);
    // É warning, não error: config mínimo preenchido não deve gerar erro de campo obrigatório.
    expect(result.errors.some((e) => e.message.includes('re-disparar'))).toBe(false);
  });

  it('RED → warning: trigger deal_stage_change + ação move_deal conectados', () => {
    const automation = makeAutomation({ trigger_type: 'deal_stage_change' });
    const nodes: AutomationNode[] = [
      makeNode('trigger', 'trigger', 'deal_stage_change'),
      makeNode('action', 'action', 'move_deal', { config: { stage_id: 's1' } as unknown as AutomationNode['config'] }),
    ];
    const edges: AutomationEdge[] = [makeEdge('e1', 'trigger', 'action')];
    const result = validateAutomation(automation, nodes, edges);
    expect(result.warnings.some((w) => w.message.includes('re-disparar') && w.nodeId === 'action')).toBe(true);
  });

  it('GREEN: trigger deal_outcome + ação move_deal (par cruzado, classe diferente) — sem warning', () => {
    const automation = makeAutomation({ trigger_type: 'deal_outcome' });
    const nodes: AutomationNode[] = [
      makeNode('trigger', 'trigger', 'deal_outcome'),
      makeNode('action', 'action', 'move_deal', { config: { stage_id: 's1' } as unknown as AutomationNode['config'] }),
    ];
    const edges: AutomationEdge[] = [makeEdge('e1', 'trigger', 'action')];
    const result = validateAutomation(automation, nodes, edges);
    expect(result.warnings.some((w) => w.message.includes('re-disparar'))).toBe(false);
  });

  it('GREEN: trigger manual + ação set_deal_outcome — sem warning', () => {
    const automation = makeAutomation({ trigger_type: 'manual' });
    const nodes: AutomationNode[] = [
      makeNode('trigger', 'trigger', 'manual'),
      makeNode('action', 'action', 'set_deal_outcome', { config: { outcome: 'won' } as unknown as AutomationNode['config'] }),
    ];
    const edges: AutomationEdge[] = [makeEdge('e1', 'trigger', 'action')];
    const result = validateAutomation(automation, nodes, edges);
    expect(result.warnings.some((w) => w.message.includes('re-disparar'))).toBe(false);
  });
});

import { describe, it, expect } from 'vitest';
import { validateAutomation } from './validator';
import { getDynamicHandles, getDynamicHandleIds } from './dynamicHandles';
import { isForbiddenInLoopBody as isForbiddenInLoopBodyFrontend } from './forEachBody';
import { isForbiddenInLoopBody as isForbiddenInLoopBodyExecutor } from '../../../supabase/functions/automation-executor/_logic.ts';
import type { Automation, AutomationNode, AutomationEdge } from '@/types/automation';

// Fase 107-02b: red-green das regras novas de send_template com botões (handle órfão,
// fan-out com pausável config-aware, warning "Aguardar resposta" desligada) + paridade
// getDynamicHandles/getDynamicHandleIds + sincronia tripla isForbiddenInLoopBody
// (forEachBody.ts <-> validator.nodeIsPausable <-> _logic.ts do executor).
// MOLDE: validator.sendMessageButtons.test.ts (104-02b).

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

describe('getDynamicHandles/getDynamicHandleIds — send_template (Fase 107-02b)', () => {
  it('sem buttons: [] (saída única, sem dinâmicos)', () => {
    expect(getDynamicHandleIds('send_template', {})).toEqual([]);
    expect(getDynamicHandles('send_template', {})).toEqual([]);
  });

  it('com buttons: 1 handle por id CRU (nunca o texto) + timeout + default, nessa ordem', () => {
    const cfg = { buttons: [{ id: 'btn_a', index: 0, text: 'A' }, { id: 'btn_b', index: 1, text: 'B' }] };
    expect(getDynamicHandleIds('send_template', cfg)).toEqual(['btn_a', 'btn_b', 'timeout', 'default']);
    expect(getDynamicHandles('send_template', cfg)).toEqual([
      { id: 'btn_a', label: 'A', color: '#3b82f6' },
      { id: 'btn_b', label: 'B', color: '#3b82f6' },
      { id: 'timeout', label: 'Timeout (sem resposta)', color: '#f59e0b' },
      { id: 'default', label: 'Próximo passo', color: '#64748b' },
    ]);
  });

  it('wait_for_reply:false: sem timeout, só os botões + default', () => {
    const cfg = { buttons: [{ id: 'btn_a', index: 0, text: 'A' }], wait_for_reply: false };
    expect(getDynamicHandleIds('send_template', cfg)).toEqual(['btn_a', 'default']);
  });
});

describe('validateAutomation — 10b: handle órfão de botão removido (send_template)', () => {
  it('RED → warning: edge saindo de um source_handle que não existe mais nos buttons', () => {
    const automation = makeAutomation();
    const nodes: AutomationNode[] = [
      makeNode('trigger', 'trigger', 'manual'),
      makeNode('send', 'action', 'send_template', { config: { template_id: 't1', buttons: [{ id: 'btn_a', index: 0, text: 'A' }] } as unknown as AutomationNode['config'] }),
      makeNode('next', 'action', 'add_tag'),
    ];
    const edges: AutomationEdge[] = [
      makeEdge('e1', 'trigger', 'send'),
      makeEdge('e2', 'send', 'next', 'btn_removido'),
    ];
    const result = validateAutomation(automation, nodes, edges);
    expect(result.warnings.some((w) => w.message.includes('saída inexistente'))).toBe(true);
  });
});

describe('validateAutomation — 12: fan-out com send_template pausável (config-aware)', () => {
  it('RED → ERROR: 2 branches paralelos, cada um levando a send_template com buttons+wait', () => {
    const automation = makeAutomation();
    const nodes: AutomationNode[] = [
      makeNode('trigger', 'trigger', 'manual'),
      makeNode('fork', 'condition', 'if_else'),
      makeNode('sendA', 'action', 'send_template', { config: { template_id: 't1', buttons: [{ id: 'btn_a', index: 0, text: 'A' }] } as unknown as AutomationNode['config'] }),
      makeNode('sendB', 'action', 'send_template', { config: { template_id: 't2', buttons: [{ id: 'btn_b', index: 0, text: 'B' }] } as unknown as AutomationNode['config'] }),
    ];
    const edges: AutomationEdge[] = [
      makeEdge('e1', 'trigger', 'fork'),
      makeEdge('e2', 'fork', 'sendA'),
      makeEdge('e3', 'fork', 'sendB'),
    ];
    const result = validateAutomation(automation, nodes, edges);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.message.includes('caminhos paralelos'))).toBe(true);
  });

  it('GREEN: wait_for_reply:false nos dois branches não conta como pausável no fan-out', () => {
    const automation = makeAutomation();
    const nodes: AutomationNode[] = [
      makeNode('trigger', 'trigger', 'manual'),
      makeNode('fork', 'condition', 'if_else'),
      makeNode('sendA', 'action', 'send_template', { config: { template_id: 't1', buttons: [{ id: 'btn_a', index: 0, text: 'A' }], wait_for_reply: false } as unknown as AutomationNode['config'] }),
      makeNode('sendB', 'action', 'send_template', { config: { template_id: 't2', buttons: [{ id: 'btn_b', index: 0, text: 'B' }], wait_for_reply: false } as unknown as AutomationNode['config'] }),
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

describe('validateAutomation — warning "Aguardar resposta" desligada com edge de botão (send_template)', () => {
  it('RED → warning: buttons + wait_for_reply:false + edge num handle de botão', () => {
    const automation = makeAutomation();
    const nodes: AutomationNode[] = [
      makeNode('trigger', 'trigger', 'manual'),
      makeNode('send', 'action', 'send_template', { config: { template_id: 't1', buttons: [{ id: 'btn_a', index: 0, text: 'A' }], wait_for_reply: false } as unknown as AutomationNode['config'] }),
      makeNode('next', 'action', 'add_tag'),
    ];
    const edges: AutomationEdge[] = [
      makeEdge('e1', 'trigger', 'send'),
      makeEdge('e2', 'send', 'next', 'btn_a'),
    ];
    const result = validateAutomation(automation, nodes, edges);
    expect(result.warnings.some((w) => w.message.includes('Aguardar resposta'))).toBe(true);
  });

  it('GREEN: sem buttons, edge no handle default → zero errors/warnings novos', () => {
    const automation = makeAutomation();
    const nodes: AutomationNode[] = [
      makeNode('trigger', 'trigger', 'manual'),
      makeNode('send', 'action', 'send_template', { config: { template_id: 't1' } as unknown as AutomationNode['config'] }),
      makeNode('next', 'action', 'add_tag'),
    ];
    const edges: AutomationEdge[] = [
      makeEdge('e1', 'trigger', 'send'),
      makeEdge('e2', 'send', 'next'),
    ];
    const result = validateAutomation(automation, nodes, edges);
    expect(result.warnings.some((w) => w.message.includes('Aguardar resposta'))).toBe(false);
    expect(result.warnings.some((w) => w.message.includes('saída inexistente'))).toBe(false);
    expect(result.errors.some((e) => e.message.includes('caminhos paralelos'))).toBe(false);
  });
});

describe('Sincronia TRIPLA — isForbiddenInLoopBody (forEachBody.ts <-> _logic.ts do executor)', () => {
  it('send_template com buttons e wait_for_reply omitido é PROIBIDO nos dois lados', () => {
    const cfg = { buttons: [{ id: 'btn_a', index: 0, text: 'x' }] };
    expect(isForbiddenInLoopBodyFrontend('send_template', cfg)).toBe(true);
    expect(isForbiddenInLoopBodyExecutor('send_template', cfg)).toBe(true);
  });

  it('send_template com buttons e wait_for_reply:false é PERMITIDO nos dois lados', () => {
    const cfg = { buttons: [{ id: 'btn_a', index: 0, text: 'x' }], wait_for_reply: false };
    expect(isForbiddenInLoopBodyFrontend('send_template', cfg)).toBe(false);
    expect(isForbiddenInLoopBodyExecutor('send_template', cfg)).toBe(false);
  });

  it('send_template sem buttons é PERMITIDO nos dois lados', () => {
    expect(isForbiddenInLoopBodyFrontend('send_template', {})).toBe(false);
    expect(isForbiddenInLoopBodyExecutor('send_template', {})).toBe(false);
  });
});

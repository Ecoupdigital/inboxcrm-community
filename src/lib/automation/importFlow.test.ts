import { describe, it, expect } from 'vitest';
import type { AutomationExportData } from '@/lib/automation/importExport';
import type { AutomationNode, AutomationEdge } from '@/types/automation';
import { prepareImportData } from '@/lib/automation/importExport';
import { preflightImport } from '@/lib/automation/importFlow';

// Fase 107-04: fixture mínima do shape novo AutomationExportData — trigger new_contact +
// action send_message com message_template preenchido, 1 edge t1->a1 (saída única = null).
function makeFixture(): AutomationExportData {
  return {
    automation: { name: 'Fixture de teste', description: '', trigger_type: 'new_contact' },
    nodes: [
      { id: 't1', node_type: 'trigger', node_subtype: 'new_contact', label: 'Novo contato', config: {}, position_x: 0, position_y: 0 } as unknown as AutomationNode,
      { id: 'a1', node_type: 'action', node_subtype: 'send_message', label: 'Enviar mensagem', config: { message_template: 'Olá {{contact.name}}!' }, position_x: 280, position_y: 0 } as unknown as AutomationNode,
    ],
    edges: [
      { id: 'e1', source_node_id: 't1', target_node_id: 'a1', source_handle: null } as unknown as AutomationEdge,
    ],
    exported_at: '2026-01-01T00:00:00.000Z',
    version: '1.0.0',
  };
}

describe('preflightImport', () => {
  it('fixture válida: ok, sem erros, sem subtype desconhecido, contagens corretas', () => {
    const result = preflightImport(makeFixture());
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.unknownSubtypes).toEqual([]);
    expect(result.nodeCount).toBe(2);
    expect(result.edgeCount).toBe(1);
  });

  it('shape LEGADO dos seeds do banco: ok=false com structuralError, SEM throw', () => {
    const legacy = {
      trigger: { type: 'new_message', config: {} },
      nodes: [{ id: 'a', type: 'action', subtype: 'send_message' }],
      edges: [{ source: 'a', target: 'b' }],
    };
    expect(() => preflightImport(legacy)).not.toThrow();
    const result = preflightImport(legacy);
    expect(result.ok).toBe(false);
    expect(typeof result.structuralError).toBe('string');
  });

  it('null e string não lançam exceção', () => {
    expect(() => preflightImport(null)).not.toThrow();
    expect(preflightImport(null).ok).toBe(false);
    expect(() => preflightImport('{}')).not.toThrow();
    expect(preflightImport('{}').ok).toBe(false);
  });

  it('node com subtype fora do catálogo: ok=true, unknownSubtypes acusa', () => {
    const fixture = makeFixture();
    fixture.nodes.push(
      { id: 'x1', node_type: 'action', node_subtype: 'subtype_que_nao_existe', label: 'Nó fantasma', config: {}, position_x: 560, position_y: 0 } as unknown as AutomationNode,
    );
    const result = preflightImport(fixture);
    expect(result.ok).toBe(true);
    expect(result.unknownSubtypes).toContain('subtype_que_nao_existe');
  });

  it('send_template com campos por-org vazios: ok=true, errors com 2 avisos de campo obrigatório', () => {
    const fixture = makeFixture();
    fixture.nodes.push(
      { id: 'c1', node_type: 'action', node_subtype: 'send_template', label: 'Enviar template', config: { type: 'send_template', channel_id: '', template_id: '', variables: {} }, position_x: 560, position_y: 0 } as unknown as AutomationNode,
    );
    const result = preflightImport(fixture);
    expect(result.ok).toBe(true);
    const matches = result.errors.filter((e) => /campo obrigatório/.test(e.message));
    expect(matches.length).toBe(2);
  });

  it('invariantes do prepareImportData: 3 nodes/2 edges → 2 edges, ids remapeados, nunca reusa id original', () => {
    const fixture: AutomationExportData = {
      automation: { name: 'Fixture 3 nodes', trigger_type: 'new_contact' },
      nodes: [
        { id: 't1', node_type: 'trigger', node_subtype: 'new_contact', label: 'Novo contato', config: {}, position_x: 0, position_y: 0 } as unknown as AutomationNode,
        { id: 'a1', node_type: 'action', node_subtype: 'send_message', label: 'Enviar 1', config: { message_template: 'Oi' }, position_x: 280, position_y: 0 } as unknown as AutomationNode,
        { id: 'a2', node_type: 'action', node_subtype: 'send_message', label: 'Enviar 2', config: { message_template: 'Tchau' }, position_x: 560, position_y: 0 } as unknown as AutomationNode,
      ],
      edges: [
        { id: 'e1', source_node_id: 't1', target_node_id: 'a1', source_handle: null } as unknown as AutomationEdge,
        { id: 'e2', source_node_id: 'a1', target_node_id: 'a2', source_handle: null } as unknown as AutomationEdge,
      ],
      exported_at: '2026-01-01T00:00:00.000Z',
      version: '1.0.0',
    };
    const originalNodeIds = fixture.nodes.map((n) => n.id);
    const { nodes, edges, unmappedRefs } = prepareImportData(fixture, 'target-automation-id');
    expect(edges.length).toBe(2);
    const newNodeIds = new Set(nodes.map((n) => n.id));
    for (const edge of edges) {
      expect(newNodeIds.has(edge.source_node_id)).toBe(true);
      expect(newNodeIds.has(edge.target_node_id)).toBe(true);
    }
    for (const id of newNodeIds) {
      expect(originalNodeIds).not.toContain(id);
    }
    expect(unmappedRefs).toEqual([]);
  });
});

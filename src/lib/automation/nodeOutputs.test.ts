import { describe, it, expect } from 'vitest';
import {
  NODE_OUTPUT_SPECS,
  computeUpstreamNodeIds,
  computeUpstreamOutputs,
  type UpstreamNodeShape,
  type UpstreamEdgeShape,
} from './nodeOutputs';

describe('NODE_OUTPUT_SPECS (1:1 com o executor)', () => {
  it('ai_chat: default save_response_to=ai_response', () => {
    expect(NODE_OUTPUT_SPECS.ai_chat({}).map((v) => v.name)).toEqual(['ai_response', 'ai_response_tool_calls']);
  });

  it('ai_chat: save_response_to configurado', () => {
    expect(NODE_OUTPUT_SPECS.ai_chat({ save_response_to: 'resposta' }).map((v) => v.name)).toEqual([
      'resposta',
      'resposta_tool_calls',
    ]);
  });

  it('ai_knowledge_search: defaults geram 5 nomes derivados', () => {
    expect(NODE_OUTPUT_SPECS.ai_knowledge_search({}).map((v) => v.name)).toEqual([
      'knowledge_results',
      'best_match_content',
      'best_match_content_title',
      'best_match_content_similarity',
      'best_match_content_metadata',
    ]);
  });

  it('ai_intent: defaults', () => {
    expect(NODE_OUTPUT_SPECS.ai_intent({}).map((v) => v.name)).toEqual(['detected_intent', 'intent_confidence']);
  });

  it('ai_question: extract_fields vira variáveis + raw_answer sempre primeiro', () => {
    expect(
      NODE_OUTPUT_SPECS.ai_question({ extract_fields: ['cidade', 'orcamento'] }).map((v) => v.name)
    ).toEqual(['raw_answer', 'cidade', 'orcamento']);
  });

  it('ai_question: sem extract_fields só raw_answer', () => {
    expect(NODE_OUTPUT_SPECS.ai_question({}).map((v) => v.name)).toEqual(['raw_answer']);
  });

  it('javascript: sem save_result_to não produz variável', () => {
    expect(NODE_OUTPUT_SPECS.javascript({}).map((v) => v.name)).toEqual([]);
  });

  it('javascript: save_result_to configurado', () => {
    expect(NODE_OUTPUT_SPECS.javascript({ save_result_to: 'resultado' }).map((v) => v.name)).toEqual(['resultado']);
  });

  it('api_request: keys de response_mapping', () => {
    expect(
      NODE_OUTPUT_SPECS.api_request({ response_mapping: { token: '$.access_token', status: '$.status' } }).map(
        (v) => v.name
      )
    ).toEqual(['token', 'status']);
  });

  it('api_request: sem response_mapping não produz variável', () => {
    expect(NODE_OUTPUT_SPECS.api_request({}).map((v) => v.name)).toEqual([]);
  });

  it('webhook_http: sempre webhook_response (INT-02)', () => {
    expect(NODE_OUTPUT_SPECS.webhook_http({}).map((v) => v.name)).toEqual(['webhook_response']);
  });

  it('create_deal: last_deal_id fixo', () => {
    expect(NODE_OUTPUT_SPECS.create_deal({}).map((v) => v.name)).toEqual(['last_deal_id']);
  });

  it('create_contact: last_contact_id fixo', () => {
    expect(NODE_OUTPUT_SPECS.create_contact({}).map((v) => v.name)).toEqual(['last_contact_id']);
  });

  it('send_message: com buttons expõe raw_answer/clicked_button_id/clicked_button_text', () => {
    expect(
      NODE_OUTPUT_SPECS.send_message({ buttons: [{ id: 'btn_a', text: 'A' }] }).map((v) => v.name)
    ).toEqual(['raw_answer', 'clicked_button_id', 'clicked_button_text']);
  });

  it('send_message: sem buttons não expõe nenhuma (não polui o picker)', () => {
    expect(NODE_OUTPUT_SPECS.send_message({}).map((v) => v.name)).toEqual([]);
  });

  it('send_template: com buttons expõe raw_answer/clicked_button_id/clicked_button_text', () => {
    expect(
      NODE_OUTPUT_SPECS.send_template({ buttons: [{ id: 'btn_a', index: 0, text: 'A' }] }).map((v) => v.name)
    ).toEqual(['raw_answer', 'clicked_button_id', 'clicked_button_text']);
  });

  it('send_template: sem buttons não expõe nenhuma', () => {
    expect(NODE_OUTPUT_SPECS.send_template({}).map((v) => v.name)).toEqual([]);
  });

  it('for_each: defaults item/index', () => {
    expect(NODE_OUTPUT_SPECS.for_each({}).map((v) => v.name)).toEqual(['item', 'index']);
  });

  it('for_each: nomes custom via config', () => {
    expect(
      NODE_OUTPUT_SPECS.for_each({ item_variable: 'produto', index_variable: 'i' }).map((v) => v.name)
    ).toEqual(['produto', 'i']);
  });

  it('field_operations: só alvos variables.*, dedup', () => {
    expect(
      NODE_OUTPUT_SPECS.field_operations({
        operations: [
          { type: 'set', target: 'variables.foo', value: 1 },
          { type: 'increment', target: 'variables.foo' },
          { type: 'set', target: 'variables.bar.nested', value: 2 },
          { type: 'set', target: 'contact.name', value: 'x' },
        ],
      }).map((v) => v.name)
    ).toEqual(['foo', 'bar']);
  });

  it('field_operations: sem operations não produz variável', () => {
    expect(NODE_OUTPUT_SPECS.field_operations({}).map((v) => v.name)).toEqual([]);
  });
});

describe('computeUpstreamNodeIds (BFS reverso, ciclo-safe)', () => {
  it('trigger→ai→send: ancestrais de send são {trigger, ai}, sem "send"', () => {
    const edges: UpstreamEdgeShape[] = [
      { source_node_id: 'trigger', target_node_id: 'ai' },
      { source_node_id: 'ai', target_node_id: 'send' },
    ];
    const ids = computeUpstreamNodeIds(edges, 'send');
    expect([...ids].sort()).toEqual(['ai', 'trigger']);
    expect(ids.has('send')).toBe(false);
  });

  it('ciclo a↔b não estoura (termina) e nunca inclui o próprio currentNodeId', () => {
    const edges: UpstreamEdgeShape[] = [
      { source_node_id: 'a', target_node_id: 'b' },
      { source_node_id: 'b', target_node_id: 'a' },
    ];
    const ids = computeUpstreamNodeIds(edges, 'a');
    expect(ids.has('a')).toBe(false);
    expect(ids.has('b')).toBe(true);
  });
});

describe('computeUpstreamOutputs', () => {
  const nodes: UpstreamNodeShape[] = [
    { id: 'trigger', node_subtype: 'new_message', label: 'Gatilho' },
    { id: 'ai', node_subtype: 'ai_chat', label: 'Agente', config: { save_response_to: 'resposta' } },
    { id: 'send', node_subtype: 'send_message', label: 'Enviar' },
  ];
  const edges: UpstreamEdgeShape[] = [
    { source_node_id: 'trigger', target_node_id: 'ai' },
    { source_node_id: 'ai', target_node_id: 'send' },
  ];

  it('retorna saídas dos nós upstream, ignorando o nó a jusante', () => {
    const out = computeUpstreamOutputs(nodes, edges, 'send');
    expect(out.map((v) => v.name)).toEqual(['resposta', 'resposta_tool_calls']);
    expect(out.every((v) => v.nodeId === 'ai')).toBe(true);
  });

  it('dedup: dois nós upstream produzindo o mesmo nome só aparece 1x', () => {
    const dupNodes: UpstreamNodeShape[] = [
      { id: 'ai1', node_subtype: 'ai_chat', label: 'Agente 1', config: { save_response_to: 'resposta' } },
      { id: 'ai2', node_subtype: 'ai_chat', label: 'Agente 2', config: { save_response_to: 'resposta' } },
      { id: 'send', node_subtype: 'send_message', label: 'Enviar' },
    ];
    const dupEdges: UpstreamEdgeShape[] = [
      { source_node_id: 'ai1', target_node_id: 'send' },
      { source_node_id: 'ai2', target_node_id: 'send' },
    ];
    const out = computeUpstreamOutputs(dupNodes, dupEdges, 'send');
    expect(out.map((v) => v.name)).toEqual(['resposta', 'resposta_tool_calls']);
  });

  it('currentNodeId nulo/indefinido retorna []', () => {
    expect(computeUpstreamOutputs(nodes, edges, null)).toEqual([]);
    expect(computeUpstreamOutputs(nodes, edges, undefined)).toEqual([]);
  });
});

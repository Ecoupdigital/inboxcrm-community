import { describe, it, expect } from 'vitest';
import { getDynamicHandles, getDynamicHandleIds } from './dynamicHandles';

describe('getDynamicHandles — ai_intent (Fase 104-01b, paridade BaseNode)', () => {
  it('positivo: 1 handle por intent (string ou objeto) + outros sempre', () => {
    const r = getDynamicHandles('ai_intent', {
      intents: ['agendar', { name: 'cancelar', label: 'Cancelar', color: '#111111' }],
    });
    expect(r).toEqual([
      { id: 'agendar', label: 'agendar', color: '#3b82f6' },
      { id: 'cancelar', label: 'Cancelar', color: '#111111' },
      { id: 'outros', label: 'Outros', color: '#6b7280' },
    ]);
  });
  it('positivo: confidence_threshold > 0 adiciona low_confidence', () => {
    const r = getDynamicHandles('ai_intent', { intents: [], confidence_threshold: 0.7 });
    expect(r).toEqual([
      { id: 'low_confidence', label: 'Baixa Confiança', color: '#f59e0b' },
      { id: 'outros', label: 'Outros', color: '#6b7280' },
    ]);
  });
  it('negativo (caso travado): confidence_threshold 0 NÃO gera low_confidence', () => {
    const r = getDynamicHandles('ai_intent', { intents: [], confidence_threshold: 0 });
    expect(r.find((h) => h.id === 'low_confidence')).toBeUndefined();
  });
});

describe('getDynamicHandles — ai_agent_handoff (paridade BaseNode)', () => {
  it('positivo: agentes unicos das rotas + default_agent inedito + default sempre', () => {
    const r = getDynamicHandles('ai_agent_handoff', {
      intent_routes: [{ target_agent: 'vendas_agent' }, { target_agent: 'vendas_agent' }],
      default_agent: 'suporte_agent',
    });
    expect(r).toEqual([
      { id: 'vendas_agent', label: 'Vendas Agent', color: '#8b5cf6' },
      { id: 'suporte_agent', label: 'Default Agent', color: '#6b7280' },
      { id: 'default', label: 'Padrão (sem rota)', color: '#6b7280' },
    ]);
  });
  it('dado ausente: sem rotas/default_agent ainda retorna handle default', () => {
    const r = getDynamicHandles('ai_agent_handoff', {});
    expect(r).toEqual([{ id: 'default', label: 'Padrão (sem rota)', color: '#6b7280' }]);
  });
});

describe('getDynamicHandles — switch (paridade BaseNode)', () => {
  it('positivo: cases com handle truthy + default inedito', () => {
    const r = getDynamicHandles('switch', {
      cases: [{ value: 'a', handle: 'h1' }, { value: 'b', handle: '' }],
      default_handle: 'fallback',
    });
    expect(r).toEqual([
      { id: 'h1', label: 'a → h1', color: '#f59e0b' },
      { id: 'fallback', label: 'default', color: '#64748b' },
    ]);
  });
  it('dado ausente: sem default_handle usa "default"', () => {
    const r = getDynamicHandles('switch', { cases: [] });
    expect(r).toEqual([{ id: 'default', label: 'default', color: '#64748b' }]);
  });
});

describe('getDynamicHandles — randomizer (caso travado)', () => {
  it('positivo: paths com handle truthy', () => {
    const r = getDynamicHandles('randomizer', { paths: [{ handle: 'a', weight: 50 }, { handle: 'b', weight: 50 }] });
    expect(r).toEqual([
      { id: 'a', label: 'a (50%)', color: '#ec4899' },
      { id: 'b', label: 'b (50%)', color: '#ec4899' },
    ]);
  });
  it('negativo (caso travado): sem paths retorna [] (caller usa fallback true/false)', () => {
    expect(getDynamicHandles('randomizer', { paths: [] })).toEqual([]);
    expect(getDynamicHandles('randomizer', {})).toEqual([]);
  });
});

describe('getDynamicHandles — deal_in_stage (caso travado)', () => {
  it('negativo (caso travado): config vazia (só default) => [] — desliga o dinâmico', () => {
    expect(getDynamicHandles('deal_in_stage', {})).toEqual([]);
    expect(getDynamicHandles('deal_in_stage', { stages: [] })).toEqual([]);
  });
  it('positivo (caso travado): 1 stage => 2 handles (stage + default)', () => {
    const r = getDynamicHandles('deal_in_stage', { stages: [{ stage_id: 's1', stage_name: 'Negociação' }] });
    expect(r).toEqual([
      { id: 's1', label: 'Negociação', color: '#f59e0b' },
      { id: 'default', label: 'default', color: '#64748b' },
    ]);
  });
});

describe('getDynamicHandles — conversation (novo, Fase 104-01b)', () => {
  it('positivo: 2 send_text (2+1 botões) + 1 user_input => 3 handles de botão (ordem dos steps) + timeout + default', () => {
    const r = getDynamicHandles('conversation', {
      steps: [
        { kind: 'send_text', text: 'Confirma?', buttons: [{ id: 'btn_aaa1', title: 'Sim' }, { id: 'btn_bbb2', title: 'Não' }] },
        { kind: 'send_text', text: 'Mais alguma coisa?', buttons: [{ id: 'btn_ccc3', title: 'Sim' }] },
        { kind: 'user_input', question: 'Qual seu nome?', save_to: 'nome' },
      ],
    });
    expect(r.map((h) => h.id)).toEqual(['btn_aaa1', 'btn_bbb2', 'btn_ccc3', 'timeout', 'default']);
    expect(r[0]).toEqual({ id: 'btn_aaa1', label: 'Sim', color: '#3b82f6' });
  });
  it('negativo: steps vazio => só default (sem timeout)', () => {
    const r = getDynamicHandles('conversation', { steps: [] });
    expect(r).toEqual([{ id: 'default', label: 'Próximo passo', color: '#64748b' }]);
  });
  it('negativo: send_text sem botões e sem user_input => sem timeout (sem espera)', () => {
    const r = getDynamicHandles('conversation', { steps: [{ kind: 'send_text', text: 'Oi' }, { kind: 'delay', seconds: 5 }] });
    expect(r).toEqual([{ id: 'default', label: 'Próximo passo', color: '#64748b' }]);
  });
  it('dedup: button id repetido (entre steps) só aparece 1 vez', () => {
    const r = getDynamicHandles('conversation', {
      steps: [
        { kind: 'send_text', buttons: [{ id: 'btn_dup1', title: 'Sim' }] },
        { kind: 'send_text', buttons: [{ id: 'btn_dup1', title: 'Sim (repetido)' }] },
      ],
    });
    expect(r.filter((h) => h.id === 'btn_dup1')).toHaveLength(1);
  });
  it('positivo NÃO-ÓBVIO: handle de botão preserva o id btn_* CRU (sem transformação de título)', () => {
    const r = getDynamicHandles('conversation', {
      steps: [{ kind: 'send_text', buttons: [{ id: 'btn_z9x8w7v6', title: 'Título Bem Diferente do Id' }] }],
    });
    expect(r[0].id).toBe('btn_z9x8w7v6');
    expect(r[0].id).toMatch(/^btn_[a-z0-9]+$/);
  });
});

describe('getDynamicHandles — for_each (Fase 104-05b)', () => {
  it('sempre retorna loop + done (2 handles fixos, independem da config)', () => {
    const r = getDynamicHandles('for_each', {});
    expect(r.map((h) => h.id)).toEqual(['loop', 'done']);
    expect(r.map((h) => h.label)).toEqual(['Para cada item', 'Concluído']);
  });

  it('config preenchida não muda os handles (não são derivados do source/vars)', () => {
    const r = getDynamicHandles('for_each', { source: '{{variables.x}}', item_variable: 'produto' });
    expect(r.map((h) => h.id)).toEqual(['loop', 'done']);
  });
});

describe('subtype desconhecido', () => {
  it('retorna [] para qualquer subtype não mapeado', () => {
    expect(getDynamicHandles('send_message', {})).toEqual([]);
    expect(getDynamicHandles('if_else', {})).toEqual([]);
  });
});

describe('getDynamicHandleIds — projeção exata de getDynamicHandles', () => {
  const cases: Array<[string, Record<string, unknown>]> = [
    ['ai_intent', { intents: ['a', 'b'], confidence_threshold: 0.5 }],
    ['ai_agent_handoff', { intent_routes: [{ target_agent: 'x' }], default_agent: 'y' }],
    ['switch', { cases: [{ value: 1, handle: 'h1' }], default_handle: 'd' }],
    ['randomizer', { paths: [{ handle: 'a', weight: 10 }] }],
    ['randomizer', {}],
    ['deal_in_stage', { stages: [{ stage_id: 's1', stage_name: 'S1' }] }],
    ['deal_in_stage', {}],
    [
      'conversation',
      { steps: [{ kind: 'send_text', buttons: [{ id: 'btn_1', title: 'A' }] }, { kind: 'user_input' }] },
    ],
    ['unknown_subtype', {}],
  ];

  it.each(cases)('subtype=%s', (subtype, config) => {
    expect(getDynamicHandleIds(subtype, config)).toEqual(getDynamicHandles(subtype, config).map((h) => h.id));
  });
});

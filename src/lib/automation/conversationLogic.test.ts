import { describe, it, expect } from 'vitest';
import {
  normalizeReplyText,
  matchConversationButton,
  decideConversationResume,
  renderButtonsFallbackText,
  conversationButtonDeliveryMode,
  conversationTimeoutMs,
  conversationDelayPlan,
  buildMetaInteractiveButtons,
  buildGupshupQuickReply,
  selectEdgesForBranch,
  shouldRouteByBranch,
  type ConversationButton,
  type ConversationResumeState,
} from '../../../supabase/functions/automation-executor/_logic.ts';

const BUTTONS: ConversationButton[] = [
  { id: 'btn_aaa1', title: 'Sim' },
  { id: 'btn_bbb2', title: 'Não' },
];

describe('normalizeReplyText (Fase 104-01)', () => {
  it('positivo: acento/caixa — "Não" e "nao" normalizam igual', () => {
    expect(normalizeReplyText('Não')).toBe(normalizeReplyText('nao'));
    expect(normalizeReplyText('Não')).toBe('nao');
  });
  it('positivo: strip do prefixo "[botao] "', () => {
    expect(normalizeReplyText('[botao] Sim')).toBe('sim');
  });
  it('positivo: strip do prefixo "[lista] "', () => {
    expect(normalizeReplyText('[lista] Opção 1')).toBe('opcao 1');
  });
  it('negativo: sem prefixo nem acento, so lower+trim', () => {
    expect(normalizeReplyText('  Sim  ')).toBe('sim');
  });
  it('dado ausente: null/undefined => string vazia', () => {
    expect(normalizeReplyText(null)).toBe('');
    expect(normalizeReplyText(undefined)).toBe('');
  });
});

describe('matchConversationButton (Fase 104-01, ordem SEMANTICA #5)', () => {
  it('positivo NÃO-ÓBVIO: interactive_id vence titulo divergente', () => {
    const r = matchConversationButton(BUTTONS, {
      interactive_id: 'btn_bbb2',
      interactive_title: 'Sim', // titulo errado/divergente do id — id deve vencer
    });
    expect(r?.id).toBe('btn_bbb2');
  });
  it('positivo NÃO-ÓBVIO: raw_answer "[botao] Sim" casa botao "Sim"', () => {
    const r = matchConversationButton(BUTTONS, { raw_answer: '[botao] Sim' });
    expect(r?.title).toBe('Sim');
  });
  it('positivo NÃO-ÓBVIO: acento/caixa "nao" casa "Não"', () => {
    const r = matchConversationButton(BUTTONS, { raw_answer: 'nao' });
    expect(r?.title).toBe('Não');
  });
  it('positivo NÃO-ÓBVIO: degradado raw_answer "2" retorna o 2o botao quando degraded=true', () => {
    const r = matchConversationButton(BUTTONS, { raw_answer: '2' }, true);
    expect(r?.id).toBe('btn_bbb2');
  });
  it('negativo NÃO-ÓBVIO: "2" NÃO casa por numero sem degraded=true', () => {
    const r = matchConversationButton(BUTTONS, { raw_answer: '2' }, false);
    expect(r).toBeNull();
  });
  it('negativo NÃO-ÓBVIO: containment ambiguo (2 titulos contidos no texto) => null', () => {
    const buttons: ConversationButton[] = [
      { id: 'btn_c1', title: 'Sim' },
      { id: 'btn_c2', title: 'Simples' },
    ];
    // "simples" contem "sim" (Sim) E o proprio "simples" (Simples) — ambiguo
    const r = matchConversationButton(buttons, { raw_answer: 'quero simples' });
    expect(r).toBeNull();
  });
  it('positivo: containment unico', () => {
    const r = matchConversationButton(BUTTONS, { raw_answer: 'acho que sim mesmo' });
    expect(r?.title).toBe('Sim');
  });
  it('dado ausente: buttons vazio/null => null', () => {
    expect(matchConversationButton([], { raw_answer: 'sim' })).toBeNull();
    expect(matchConversationButton(null, { raw_answer: 'sim' })).toBeNull();
  });
  it('dado ausente: signal sem nenhum campo => null', () => {
    expect(matchConversationButton(BUTTONS, {})).toBeNull();
  });
});

describe('decideConversationResume (Fase 104-01)', () => {
  const baseButtons: ConversationResumeState = {
    node_id: 'n1', step_index: 0, awaiting: 'buttons', buttons: BUTTONS,
  };
  it('positivo NÃO-ÓBVIO: timeout em awaiting=input => branch timeout', () => {
    const state: ConversationResumeState = { node_id: 'n1', step_index: 2, awaiting: 'input' };
    const d = decideConversationResume(state, { timeout_no_answer: true });
    expect(d).toEqual({ kind: 'branch', handle: 'timeout' });
  });
  it('positivo NÃO-ÓBVIO: timeout em awaiting=buttons => branch timeout', () => {
    const d = decideConversationResume(baseButtons, { timeout_no_answer: true });
    expect(d).toEqual({ kind: 'branch', handle: 'timeout' });
  });
  it('positivo NÃO-ÓBVIO: awaiting=delay => continue step_index+1 (timeout ignorado)', () => {
    const state: ConversationResumeState = { node_id: 'n1', step_index: 3, awaiting: 'delay' };
    const d = decideConversationResume(state, {});
    expect(d).toEqual({ kind: 'continue', step_index: 4 });
  });
  it('positivo NÃO-ÓBVIO: input com texto vazio => reask no MESMO index com invalid_response_message', () => {
    const state: ConversationResumeState = {
      node_id: 'n1', step_index: 1, awaiting: 'input', invalid_response_message: 'Responda de novo',
    };
    const d = decideConversationResume(state, { raw_answer: '   ' });
    expect(d).toEqual({ kind: 'reask', step_index: 1, message: 'Responda de novo' });
  });
  it('positivo: input com texto => continue + save no save_to', () => {
    const state: ConversationResumeState = { node_id: 'n1', step_index: 1, awaiting: 'input', save_to: 'nome' };
    const d = decideConversationResume(state, { raw_answer: 'João' });
    expect(d).toEqual({ kind: 'continue', step_index: 2, save: { name: 'nome', value: 'João' } });
  });
  it('positivo: input com texto sem save_to => usa default conversation_reply', () => {
    const state: ConversationResumeState = { node_id: 'n1', step_index: 0, awaiting: 'input' };
    const d = decideConversationResume(state, { raw_answer: 'ok' });
    expect(d).toEqual({ kind: 'continue', step_index: 1, save: { name: 'conversation_reply', value: 'ok' } });
  });
  it('positivo: buttons com match => branch handle=button.id + clicked', () => {
    const d = decideConversationResume(baseButtons, { raw_answer: 'Sim' });
    expect(d).toEqual({ kind: 'branch', handle: 'btn_aaa1', clicked: BUTTONS[0] });
  });
  it('positivo NÃO-ÓBVIO: buttons com texto livre sem match => continue step_index+1', () => {
    const d = decideConversationResume(baseButtons, { raw_answer: 'talvez outro dia' });
    expect(d).toEqual({ kind: 'continue', step_index: 1 });
  });
  it('negativo: buttons sem match e texto vazio => reask MESMO index, message null', () => {
    const d = decideConversationResume(baseButtons, { raw_answer: '' });
    expect(d).toEqual({ kind: 'reask', step_index: 0, message: null });
  });
  it('dado ausente: signal completamente vazio em awaiting=buttons => reask', () => {
    const d = decideConversationResume(baseButtons, {});
    expect(d).toEqual({ kind: 'reask', step_index: 0, message: null });
  });
});

describe('renderButtonsFallbackText (Fase 104-01)', () => {
  it('positivo: lista numerada so com titulos nao-vazios', () => {
    const r = renderButtonsFallbackText('Escolha uma opção:', [
      { id: 'a', title: 'A' },
      { id: 'b', title: 'B' },
    ]);
    expect(r).toBe('Escolha uma opção:\n\n1. A\n2. B');
  });
  it('negativo NÃO-ÓBVIO: titulo vazio e pulado mas numeracao preserva a posicao original', () => {
    const r = renderButtonsFallbackText('T', [
      { id: 'a', title: '' },
      { id: 'b', title: 'B' },
    ]);
    expect(r).toBe('T\n\n2. B');
  });
  it('dado ausente: buttons vazio => devolve o texto original sem alterar', () => {
    expect(renderButtonsFallbackText('so texto', [])).toBe('so texto');
  });
});

describe('conversationButtonDeliveryMode (Fase 104-01)', () => {
  it.each(['whatsapp', 'whatsapp_cloud', 'whatsapp_gupshup'])('positivo: %s => interactive', (ch) => {
    expect(conversationButtonDeliveryMode(ch)).toBe('interactive');
  });
  it('negativo: ig degrada pra numbered', () => {
    expect(conversationButtonDeliveryMode('ig')).toBe('numbered');
  });
  it('dado ausente: null/undefined => numbered', () => {
    expect(conversationButtonDeliveryMode(null)).toBe('numbered');
    expect(conversationButtonDeliveryMode(undefined)).toBe('numbered');
  });
});

describe('conversationTimeoutMs (Fase 104-01)', () => {
  it('positivo NÃO-ÓBVIO: (0, minutes) clampa pro minimo 60_000, não vira default', () => {
    expect(conversationTimeoutMs(0, 'minutes')).toBe(60_000);
  });
  it('dado ausente NÃO-ÓBVIO: (undefined, undefined) => default 24h', () => {
    expect(conversationTimeoutMs(undefined, undefined)).toBe(86_400_000);
  });
  it('positivo: (2, hours) => 7_200_000', () => {
    expect(conversationTimeoutMs(2, 'hours')).toBe(7_200_000);
  });
  it('negativo: unit invalido => default 24h', () => {
    expect(conversationTimeoutMs(10, 'dias')).toBe(86_400_000);
  });
  it('negativo: clamp no teto 168h mesmo com valor absurdo', () => {
    expect(conversationTimeoutMs(1_000, 'hours')).toBe(604_800_000);
  });
});

describe('conversationDelayPlan (Fase 104-01)', () => {
  it('positivo NÃO-ÓBVIO: (45, 30_000) => inline false, ms 45_000', () => {
    expect(conversationDelayPlan(45, 30_000)).toEqual({ inline: false, ms: 45_000 });
  });
  it('positivo: (10, 30_000) => inline true (cabe no teto), ms 10_000', () => {
    expect(conversationDelayPlan(10, 30_000)).toEqual({ inline: true, ms: 10_000 });
  });
  it('negativo: clamp no teto 86400s', () => {
    expect(conversationDelayPlan(999_999, 30_000)).toEqual({ inline: false, ms: 86_400_000 });
  });
  it('dado ausente/invalido: seconds<=0 ou nao-numerico => inline true, ms 0', () => {
    expect(conversationDelayPlan(0, 30_000)).toEqual({ inline: true, ms: 0 });
    expect(conversationDelayPlan(undefined, 30_000)).toEqual({ inline: true, ms: 0 });
  });
});

describe('buildMetaInteractiveButtons (Fase 104-01)', () => {
  it('positivo NÃO-ÓBVIO: trunca title em 20 chars e corta no 4o botao', () => {
    const r = buildMetaInteractiveButtons('Escolha:', [
      { id: 'b1', title: 'Um título de botão bem grande que passa de vinte caracteres' },
      { id: 'b2', title: 'B' },
      { id: 'b3', title: 'C' },
      { id: 'b4', title: 'D (nunca deve aparecer)' },
    ]);
    expect(r).toEqual({
      type: 'button',
      body: { text: 'Escolha:' },
      action: {
        buttons: [
          { type: 'reply', reply: { id: 'b1', title: 'Um título de botão b'.slice(0, 20) } },
          { type: 'reply', reply: { id: 'b2', title: 'B' } },
          { type: 'reply', reply: { id: 'b3', title: 'C' } },
        ],
      },
    });
  });
  it('dado ausente: buttons vazio => action.buttons vazio', () => {
    const r = buildMetaInteractiveButtons('T', []);
    expect(r).toEqual({ type: 'button', body: { text: 'T' }, action: { buttons: [] } });
  });
});

describe('buildGupshupQuickReply (Fase 104-01)', () => {
  it('positivo: monta content+options no shape do gupshup-send', () => {
    const r = buildGupshupQuickReply('Escolha:', BUTTONS);
    expect(r).toEqual({
      content: { type: 'text', text: 'Escolha:' },
      options: [
        { type: 'text', title: 'Sim' },
        { type: 'text', title: 'Não' },
      ],
    });
  });
  it('negativo NÃO-ÓBVIO: corta no 4o botao (max 3)', () => {
    const r = buildGupshupQuickReply('T', [
      { id: 'a', title: 'A' }, { id: 'b', title: 'B' }, { id: 'c', title: 'C' }, { id: 'd', title: 'D' },
    ]);
    expect(r.options).toHaveLength(3);
  });
  it('dado ausente: buttons vazio => options vazio', () => {
    expect(buildGupshupQuickReply('T', []).options).toEqual([]);
  });
});

type E = { source_handle?: string | null };

describe('selectEdgesForBranch (Fase 104-01, GAP2+GAP3)', () => {
  it('positivo NÃO-ÓBVIO: branch null/falsy => edges inalteradas', () => {
    const edges: E[] = [{ source_handle: 'a' }, { source_handle: null }];
    expect(selectEdgesForBranch(edges, null)).toBe(edges);
    expect(selectEdgesForBranch(edges, undefined)).toBe(edges);
    expect(selectEdgesForBranch(edges, '')).toBe(edges);
  });
  it('positivo NÃO-ÓBVIO: match especifico => so a edge do branch + handle null (default EXCLUIDA)', () => {
    const edges: E[] = [{ source_handle: 'btn_a' }, { source_handle: 'btn_b' }, { source_handle: null }, { source_handle: 'default' }];
    const r = selectEdgesForBranch(edges, 'btn_a');
    expect(r).toEqual([{ source_handle: 'btn_a' }, { source_handle: null }]);
  });
  it('positivo NÃO-ÓBVIO: sem match especifico => handle null + default (fallback)', () => {
    const edges: E[] = [{ source_handle: 'btn_a' }, { source_handle: null }, { source_handle: 'default' }];
    const r = selectEdgesForBranch(edges, 'btn_inexistente');
    expect(r).toEqual([{ source_handle: null }, { source_handle: 'default' }]);
  });
  it('positivo NÃO-ÓBVIO: branch "default" com edge "default" existente => segue ela', () => {
    const edges: E[] = [{ source_handle: 'timeout' }, { source_handle: 'default' }];
    const r = selectEdgesForBranch(edges, 'default');
    expect(r).toEqual([{ source_handle: 'default' }]);
  });
  it('positivo: compat if_else true/false', () => {
    const edges: E[] = [{ source_handle: 'true' }, { source_handle: 'false' }];
    expect(selectEdgesForBranch(edges, 'true')).toEqual([{ source_handle: 'true' }]);
    expect(selectEdgesForBranch(edges, 'false')).toEqual([{ source_handle: 'false' }]);
  });
  it('dado ausente: edges vazio => []', () => {
    expect(selectEdgesForBranch([], 'qualquer')).toEqual([]);
  });
});

describe('shouldRouteByBranch (Fase 104-01, GAP3)', () => {
  it('positivo: condition qualquer subtype => true', () => {
    expect(shouldRouteByBranch('condition', 'if_else', new Set())).toBe(true);
    expect(shouldRouteByBranch('condition', 'switch', new Set())).toBe(true);
  });
  it('positivo: action "conversation" com Set(["conversation"]) => true', () => {
    expect(shouldRouteByBranch('action', 'conversation', new Set(['conversation']))).toBe(true);
  });
  it('negativo: action "send_message" fora do Set => false', () => {
    expect(shouldRouteByBranch('action', 'send_message', new Set(['conversation']))).toBe(false);
  });
  it('negativo: utility => false mesmo estando no Set', () => {
    expect(shouldRouteByBranch('utility', 'stop', new Set(['stop']))).toBe(false);
  });
});

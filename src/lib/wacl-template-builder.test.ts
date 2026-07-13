import { describe, it, expect } from 'vitest';
import {
  normalizeTemplateName,
  detectVariables,
  validateBuilder,
  buildCreatePayload,
  parseTemplateToBuilderState,
  emptyBuilderState,
  serializeBuilderState,
  hydrateBuilderState,
  type BuilderState,
} from './wacl-template-builder';

function baseState(): BuilderState {
  const state = emptyBuilderState();
  state.name = 'template_teste';
  state.bodyText = 'Corpo padrão de teste.';
  return state;
}

// Visão tipada mínima do shape Graph retornado por buildCreatePayload (components: unknown[]),
// só para os testes acessarem os campos com segurança de tipo (sem 'any').
interface GraphComponent {
  type: string;
  format?: string;
  text?: string;
  add_security_recommendation?: boolean;
  example: {
    body_text?: string[][];
    body_text_named_params?: Array<{ param_name: string; example: string }>;
    header_handle?: string[];
  };
  buttons: Array<{
    type: string;
    text?: string;
    url?: string;
    example?: unknown;
    otp_type?: string;
    phone_number?: string;
  }>;
  cards: Array<{ components: GraphComponent[] }>;
}

function findComponent(components: unknown[], type: string): GraphComponent {
  const found = (components as GraphComponent[]).find((c) => c.type === type);
  if (!found) throw new Error(`componente ${type} não encontrado no payload`);
  return found;
}

describe('normalizeTemplateName', () => {
  it('normaliza para lowercase com underscore', () => {
    expect(normalizeTemplateName('Pedido Confirmado!')).toBe('pedido_confirmado');
  });
});

describe('detectVariables', () => {
  it('detecta variáveis posicionais em ordem', () => {
    expect(detectVariables('Oi {{1}}, use {{2}}')).toEqual(['1', '2']);
  });

  it('detecta variáveis nomeadas', () => {
    expect(detectVariables('Oi {{nome}}')).toEqual(['nome']);
  });
});

describe('validateBuilder', () => {
  it('estado válido mínimo não gera erros', () => {
    expect(validateBuilder(baseState())).toEqual([]);
  });

  it('body com {{1}} sem exemplo gera erro', () => {
    const state = baseState();
    state.bodyText = 'Oi {{1}}, tudo bem?';
    expect(validateBuilder(state).length).toBeGreaterThan(0);
  });

  it('{{1}} e {{3}} gera erro de sequência', () => {
    const state = baseState();
    state.bodyText = 'Oi {{1}}, pedido {{3}}';
    state.bodyExamples = { '1': 'Ana', '3': 'X2' };
    const errors = validateBuilder(state);
    expect(errors.some((e) => e.includes('sequenciais'))).toBe(true);
  });

  it('botões QR, URL, QR gera erro de agrupamento', () => {
    const state = baseState();
    state.buttons = [
      { kind: 'quick_reply', text: 'Sim' },
      { kind: 'url', text: 'Site', url: 'https://exemplo.com' },
      { kind: 'quick_reply', text: 'Não' },
    ];
    const errors = validateBuilder(state);
    expect(errors.some((e) => e.includes('agrupados'))).toBe(true);
  });

  it('botões URL, QR, URL (QR ensanduichado, contíguo mas fora da borda) gera erro de agrupamento', () => {
    const state = baseState();
    state.buttons = [
      { kind: 'url', text: 'Site A', url: 'https://a.com' },
      { kind: 'quick_reply', text: 'Sim' },
      { kind: 'url', text: 'Site B', url: 'https://b.com' },
    ];
    const errors = validateBuilder(state);
    expect(errors.some((e) => e.includes('agrupados'))).toBe(true);
  });

  it('botões QR, QR, URL (grupo ancorado no início) não gera erro de agrupamento', () => {
    const state = baseState();
    state.buttons = [
      { kind: 'quick_reply', text: 'Sim' },
      { kind: 'quick_reply', text: 'Não' },
      { kind: 'url', text: 'Site', url: 'https://exemplo.com' },
    ];
    const errors = validateBuilder(state);
    expect(errors.some((e) => e.includes('agrupados'))).toBe(false);
  });

  it('botões URL, QR, QR (grupo ancorado no fim) não gera erro de agrupamento', () => {
    const state = baseState();
    state.buttons = [
      { kind: 'url', text: 'Site', url: 'https://exemplo.com' },
      { kind: 'quick_reply', text: 'Sim' },
      { kind: 'quick_reply', text: 'Não' },
    ];
    const errors = validateBuilder(state);
    expect(errors.some((e) => e.includes('agrupados'))).toBe(false);
  });

  it('carousel com 1 card gera erro', () => {
    const state = baseState();
    state.category = 'MARKETING';
    state.carousel = [
      { headerFormat: 'IMAGE', file: new File(['x'], 'a.jpg', { type: 'image/jpeg' }), bodyText: '', buttons: [] },
    ];
    const errors = validateBuilder(state);
    expect(errors.some((e) => e.includes('entre 2 e 10'))).toBe(true);
  });

  it('AUTH exige codeExpirationMinutes entre 1 e 90 quando definido', () => {
    const state = baseState();
    state.category = 'AUTHENTICATION';
    state.auth.codeExpirationMinutes = 200;
    const errors = validateBuilder(state);
    expect(errors.some((e) => e.includes('1 e 90'))).toBe(true);
  });
});

describe('buildCreatePayload', () => {
  it('POSITIONAL gera body_text na ordem das variáveis', () => {
    const state = baseState();
    state.bodyText = 'Oi {{1}}, pedido {{2}}';
    state.bodyExamples = { '1': 'Ana', '2': 'X2' };
    const payload = buildCreatePayload(state, { cardHandles: [] });
    const body = findComponent(payload.components, 'BODY');
    expect(body.example.body_text).toEqual([['Ana', 'X2']]);
  });

  it('NAMED gera body_text_named_params', () => {
    const state = baseState();
    state.parameterFormat = 'NAMED';
    state.bodyText = 'Oi {{nome}}, pedido {{numero}}';
    state.bodyExamples = { nome: 'Ana', numero: '123' };
    const payload = buildCreatePayload(state, { cardHandles: [] });
    const body = findComponent(payload.components, 'BODY');
    expect(body.example.body_text_named_params).toEqual([
      { param_name: 'nome', example: 'Ana' },
      { param_name: 'numero', example: '123' },
    ]);
  });

  it('botão URL dinâmica gera example com a URL completa', () => {
    const state = baseState();
    state.buttons = [
      { kind: 'url', text: 'Comprar', url: 'https://loja.com/promo/{{1}}', urlExample: 'https://loja.com/promo/ABC' },
    ];
    const payload = buildCreatePayload(state, { cardHandles: [] });
    const buttonsComp = findComponent(payload.components, 'BUTTONS');
    expect(buttonsComp.buttons[0]).toEqual({
      type: 'URL',
      text: 'Comprar',
      url: 'https://loja.com/promo/{{1}}',
      example: ['https://loja.com/promo/ABC'],
    });
  });

  it('AUTH copy_code gera BODY com add_security_recommendation e botão OTP', () => {
    const state = baseState();
    state.category = 'AUTHENTICATION';
    state.auth.addSecurityRecommendation = true;
    state.auth.otpType = 'copy_code';
    const payload = buildCreatePayload(state, { cardHandles: [] });
    expect(payload.components[0]).toEqual({ type: 'BODY', add_security_recommendation: true });
    const buttonsComp = findComponent(payload.components, 'BUTTONS');
    expect(buttonsComp.buttons[0]).toMatchObject({ type: 'OTP', otp_type: 'copy_code' });
  });

  it('carousel usa cardHandles na ordem', () => {
    const state = baseState();
    state.category = 'MARKETING';
    state.carousel = [
      { headerFormat: 'IMAGE', file: null, bodyText: '', buttons: [] },
      { headerFormat: 'VIDEO', file: null, bodyText: '', buttons: [] },
    ];
    const payload = buildCreatePayload(state, { cardHandles: ['handle1', 'handle2'] });
    const carousel = findComponent(payload.components, 'CAROUSEL');
    expect(carousel.cards[0].components[0].example.header_handle).toEqual(['handle1']);
    expect(carousel.cards[1].components[0].example.header_handle).toEqual(['handle2']);
  });
});

describe('parseTemplateToBuilderState (roundtrip)', () => {
  it('header IMAGE + body posicional + botões retorna needsMediaReupload true e estado coerente', () => {
    const tpl = {
      name: 'promo_verao',
      language: 'pt_BR',
      category: 'MARKETING',
      components: [
        { type: 'HEADER', format: 'IMAGE', example: { header_handle: ['4::abc'] } },
        { type: 'BODY', text: 'Oi {{1}}, aproveite {{2}}% de desconto!', example: { body_text: [['Ana', '20']] } },
        { type: 'FOOTER', text: 'Promoção válida por tempo limitado' },
        { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Quero!' }] },
      ],
    };
    const { state, needsMediaReupload } = parseTemplateToBuilderState(tpl);
    expect(needsMediaReupload).toBe(true);
    expect(state.headerKind).toBe('image');
    expect(state.bodyText).toBe('Oi {{1}}, aproveite {{2}}% de desconto!');
    expect(state.bodyExamples).toEqual({ '1': 'Ana', '2': '20' });
    expect(state.footerText).toBe('Promoção válida por tempo limitado');
    expect(state.buttons).toEqual([{ kind: 'quick_reply', text: 'Quero!' }]);
    expect(state.parameterFormat).toBe('POSITIONAL');
  });
});

describe('serializeBuilderState / hydrateBuilderState (Fase 98 rascunhos)', () => {
  it('remove File e sinaliza needsHeaderMedia/needsMedia', () => {
    const state = emptyBuilderState();
    state.headerKind = 'image';
    state.headerFile = new File(['x'], 'a.png', { type: 'image/png' });
    state.carousel = [
      { headerFormat: 'IMAGE', file: new File(['x'], 'b.png', { type: 'image/png' }), bodyText: 'Card 1', buttons: [] },
      { headerFormat: 'VIDEO', file: null, bodyText: 'Card 2', buttons: [] },
    ];
    const serialized = serializeBuilderState(state);
    expect((serialized as unknown as Record<string, unknown>).headerFile).toBeUndefined();
    expect(serialized.needsHeaderMedia).toBe(true);
    expect(serialized.carousel?.[0].needsMedia).toBe(true);
    expect(serialized.carousel?.[1].needsMedia).toBe(false);
    expect(JSON.stringify(serialized)).not.toContain('"file"');
  });

  it('hidrata de volta com file=null e needsMediaReupload=true quando havia mídia', () => {
    const state = emptyBuilderState();
    state.bodyText = 'Olá {{1}}';
    state.headerKind = 'document';
    state.headerFile = new File(['x'], 'doc.pdf', { type: 'application/pdf' });
    const serialized = serializeBuilderState(state);
    const { state: hydrated, needsMediaReupload } = hydrateBuilderState(serialized);
    expect(hydrated.headerFile).toBeNull();
    expect(hydrated.headerKind).toBe('document');
    expect(hydrated.bodyText).toBe('Olá {{1}}');
    expect(needsMediaReupload).toBe(true);
  });

  it('tolera rascunho antigo com campos ausentes (merge com emptyBuilderState)', () => {
    const { state, needsMediaReupload } = hydrateBuilderState({ name: 'antigo', bodyText: 'Oi' });
    expect(state.name).toBe('antigo');
    expect(state.bodyText).toBe('Oi');
    expect(state.category).toBe('MARKETING');
    expect(state.auth.otpType).toBe('copy_code');
    expect(needsMediaReupload).toBe(false);
  });

  it('hydrateBuilderState(null) devolve emptyBuilderState()', () => {
    const { state, needsMediaReupload } = hydrateBuilderState(null);
    expect(state).toEqual(emptyBuilderState());
    expect(needsMediaReupload).toBe(false);
  });
});

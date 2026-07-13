import { describe, it, expect } from 'vitest';
import {
  parseTemplateParams,
  buildSendComponents,
  missingParams,
  type TemplateComponent,
  type SendParamValues,
} from './wacl-template-send';

describe('parseTemplateParams + buildSendComponents — header/body separados (gap 2)', () => {
  const components: TemplateComponent[] = [
    { type: 'HEADER', format: 'TEXT', text: 'Oi {{1}}!' },
    { type: 'BODY', text: 'Pedido {{1}} de {{2}}' },
  ];

  it('separa headerTextVar das bodyVars', () => {
    const spec = parseTemplateParams('UTILITY', components);
    expect(spec.headerTextVar).toBe('1');
    expect(spec.bodyVars).toEqual(['1', '2']);
    expect(spec.parameterFormat).toBe('POSITIONAL');
  });

  it('gera component header com 1 parameter e body com 2 (nao mistura tudo no body)', () => {
    const spec = parseTemplateParams('UTILITY', components);
    const values: SendParamValues = {
      headerText: 'João',
      body: { '1': '123', '2': 'Maria' },
      buttons: {},
      cards: {},
    };
    const out = buildSendComponents(spec, values);
    expect(out).toContainEqual({ type: 'header', parameters: [{ type: 'text', text: 'João' }] });
    expect(out).toContainEqual({
      type: 'body',
      parameters: [
        { type: 'text', text: '123' },
        { type: 'text', text: 'Maria' },
      ],
    });
  });
});

describe('parseTemplateParams + buildSendComponents — NAMED params (gap 3)', () => {
  const components: TemplateComponent[] = [{ type: 'BODY', text: 'Olá {{first_name}}' }];

  it('detecta parameterFormat NAMED', () => {
    const spec = parseTemplateParams('MARKETING', components);
    expect(spec.parameterFormat).toBe('NAMED');
    expect(spec.bodyVars).toEqual(['first_name']);
  });

  it('gera parameter_name no envio', () => {
    const spec = parseTemplateParams('MARKETING', components);
    const values: SendParamValues = { body: { first_name: 'Jessica' }, buttons: {}, cards: {} };
    const out = buildSendComponents(spec, values);
    expect(out).toContainEqual({
      type: 'body',
      parameters: [{ type: 'text', parameter_name: 'first_name', text: 'Jessica' }],
    });
  });
});

describe('header de mídia — id vs link', () => {
  const components: TemplateComponent[] = [
    { type: 'HEADER', format: 'IMAGE' },
    { type: 'BODY', text: 'Oi' },
  ];

  it('detecta headerMediaFormat IMAGE', () => {
    const spec = parseTemplateParams('MARKETING', components);
    expect(spec.headerMediaFormat).toBe('IMAGE');
  });

  it('mode id gera { image: { id } }', () => {
    const spec = parseTemplateParams('MARKETING', components);
    const values: SendParamValues = {
      headerMedia: { mode: 'id', value: '123' },
      body: {},
      buttons: {},
      cards: {},
    };
    const out = buildSendComponents(spec, values);
    expect(out).toContainEqual({ type: 'header', parameters: [{ type: 'image', image: { id: '123' } }] });
  });

  it('mode link gera { image: { link } }', () => {
    const spec = parseTemplateParams('MARKETING', components);
    const values: SendParamValues = {
      headerMedia: { mode: 'link', value: 'https://exemplo.com/foto.jpg' },
      body: {},
      buttons: {},
      cards: {},
    };
    const out = buildSendComponents(spec, values);
    expect(out).toContainEqual({
      type: 'header',
      parameters: [{ type: 'image', image: { link: 'https://exemplo.com/foto.jpg' } }],
    });
  });
});

describe('BUTTONS — quick_reply, url dinâmica, copy_code com index real', () => {
  const components: TemplateComponent[] = [
    { type: 'BODY', text: 'Oi' },
    {
      type: 'BUTTONS',
      buttons: [
        { type: 'QUICK_REPLY', text: 'Sim' },
        { type: 'URL', text: 'Comprar', url: 'https://loja.com/{{1}}' },
        { type: 'COPY_CODE', text: 'Copiar cupom' },
      ],
    },
  ];

  it('gera specs com index 0/1/2 na ordem do array', () => {
    const spec = parseTemplateParams('MARKETING', components);
    expect(spec.buttons).toHaveLength(3);
    expect(spec.buttons[0]).toMatchObject({ index: 0, subType: 'quick_reply' });
    expect(spec.buttons[1]).toMatchObject({ index: 1, subType: 'url', urlTemplate: 'https://loja.com/{{1}}' });
    expect(spec.buttons[2]).toMatchObject({ index: 2, subType: 'copy_code' });
  });

  it('envio gera sub_type/payload/coupon_code corretos e index como string', () => {
    const spec = parseTemplateParams('MARKETING', components);
    const values: SendParamValues = {
      body: {},
      buttons: { 1: 'promo10', 2: 'CUPOM10' },
      cards: {},
    };
    const out = buildSendComponents(spec, values);
    expect(out).toContainEqual({
      type: 'button',
      sub_type: 'quick_reply',
      index: '0',
      parameters: [{ type: 'payload', payload: 'Sim' }], // default = label quando payload nao preenchido
    });
    expect(out).toContainEqual({
      type: 'button',
      sub_type: 'url',
      index: '1',
      parameters: [{ type: 'text', text: 'promo10' }],
    });
    expect(out).toContainEqual({
      type: 'button',
      sub_type: 'copy_code',
      index: '2',
      parameters: [{ type: 'coupon_code', coupon_code: 'CUPOM10' }],
    });
  });
});

describe('CAROUSEL — 2 cards, header IMAGE + quick_reply + url dinâmica (payload verbatim research §4)', () => {
  const components: TemplateComponent[] = [
    { type: 'BODY', text: 'Rare succulents for sale! {{1}}, they are {{2}} with code {{3}}.' },
    {
      type: 'CAROUSEL',
      cards: [
        {
          components: [
            { type: 'HEADER', format: 'IMAGE' },
            {
              type: 'BUTTONS',
              buttons: [
                { type: 'QUICK_REPLY', text: 'Send me more like this!' },
                { type: 'URL', text: 'Shop', url: 'https://www.luckyshrub.com/rare-succulents/{{1}}' },
              ],
            },
          ],
        },
        {
          components: [
            { type: 'HEADER', format: 'IMAGE' },
            {
              type: 'BUTTONS',
              buttons: [
                { type: 'QUICK_REPLY', text: 'Send me more like this!' },
                { type: 'URL', text: 'Shop', url: 'https://www.luckyshrub.com/rare-succulents/{{1}}' },
              ],
            },
          ],
        },
      ],
    },
  ];

  it('parseia 2 cards com headerFormat IMAGE e botoes por card', () => {
    const spec = parseTemplateParams('MARKETING', components);
    expect(spec.bodyVars).toEqual(['1', '2', '3']);
    expect(spec.cards).toHaveLength(2);
    expect(spec.cards[0]).toMatchObject({ cardIndex: 0, headerFormat: 'IMAGE' });
    expect(spec.cards[0].buttons).toHaveLength(2);
    expect(spec.cards[0].buttons[0]).toMatchObject({ index: 0, subType: 'quick_reply' });
    expect(spec.cards[0].buttons[1]).toMatchObject({ index: 1, subType: 'url' });
    expect(spec.cards[1].cardIndex).toBe(1);
  });

  it('envio gera card_index + mídia por id + botões por card', () => {
    const spec = parseTemplateParams('MARKETING', components);
    const values: SendParamValues = {
      body: { '1': 'Pablo', '2': '20%', '3': '20OFF' },
      buttons: {},
      cards: {
        0: { media: { mode: 'id', value: '1558081531584829' }, buttons: { 0: 'more-aloes', 1: 'blue-elf' } },
        1: { media: { mode: 'id', value: '861236878885705' }, buttons: { 0: 'more-crassulas', 1: 'buddhas-temple' } },
      },
    };
    const out = buildSendComponents(spec, values);

    expect(out).toContainEqual({
      type: 'body',
      parameters: [
        { type: 'text', text: 'Pablo' },
        { type: 'text', text: '20%' },
        { type: 'text', text: '20OFF' },
      ],
    });

    const carousel = out.find(c => c.type === 'carousel') as { cards: Array<Record<string, unknown>> };
    expect(carousel).toBeDefined();
    expect(carousel.cards).toEqual([
      {
        card_index: 0,
        components: [
          { type: 'header', parameters: [{ type: 'image', image: { id: '1558081531584829' } }] },
          { type: 'button', sub_type: 'quick_reply', index: '0', parameters: [{ type: 'payload', payload: 'more-aloes' }] },
          { type: 'button', sub_type: 'url', index: '1', parameters: [{ type: 'text', text: 'blue-elf' }] },
        ],
      },
      {
        card_index: 1,
        components: [
          { type: 'header', parameters: [{ type: 'image', image: { id: '861236878885705' } }] },
          { type: 'button', sub_type: 'quick_reply', index: '0', parameters: [{ type: 'payload', payload: 'more-crassulas' }] },
          { type: 'button', sub_type: 'url', index: '1', parameters: [{ type: 'text', text: 'buddhas-temple' }] },
        ],
      },
    ]);
  });
});

describe('AUTHENTICATION — código duplicado body + botão OTP', () => {
  it('spec fixa com bodyVars=[1] e isAuth true', () => {
    const spec = parseTemplateParams('AUTHENTICATION', []);
    expect(spec.isAuth).toBe(true);
    expect(spec.bodyVars).toEqual(['1']);
  });

  it('envio gera body e botão url index 0 com o MESMO código', () => {
    const spec = parseTemplateParams('AUTHENTICATION', []);
    const values: SendParamValues = { authCode: 'J8FpnYnP', body: {}, buttons: {}, cards: {} };
    const out = buildSendComponents(spec, values);
    expect(out).toEqual([
      { type: 'body', parameters: [{ type: 'text', text: 'J8FpnYnP' }] },
      { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: 'J8FpnYnP' }] },
    ]);
  });
});

describe('missingParams', () => {
  const components: TemplateComponent[] = [
    { type: 'HEADER', format: 'IMAGE' },
    { type: 'BODY', text: 'Oi {{1}}, seu pedido {{2}} chegou' },
    { type: 'BUTTONS', buttons: [{ type: 'URL', text: 'Ver', url: 'https://x.com/{{1}}' }] },
  ];

  it('lista 4 pendencias quando nada esta preenchido (header midia + 2 body vars + 1 url)', () => {
    const spec = parseTemplateParams('MARKETING', components);
    const values: SendParamValues = { body: {}, buttons: {}, cards: {} };
    expect(missingParams(spec, values)).toHaveLength(4);
  });

  it('retorna vazio quando tudo esta preenchido', () => {
    const spec = parseTemplateParams('MARKETING', components);
    const values: SendParamValues = {
      headerMedia: { mode: 'id', value: '123' },
      body: { '1': 'João', '2': '999' },
      buttons: { 0: 'joao' },
      cards: {},
    };
    expect(missingParams(spec, values)).toEqual([]);
  });
});

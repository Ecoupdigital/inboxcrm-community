import { describe, it, expect } from 'vitest';
import { mergeTemplateButtons } from './templateButtons';
import { extractQuickReplyButtons } from '../gupshup-utils';

// Fase 107-02b: red-green das 2 puras de derivação/merge de botões do send_template
// (consumidas pelo form no 107-02d).

describe('mergeTemplateButtons', () => {
  function makeGenId(prefix = 'btn_t'): () => string {
    let n = 0;
    return () => `${prefix}${++n}`;
  }

  it('derived vazio => []', () => {
    expect(mergeTemplateButtons([], [], makeGenId())).toEqual([]);
    expect(mergeTemplateButtons([], null, makeGenId())).toEqual([]);
    expect(mergeTemplateButtons([], undefined, makeGenId())).toEqual([]);
  });

  it('tudo novo (sem existing) => ids do genId, na ordem', () => {
    const derived = [{ index: 0, text: 'Sim' }, { index: 1, text: 'Não' }];
    const result = mergeTemplateButtons(derived, [], makeGenId());
    expect(result).toEqual([
      { id: 'btn_t1', index: 0, text: 'Sim' },
      { id: 'btn_t2', index: 1, text: 'Não' },
    ]);
  });

  it('PRESERVA id quando index+texto batem (caso central)', () => {
    const derived = [{ index: 0, text: 'Sim' }, { index: 1, text: 'Não' }];
    const existing = [
      { id: 'btn_aaa', index: 0, text: 'Sim' },
      { id: 'btn_bbb', index: 1, text: 'Não' },
    ];
    const result = mergeTemplateButtons(derived, existing, makeGenId());
    expect(result).toEqual([
      { id: 'btn_aaa', index: 0, text: 'Sim' },
      { id: 'btn_bbb', index: 1, text: 'Não' },
    ]);
  });

  it('texto mudou no mesmo index => id NOVO', () => {
    const derived = [{ index: 0, text: 'Talvez' }];
    const existing = [{ id: 'btn_aaa', index: 0, text: 'Sim' }];
    const result = mergeTemplateButtons(derived, existing, makeGenId());
    expect(result).toEqual([{ id: 'btn_t1', index: 0, text: 'Talvez' }]);
  });

  it('index mudou pro mesmo texto => id NOVO', () => {
    const derived = [{ index: 1, text: 'Sim' }];
    const existing = [{ id: 'btn_aaa', index: 0, text: 'Sim' }];
    const result = mergeTemplateButtons(derived, existing, makeGenId());
    expect(result).toEqual([{ id: 'btn_t1', index: 1, text: 'Sim' }]);
  });

  it('botão removido do template some do resultado', () => {
    const derived = [{ index: 0, text: 'Sim' }];
    const existing = [
      { id: 'btn_aaa', index: 0, text: 'Sim' },
      { id: 'btn_bbb', index: 1, text: 'Não' },
    ];
    const result = mergeTemplateButtons(derived, existing, makeGenId());
    expect(result).toEqual([{ id: 'btn_aaa', index: 0, text: 'Sim' }]);
  });

  it('id de existing nunca reusado 2x', () => {
    // Dois botões derivados com o mesmo index+texto (caso degenerado): só o primeiro
    // pode reusar o id de existing, o segundo ganha id novo.
    const derived = [{ index: 0, text: 'Sim' }, { index: 0, text: 'Sim' }];
    const existing = [{ id: 'btn_aaa', index: 0, text: 'Sim' }];
    const result = mergeTemplateButtons(derived, existing, makeGenId());
    expect(result).toEqual([
      { id: 'btn_aaa', index: 0, text: 'Sim' },
      { id: 'btn_t1', index: 0, text: 'Sim' },
    ]);
  });
});

describe('extractQuickReplyButtons', () => {
  it('forma components (Meta-like): index = posição no array COMPLETO de botões', () => {
    const componentsJson = {
      components: [
        {
          type: 'BUTTONS',
          buttons: [
            { type: 'QUICK_REPLY', text: 'Sim' },
            { type: 'URL', text: 'Site', url: 'x' },
            { type: 'QUICK_REPLY', text: 'Não' },
          ],
        },
      ],
    };
    expect(extractQuickReplyButtons(componentsJson)).toEqual([
      { index: 0, text: 'Sim' },
      { index: 2, text: 'Não' },
    ]);
  });

  it('forma containerMeta: buttons no topo', () => {
    const componentsJson = {
      buttons: [{ type: 'QUICK_REPLY', text: 'Ok' }],
      data: 'corpo',
    };
    expect(extractQuickReplyButtons(componentsJson)).toEqual([{ index: 0, text: 'Ok' }]);
  });

  it('type case-insensitive', () => {
    const componentsJson = { buttons: [{ type: 'quick_reply', text: 'Ok' }] };
    expect(extractQuickReplyButtons(componentsJson)).toEqual([{ index: 0, text: 'Ok' }]);
  });

  it('forma legada sem estrutura de botões => []', () => {
    expect(extractQuickReplyButtons({ body: 'x' })).toEqual([]);
    expect(extractQuickReplyButtons({})).toEqual([]);
    expect(extractQuickReplyButtons(null)).toEqual([]);
    expect(extractQuickReplyButtons(undefined)).toEqual([]);
  });

  it('botão sem texto é filtrado', () => {
    const componentsJson = { buttons: [{ type: 'QUICK_REPLY', text: '' }, { type: 'QUICK_REPLY' }] };
    expect(extractQuickReplyButtons(componentsJson)).toEqual([]);
  });
});

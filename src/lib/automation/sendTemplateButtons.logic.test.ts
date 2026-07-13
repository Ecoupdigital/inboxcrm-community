import { describe, it, expect } from 'vitest';
import { sanitizeSendTemplateButtons, isForbiddenInLoopBody } from '../../../supabase/functions/automation-executor/_logic.ts';

describe('107-02 sanitizeSendTemplateButtons', () => {
  it('mapeia {id,index,text}->{id,index,title} preservando ordem', () => {
    expect(sanitizeSendTemplateButtons([{ id: 'btn_a1', index: 0, text: 'Sim' }, { id: 'btn_b2', index: 1, text: 'Não' }]))
      .toEqual([{ id: 'btn_a1', index: 0, title: 'Sim' }, { id: 'btn_b2', index: 1, title: 'Não' }]);
  });
  it('impõe convenção ^btn_[a-z0-9]+$ e index inteiro >= 0; filtra sem texto, id/index duplicado; não-array = []', () => {
    expect(sanitizeSendTemplateButtons(null)).toEqual([]);
    expect(sanitizeSendTemplateButtons([{ id: 'sim', index: 0, text: 'x' }, { id: 'BTN_A', index: 1, text: 'x' }])).toEqual([]);
    expect(sanitizeSendTemplateButtons([{ id: 'btn_a', text: 'sem index' }, { id: 'btn_b', index: -1, text: 'x' }, { id: 'btn_c', index: 1.5, text: 'x' }])).toEqual([]);
    expect(sanitizeSendTemplateButtons([{ id: 'btn_a', index: 0, text: '' }])).toEqual([]);
    expect(sanitizeSendTemplateButtons([{ id: 'btn_a', index: 0, text: 'x' }, { id: 'btn_a', index: 1, text: 'y' }])).toHaveLength(1);
    expect(sanitizeSendTemplateButtons([{ id: 'btn_a', index: 0, text: 'x' }, { id: 'btn_b', index: 0, text: 'y' }])).toHaveLength(1);
  });
  it('trunca título em 25 e corta no 11º botão', () => {
    expect(sanitizeSendTemplateButtons([{ id: 'btn_a', index: 0, text: 'Texto bem comprido que passa dos vinte e cinco' }])[0].title).toHaveLength(25);
    const eleven = Array.from({ length: 11 }, (_, i) => ({ id: `btn_x${i}`, index: i, text: `${i}` }));
    expect(sanitizeSendTemplateButtons(eleven)).toHaveLength(10);
  });
});

describe('107-02 isForbiddenInLoopBody send_template (sincronia tripla)', () => {
  it('send_template só é proibido no loop com buttons + wait (mesma semântica do send_message)', () => {
    expect(isForbiddenInLoopBody('send_template', { buttons: [{ id: 'btn_a', index: 0, text: 'x' }] })).toBe(true);
    expect(isForbiddenInLoopBody('send_template', { buttons: [{ id: 'btn_a', index: 0, text: 'x' }], wait_for_reply: false })).toBe(false);
    expect(isForbiddenInLoopBody('send_template', {})).toBe(false);
  });
});

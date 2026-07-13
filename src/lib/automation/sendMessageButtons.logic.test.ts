import { describe, it, expect } from 'vitest';
import { sanitizeSendMessageButtons } from '../../../supabase/functions/automation-executor/_logic.ts';

describe('104-02 sanitizeSendMessageButtons', () => {
  it('mapeia {id,text}->{id,title} preservando ordem', () => {
    expect(sanitizeSendMessageButtons([{ id: 'btn_a1', text: 'Sim' }, { id: 'btn_b2', text: 'Não' }]))
      .toEqual([{ id: 'btn_a1', title: 'Sim' }, { id: 'btn_b2', title: 'Não' }]);
  });
  it('impõe convenção ^btn_[a-z0-9]+$: filtra id fora do padrão, reservado, sem texto, duplicado; nao-array = []', () => {
    expect(sanitizeSendMessageButtons(null)).toEqual([]);
    expect(sanitizeSendMessageButtons([{ id: 'sim', text: 'Sim' }, { id: 'BTN_A', text: 'x' }, { id: 'btn_', text: 'y' }])).toEqual([]);
    expect(sanitizeSendMessageButtons([{ id: 'timeout', text: 'x' }, { id: 'default', text: 'y' }, { id: 'true', text: 'z' }])).toEqual([]);
    expect(sanitizeSendMessageButtons([{ id: 'btn_a', text: '' }, { text: 'sem id' }])).toEqual([]);
    expect(sanitizeSendMessageButtons([{ id: 'btn_a', text: 'x' }, { id: 'btn_a', text: 'y' }])).toHaveLength(1);
  });
  it('trunca titulo em 20 e corta no 4o botao', () => {
    expect(sanitizeSendMessageButtons([{ id: 'btn_a', text: 'Texto muito longo que passa de vinte' }])[0].title).toHaveLength(20);
    expect(sanitizeSendMessageButtons([
      { id: 'btn_a', text: '1' }, { id: 'btn_b', text: '2' }, { id: 'btn_c', text: '3' }, { id: 'btn_d', text: '4' },
    ])).toHaveLength(3);
  });
});

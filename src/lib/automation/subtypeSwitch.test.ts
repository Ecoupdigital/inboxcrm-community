import { describe, it, expect } from 'vitest';
import { listSubtypeSwitchOptions, mergeConfigOnSubtypeChange } from './subtypeSwitch';

describe('listSubtypeSwitchOptions (Fase 104-03c)', () => {
  it('trigger nunca tem opções de troca (delete+recria, sync trigger_type/pg_cron)', () => {
    expect(listSubtypeSwitchOptions('trigger', 'new_message')).toEqual([]);
    expect(listSubtypeSwitchOptions('trigger', 'scheduled')).toEqual([]);
  });

  it('condition/if_else retorna todos os itens de type=condition da mesma categoria, incluindo text_contains e o próprio if_else', () => {
    const options = listSubtypeSwitchOptions('condition', 'if_else');
    expect(options.length).toBeGreaterThan(1);
    expect(options.every((o) => o.type === 'condition')).toBe(true);
    expect(options.some((o) => o.subtype === 'if_else')).toBe(true);
    expect(options.some((o) => o.subtype === 'text_contains')).toBe(true);
  });

  it('action/ai_chat retorna só os AI de type action (sem ai_intent, que é condition)', () => {
    const options = listSubtypeSwitchOptions('action', 'ai_chat');
    expect(options.every((o) => o.type === 'action')).toBe(true);
    expect(options.some((o) => o.subtype === 'ai_intent')).toBe(false);
  });

  it('subtype inexistente ou categoria não encontrada retorna []', () => {
    expect(listSubtypeSwitchOptions('action', 'nao_existe_xyz')).toEqual([]);
  });
});

describe('mergeConfigOnSubtypeChange (Fase 104-03c)', () => {
  it('preserva chaves em comum, descarta o resto, completa com defaults do alvo', () => {
    const result = mergeConfigOnSubtypeChange(
      { field_path: 'x', operator: 'equals', foo: 1 },
      { field_path: '', keywords: '' }
    );
    expect(result.config).toEqual({ field_path: 'x', keywords: '' });
    expect(result.droppedKeys.sort()).toEqual(['foo', 'operator']);
  });

  it('config vazio ou undefined não explode', () => {
    expect(mergeConfigOnSubtypeChange({}, { a: 1 })).toEqual({ config: { a: 1 }, droppedKeys: [] });
    expect(mergeConfigOnSubtypeChange(undefined as unknown as Record<string, unknown>, { a: 1 })).toEqual({
      config: { a: 1 },
      droppedKeys: [],
    });
  });

  it('targetDefaultConfig vazio/undefined descarta tudo do current', () => {
    const result = mergeConfigOnSubtypeChange({ a: 1, b: 2 }, undefined as unknown as Record<string, unknown>);
    expect(result.config).toEqual({});
    expect(result.droppedKeys.sort()).toEqual(['a', 'b']);
  });
});

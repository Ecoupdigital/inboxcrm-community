import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { triggerSchemas } from './triggers';
import { actionSchemas } from './actions';

const keys = (x: z.ZodTypeAny) => Object.keys((x as z.ZodObject<z.ZodRawShape>).shape);

describe('schemas drift — Fase 100-05', () => {
  it('TRG-05: new_contact sem source/has_tag', () => {
    const k = keys(triggerSchemas.new_contact);
    expect(k).not.toContain('source');
    expect(k).not.toContain('has_tag');
  });

  it('INT-08: javascript com save_result_to+timeout_ms, sem output_variable', () => {
    const k = keys(actionSchemas.javascript);
    expect(k).toContain('save_result_to');
    expect(k).toContain('timeout_ms');
    expect(k).not.toContain('output_variable');
    expect(
      actionSchemas.javascript.safeParse({ code: 'return 1', timeout_ms: 5000, save_result_to: 'r' }).success
    ).toBe(true);
  });
});

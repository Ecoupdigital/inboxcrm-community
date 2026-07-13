// =====================================================
// CUSTOM TOOL EXECUTOR — TESTS (Fase 49-03)
// Run: deno test supabase/functions/custom-tool-executor/test.ts
// =====================================================

import { assertEquals } from 'https://deno.land/std@0.224.0/testing/asserts.ts';
import { validateAgainstSchema } from '../_shared/json-schema-validator.ts';

// ---------------------------------------------------------------
// validateAgainstSchema
// ---------------------------------------------------------------

Deno.test('validateAgainstSchema: object with required keys', () => {
  const schema = {
    type: 'object',
    required: ['foo'],
    properties: { foo: { type: 'string' } },
  };
  assertEquals(validateAgainstSchema({ foo: 'bar' }, schema), []);
  assertEquals(validateAgainstSchema({}, schema).length, 1);
  assertEquals(validateAgainstSchema({ foo: 123 }, schema).length, 1);
});

Deno.test('validateAgainstSchema: nested object', () => {
  const schema = {
    type: 'object',
    properties: {
      user: {
        type: 'object',
        required: ['id'],
        properties: { id: { type: 'string' }, age: { type: 'number' } },
      },
    },
  };
  assertEquals(validateAgainstSchema({ user: { id: 'x', age: 5 } }, schema), []);
  const errs = validateAgainstSchema({ user: { age: 'oops' } }, schema);
  // 2 errors: missing required id + wrong type for age
  assertEquals(errs.length, 2);
});

Deno.test('validateAgainstSchema: array items', () => {
  const schema = {
    type: 'array',
    items: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
  };
  assertEquals(validateAgainstSchema([{ id: 'a' }, { id: 'b' }], schema), []);
  assertEquals(validateAgainstSchema([{ id: 'a' }, {}], schema).length, 1);
});

Deno.test('validateAgainstSchema: empty schema is permissive', () => {
  assertEquals(validateAgainstSchema({ anything: true }, {}), []);
  assertEquals(validateAgainstSchema(null, {}), []);
});

Deno.test('validateAgainstSchema: wrong root type halts deep validation', () => {
  const schema = {
    type: 'object',
    required: ['foo'],
    properties: { foo: { type: 'string' } },
  };
  // value is array, not object — only the root type error matters
  const errs = validateAgainstSchema(['nope'], schema);
  assertEquals(errs.length, 1);
  assertEquals(errs[0].message, 'expected type object, got array');
});

Deno.test('validateAgainstSchema: null type detected', () => {
  const schema = { type: 'string' };
  const errs = validateAgainstSchema(null, schema);
  assertEquals(errs.length, 1);
  assertEquals(errs[0].message, 'expected type string, got null');
});

Deno.test('validateAgainstSchema: nested array path reported', () => {
  const schema = {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: { type: 'object', required: ['name'], properties: { name: { type: 'string' } } },
      },
    },
  };
  const errs = validateAgainstSchema({ items: [{ name: 'ok' }, { wrong: 1 }] }, schema);
  assertEquals(errs.length, 1);
  assertEquals(errs[0].path, 'items[1].name');
});

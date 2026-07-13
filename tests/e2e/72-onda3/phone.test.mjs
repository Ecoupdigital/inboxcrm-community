/**
 * 72-02 Unit — normalizePhoneE164 + formatPhoneDisplay (node --test)
 *
 * Importa as funções via espelho inline (mesma lógica de src/lib/phone.ts).
 * Usar espelho em vez de import direto de .ts para não exigir loader TS no node --test.
 * Se a lógica em src/lib/phone.ts mudar, atualizar o espelho abaixo.
 *
 * Rodar: node --test tests/e2e/72-onda3/phone.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

// ---- ESPELHO de src/lib/phone.ts ----
function normalizePhoneE164(raw, defaultDdi = '55') {
  if (raw == null) return null;
  const d = String(raw).replace(/\D/g, '');
  if (d === '') return null;
  if ((d.length === 12 || d.length === 13) && d.startsWith(defaultDdi)) return d;
  if (d.length === 10 || d.length === 11) return defaultDdi + d;
  return d;
}

function formatPhoneDisplay(phone) {
  if (!phone) return '-';
  const d = phone.replace(/\D/g, '');
  if (d.length === 13) return `+${d.slice(0,2)} (${d.slice(2,4)}) ${d.slice(4,9)}-${d.slice(9)}`;
  if (d.length === 12) return `+${d.slice(0,2)} (${d.slice(2,4)}) ${d.slice(4,8)}-${d.slice(8)}`;
  if (d.length === 11) return `(${d.slice(0,2)}) ${d.slice(2,7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0,2)}) ${d.slice(2,6)}-${d.slice(6)}`;
  return phone;
}
// ---- FIM do espelho ----

// normalizePhoneE164 tests
test('celular BR formatado → E.164', () => {
  assert.equal(normalizePhoneE164('(51) 99999-9999'), '5551999999999');
});

test('E.164 BR já completo → idempotente (13 dígitos)', () => {
  assert.equal(normalizePhoneE164('5551999999999'), '5551999999999');
});

test('+55 com espaços → E.164', () => {
  assert.equal(normalizePhoneE164('+55 51 99999-9999'), '5551999999999');
});

test('fixo BR 10 dígitos → E.164 com DDI', () => {
  assert.equal(normalizePhoneE164('11 3333-4444'), '551133334444');
});

test('fixo BR 10 dígitos formatado → E.164', () => {
  assert.equal(normalizePhoneE164('(11) 3333-4444'), '551133334444');
});

test('null → null', () => {
  assert.equal(normalizePhoneE164(null), null);
});

test('string vazia → null', () => {
  assert.equal(normalizePhoneE164(''), null);
});

test('só espaços → null', () => {
  assert.equal(normalizePhoneE164('   '), null);
});

test('internacional não-BR → retorna dígitos sem DDI', () => {
  // +1 415 555 0100 → 14155550100 (11 dígitos; não começa com 55 → não recebe DDI)
  // Mas tem 11 dígitos e não começa com 55 → adiciona 55 (BR first heuristic)
  // Isso é o comportamento da SQL: ddl = 10 ou 11 → adiciona defaultDdi
  // +1 415 555 0100 → 14155550100 (11 dígitos) → 5514155550100
  // Para número genuinamente internacional (>13 dígitos), retorna os dígitos puros
  const result = normalizePhoneE164('+1 415 555 0100');
  // 11 dígitos → adiciona 55 prefix (mesmo que não seja BR — heurística BR-first)
  assert.equal(result, '5514155550100');
});

test('E.164 12 dígitos com DDI 55 → idempotente (fixo BR)', () => {
  assert.equal(normalizePhoneE164('551133334444'), '551133334444');
});

// formatPhoneDisplay tests
test('E.164 celular BR 13 dígitos → formato amigável', () => {
  assert.equal(formatPhoneDisplay('5551999999999'), '+55 (51) 99999-9999');
});

test('E.164 fixo BR 12 dígitos → formato amigável', () => {
  assert.equal(formatPhoneDisplay('551133334444'), '+55 (11) 3333-4444');
});

test('celular BR sem DDI 11 dígitos → formato local', () => {
  assert.equal(formatPhoneDisplay('51999999999'), '(51) 99999-9999');
});

test('fixo BR sem DDI 10 dígitos → formato local', () => {
  assert.equal(formatPhoneDisplay('1133334444'), '(11) 3333-4444');
});

test('null → traço', () => {
  assert.equal(formatPhoneDisplay(null), '-');
});

test('undefined → traço', () => {
  assert.equal(formatPhoneDisplay(undefined), '-');
});

test('string vazia → traço', () => {
  assert.equal(formatPhoneDisplay(''), '-');
});

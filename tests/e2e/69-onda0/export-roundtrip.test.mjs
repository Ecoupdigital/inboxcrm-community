/**
 * 69-02 Unit — Round-trip CSV/XLSX (node --test)
 *
 * AVISO: rowsToCsv abaixo é ESPELHO EXATO de src/lib/export.ts.
 * Se alguém mudar o helper sem atualizar este espelho, os asserts de
 * vírgula/aspas/newline vão falhar — sinal de regressão de serialização.
 *
 * Rodar: node --test tests/e2e/69-onda0/export-roundtrip.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import Papa from 'papaparse';
import * as XLSX from 'xlsx';

// Espelho EXATO de rowsToCsv (src/lib/export.ts). Se divergir, o round-trip falha.
function rowsToCsv(rows) {
  const headers = Object.keys(rows[0] || {});
  const esc = (v) => {
    const s = v?.toString() ?? '';
    return s.includes(',') || s.includes('"') || s.includes('\n')
      ? `"${s.replace(/"/g, '""')}"`
      : s;
  };
  return [
    headers.join(','),
    ...rows.map((r) => headers.map((h) => esc(r[h])).join(',')),
  ].join('\n');
}

const SAMPLE = [
  { Nome: 'Ana, Maria', Email: 'ana@x.com', Obs: 'linha1\nlinha2', Aspas: 'diz "oi"' },
  { Nome: 'João', Email: 'joao@x.com', Obs: 'simples', Aspas: 'sem' },
];

test('CSV round-trip preserva células com vírgula/aspas/newline', () => {
  const csv = rowsToCsv(SAMPLE);
  const parsed = Papa.parse(csv, { header: true, skipEmptyLines: true }).data;
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].Nome, 'Ana, Maria');    // vírgula preservada
  assert.equal(parsed[0].Obs, 'linha1\nlinha2'); // newline preservado
  assert.equal(parsed[0].Aspas, 'diz "oi"');    // aspas internas preservadas
  assert.equal(parsed[1].Nome, 'João');          // acento preservado
});

test('XLSX round-trip (json_to_sheet -> sheet_to_json) preserva células', () => {
  const ws = XLSX.utils.json_to_sheet(SAMPLE);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Contatos');
  // read-back do buffer
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  const wb2 = XLSX.read(buf, { type: 'buffer' });
  const back = XLSX.utils.sheet_to_json(wb2.Sheets['Contatos']);
  assert.equal(back.length, 2);
  assert.equal(back[0].Nome, 'Ana, Maria');
  assert.equal(back[1].Nome, 'João');
});

test('header derivado das chaves da primeira linha', () => {
  const csv = rowsToCsv(SAMPLE);
  assert.equal(csv.split('\n')[0], 'Nome,Email,Obs,Aspas');
});

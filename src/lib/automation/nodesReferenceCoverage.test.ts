import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { NODE_CATEGORIES } from './nodeTypes';

// Fase 104-06b: coverage test bidirecional entre o catálogo real (nodeTypes.ts) e
// docs/guides/AUTOMATION_NODES_REFERENCE.md. Doc lido relativo ao root do repo
// (vitest roda do root). Regex casa exatamente o formato parseável exigido:
// `### <Label> (\`<subtype>\`)` no início da linha.
const md = readFileSync('docs/guides/AUTOMATION_NODES_REFERENCE.md', 'utf8');
const documented = new Set(
  [...md.matchAll(/^### .+ \(`([a-z0-9_]+)`\)$/gm)].map((m) => m[1])
);
const catalog = new Set(NODE_CATEGORIES.flatMap((c) => c.items.map((i) => i.subtype)));

describe('nodesReferenceCoverage — Fase 104-06b', () => {
  it('todo subtype do catálogo tem seção no doc', () => {
    const missing = [...catalog].filter((s) => !documented.has(s));
    expect(missing, `subtypes sem seção no AUTOMATION_NODES_REFERENCE.md: ${missing.join(', ')}`).toEqual([]);
  });

  it('nenhuma seção documentada é órfã (subtype inexistente no catálogo)', () => {
    const orphans = [...documented].filter((s) => !catalog.has(s));
    expect(orphans, `seções do doc sem subtype correspondente no catálogo: ${orphans.join(', ')}`).toEqual([]);
  });

  it('contagem bate 1:1 (nenhum subtype duplicado no doc)', () => {
    expect(documented.size).toBe(catalog.size);
  });
});

import { describe, it, expect } from 'vitest';
import { AUTOMATION_TEMPLATES } from './index';
import { validateAutomation } from '@/lib/automation/validator';
import { validateImportData } from '@/lib/automation/importExport';
import { buildValidationStub } from '@/lib/automation/importFlow';
import { getNodeByType } from '@/lib/automation/nodeTypes';
import { getDynamicHandleIds } from '@/lib/automation/dynamicHandles';

// Fase 107-04: allowlist EXATA de erros de lint tolerados nos seeds — campos por-org
// (canal/template) preenchidos pelo usuário depois de instalar; a automação nasce inativa.
// Allowlist obsoleta também quebra o teste (cada regex precisa casar ao menos 1 erro).
const ALLOWED_LINT_ERRORS: Record<string, RegExp[]> = {
  'follow-up-pos-template': [
    /campo obrigatório "template_id"/,
    /campo obrigatório "channel_id"/,
  ],
};

describe('AUTOMATION_TEMPLATES', () => {
  it('tem 6 seeds com ids únicos', () => {
    expect(AUTOMATION_TEMPLATES.length).toBe(6);
    const ids = AUTOMATION_TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(6);
  });

  describe.each(AUTOMATION_TEMPLATES.map((t) => [t.id, t] as const))('seed %s', (_id, t) => {
    it('passa no guard estrutural de import', () => {
      expect(validateImportData(t.data).valid).toBe(true);
    });

    it('todo node resolve no catálogo', () => {
      for (const n of t.data.nodes) {
        expect(getNodeByType(n.node_type, n.node_subtype), `subtype "${n.node_subtype}" fora do catálogo`).toBeDefined();
      }
    });

    it('ids de nodes/edges únicos; edges referenciam nodes existentes no seed', () => {
      const nodeIds = t.data.nodes.map((n) => n.id);
      expect(new Set(nodeIds).size).toBe(nodeIds.length);
      const edgeIds = t.data.edges.map((e) => e.id);
      expect(new Set(edgeIds).size).toBe(edgeIds.length);
      for (const e of t.data.edges) {
        expect(nodeIds).toContain(e.source_node_id);
        expect(nodeIds).toContain(e.target_node_id);
      }
    });

    it('handle de toda edge é válido para o nó de origem (convenção do canvas travada)', () => {
      for (const e of t.data.edges) {
        const src = t.data.nodes.find((n) => n.id === e.source_node_id)!;
        const dyn = getDynamicHandleIds(src.node_subtype, (src.config ?? {}) as unknown as Record<string, unknown>);
        const handle = e.source_handle ?? null;
        if (dyn.length > 0) {
          expect(dyn).toContain(handle);
        } else if (src.node_type === 'condition') {
          expect(['true', 'false']).toContain(handle);
        } else {
          // saída única: selectEdgesForBranch descarta handle desconhecido se o nó virar
          // multi-output no futuro (send_template com botões, por exemplo) — 'out' proibido.
          expect(handle).toBeNull();
        }
      }
    });

    it('lint (validateAutomation) sem erros fora da allowlist; warnings estruturais proibidos', () => {
      const { errors, warnings } = validateAutomation(buildValidationStub(t.data), t.data.nodes, t.data.edges);
      const allowed = ALLOWED_LINT_ERRORS[t.id] ?? [];
      const unexpected = errors.filter((err) => !allowed.some((rx) => rx.test(err.message)));
      expect(unexpected).toEqual([]);
      for (const rx of allowed) {
        expect(errors.some((err) => rx.test(err.message)), `allowlist obsoleta: ${rx} não casou nenhum erro`).toBe(true);
      }
      const structural = warnings.filter((w) => /desconectado do fluxo|Ciclo detectado/.test(w.message));
      expect(structural).toEqual([]);
    });
  });
});

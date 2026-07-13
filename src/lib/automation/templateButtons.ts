// Fase 107-02b: botões do send_template derivados do template selecionado (QUICK_REPLY).
// O id btn_* é o source_handle das edges no canvas (contrato no header do dynamicHandles.ts):
// gerado UMA vez e PRESERVADO enquanto o botão do template (index + texto) não mudar, pra
// edges existentes sobreviverem a re-seleção/re-sync do template. genId é injetado (pura).
export interface TemplateButtonConfig { id: string; index: number; text: string }

export function mergeTemplateButtons(
  derived: ReadonlyArray<{ index: number; text: string }>,
  existing: ReadonlyArray<TemplateButtonConfig> | null | undefined,
  genId: () => string
): TemplateButtonConfig[] {
  const prev = Array.isArray(existing) ? existing : [];
  const used = new Set<string>();
  return derived.map((d) => {
    const match = prev.find((p) => p.index === d.index && p.text === d.text && !used.has(p.id));
    if (match) {
      used.add(match.id);
      return { id: match.id, index: d.index, text: d.text };
    }
    return { id: genId(), index: d.index, text: d.text };
  });
}

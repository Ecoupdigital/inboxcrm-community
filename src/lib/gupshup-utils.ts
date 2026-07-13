// Helpers compartilhados de templates Gupshup (fonte única).

/**
 * Conta quantas variáveis posicionais ({{1}}, {{2}}, ...) ÚNICAS um template Gupshup
 * tem, a partir do JSON dos components. Heurística: procura {{N}} no JSON serializado.
 * Usado pelo GupshupTemplatePicker (inbox) e pelo nó send_template (automação, Fase 88).
 */
export function extractParamCount(
  componentsJson: Record<string, unknown> | null | undefined
): number {
  const json = JSON.stringify(componentsJson ?? {});
  const matches = json.match(/\{\{\d+\}\}/g);
  if (!matches) return 0;
  return new Set(matches).size;
}

/**
 * Extrai os botões QUICK_REPLY de um components_json Gupshup, com a POSIÇÃO no array
 * completo de botões (vira o `index` do config e do postback_texts). Formas suportadas
 * (gupshup-templates-sync parseComponents): { components: [...] } Meta-like (component
 * type BUTTONS) e containerMeta com `buttons` no topo. Forma legada sem estrutura de
 * botões (só { body } / { data }) => [] (o caller degrada com aviso honesto).
 */
export function extractQuickReplyButtons(
  componentsJson: Record<string, unknown> | null | undefined
): Array<{ index: number; text: string }> {
  const root = (componentsJson ?? {}) as Record<string, unknown>;
  let buttons: unknown[] = [];
  if (Array.isArray(root.components)) {
    for (const c of root.components) {
      if (c && typeof c === 'object' && String((c as Record<string, unknown>).type || '').toUpperCase() === 'BUTTONS') {
        const b = (c as Record<string, unknown>).buttons;
        if (Array.isArray(b)) buttons = b;
      }
    }
  } else if (Array.isArray(root.buttons)) {
    buttons = root.buttons;
  }
  const out: Array<{ index: number; text: string }> = [];
  buttons.forEach((b, index) => {
    if (!b || typeof b !== 'object') return;
    const rec = b as Record<string, unknown>;
    if (String(rec.type || '').toUpperCase() !== 'QUICK_REPLY') return;
    const text = typeof rec.text === 'string' ? rec.text.trim() : '';
    if (text) out.push({ index, text });
  });
  return out;
}

/**
 * Extrai o TEXTO do corpo do template (onde os {{1}}, {{2}}... aparecem), pra dar
 * contexto ao usuário (preview). Suporta a forma nativa Gupshup ({ data: "..." })
 * e a forma de components da Meta ([{ type:'BODY', text:'...' }] ou { components:[...] }).
 */
export function extractTemplateBody(
  componentsJson: Record<string, unknown> | null | undefined
): string {
  const c = componentsJson as Record<string, unknown> | null | undefined;
  if (!c) return '';
  // Forma nativa Gupshup: o corpo vem em `data`.
  if (typeof c.data === 'string') return c.data;
  // Forma Meta: array de components (direto ou sob `components`).
  const arr = Array.isArray(c)
    ? (c as unknown[])
    : Array.isArray(c.components)
      ? (c.components as unknown[])
      : null;
  if (arr) {
    const body = arr.find(
      (x) => String((x as Record<string, unknown>)?.type ?? '').toUpperCase() === 'BODY'
    ) as Record<string, unknown> | undefined;
    if (body && typeof body.text === 'string') return body.text;
  }
  return '';
}

/**
 * Extrai o texto de exemplo (com valores preenchidos) que o Gupshup guarda em
 * `sampleText`, usado pra sugerir um exemplo por variável.
 */
export function extractTemplateSample(
  componentsJson: Record<string, unknown> | null | undefined
): string {
  const c = componentsJson as Record<string, unknown> | null | undefined;
  if (c && typeof c.sampleText === 'string') return c.sampleText;
  return '';
}

/**
 * Alinha o corpo ({{1}}, {{2}}...) com o texto de exemplo pra devolver o valor de
 * exemplo de CADA variável posicional (ex: {{1}} -> "Sueli", {{2}} -> "Jhordan").
 * Best-effort: se não conseguir alinhar um segmento, para e devolve o que já achou.
 */
export function extractSampleValues(body: string, sample: string): string[] {
  if (!body || !sample) return [];
  // Segmentos literais entre os placeholders. Ex.: "Oi {{1}}! do {{2}} fim"
  // -> ["Oi ", "! do ", " fim"] (N+1 segmentos pra N variáveis).
  const segs = body.split(/\{\{\d+\}\}/);
  if (segs.length < 2) return [];
  const values: string[] = [];
  let cursor = 0;
  for (let i = 0; i < segs.length - 1; i++) {
    const before = segs[i];
    const after = segs[i + 1];
    const startIdx = before ? sample.indexOf(before, cursor) : cursor;
    if (startIdx < 0) return values;
    const valueStart = startIdx + before.length;
    if (after === '') {
      // Última variável: pega o resto do exemplo.
      values.push(sample.slice(valueStart).trim());
      break;
    }
    // Precisa do segmento seguinte pra saber onde a variável termina. Se ele não
    // aparece no exemplo, o alinhamento quebrou: para em vez de sugerir um exemplo
    // enganoso (garra até o fim do texto).
    const idx = sample.indexOf(after, valueStart);
    if (idx < 0) return values;
    values.push(sample.slice(valueStart, idx).trim());
    cursor = idx;
  }
  return values;
}

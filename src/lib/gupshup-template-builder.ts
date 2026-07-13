// Lib pura do builder de template Gupshup (sem JSX, testável em vitest).
// Espelha a arquitetura "lib pura + página fina" do builder do Cloud, mas o contrato
// do Gupshup é bem mais plano: form-urlencoded posicional ({{1}}, {{2}}...), com o
// `example` sendo o CORPO com valores de amostra inline (não arrays estruturados).
// Contrato de destino: edge `gupshup-template-create`.

export type GupshupCategory = 'MARKETING' | 'UTILITY' | 'AUTHENTICATION';
export type GupshupButtonKind = 'quick_reply' | 'url' | 'phone_number';

export interface GupshupBuilderButton {
  kind: GupshupButtonKind;
  text: string;
  url?: string;          // kind=url
  phoneNumber?: string;  // kind=phone_number
}

export interface GupshupBuilderState {
  name: string;                          // elementName (lowercase_underscore)
  language: string;                      // pt_BR
  category: GupshupCategory;
  headerText: string;                    // cabeçalho de TEXTO (opcional; máx 1 variável)
  headerExample: string;                 // exemplo se o header tiver {{1}}
  bodyText: string;                      // corpo com {{1}}, {{2}}...
  bodyExamples: Record<string, string>;  // {{N}} -> valor de exemplo
  footerText: string;                    // rodapé (opcional)
  buttons: GupshupBuilderButton[];
}

export const GUPSHUP_LANGUAGE_OPTIONS: { value: string; label: string }[] = [
  { value: 'pt_BR', label: 'Português (BR)' },
  { value: 'en_US', label: 'Inglês (US)' },
  { value: 'es', label: 'Espanhol' },
  { value: 'es_AR', label: 'Espanhol (AR)' },
];

export const GUPSHUP_CATEGORY_OPTIONS: { value: GupshupCategory; label: string }[] = [
  { value: 'MARKETING', label: 'Marketing' },
  { value: 'UTILITY', label: 'Utilidade' },
  { value: 'AUTHENTICATION', label: 'Autenticação' },
];

export function emptyGupshupBuilderState(): GupshupBuilderState {
  return {
    name: '',
    language: 'pt_BR',
    category: 'UTILITY',
    headerText: '',
    headerExample: '',
    bodyText: '',
    bodyExamples: {},
    footerText: '',
    buttons: [],
  };
}

/** lowercase, espaços/hífen -> underscore, remove o resto, corta em 512. */
export function normalizeTemplateName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 512);
}

export function isValidElementName(name: string): boolean {
  return /^[a-z0-9_]{1,512}$/.test(name);
}

/** Variáveis posicionais únicas do texto, em ordem numérica. Ex: "Oi {{1}} {{2}}" -> ['1','2']. */
export function detectVariables(text: string): string[] {
  const matches = text.match(/\{\{(\d+)\}\}/g) || [];
  const nums = matches.map((m) => m.replace(/[^\d]/g, ''));
  return Array.from(new Set(nums)).sort((a, b) => Number(a) - Number(b));
}

/** Próximo número posicional a inserir (maior existente + 1). */
export function nextVariableNumber(text: string): number {
  const vars = detectVariables(text).map(Number);
  return vars.length ? Math.max(...vars) + 1 : 1;
}

/** Substitui {{N}} pelos valores de exemplo (vazio vira o próprio {{N}} pra não sumir). */
export function interpolateExamples(text: string, examples: Record<string, string>): string {
  return text.replace(/\{\{(\d+)\}\}/g, (_, n: string) => {
    const v = examples[n];
    return v && v.trim() ? v : `{{${n}}}`;
  });
}

export interface GupshupCreatePayload {
  elementName: string;
  languageCode: string;
  category: GupshupCategory;
  templateType: 'TEXT';
  content: string;
  example: string;
  header?: string;
  exampleHeader?: string;
  footer?: string;
  buttons?: Array<Record<string, unknown>>;
  enableSample: true;
  allowTemplateCategoryChange: true;
}

/** Mapeia os botões do builder pro formato JSON que o Gupshup espera. */
export function buildGupshupButtons(
  buttons: GupshupBuilderButton[]
): Array<Record<string, unknown>> {
  return buttons.map((b) => {
    if (b.kind === 'url') return { type: 'URL', text: b.text, url: b.url || '' };
    if (b.kind === 'phone_number') {
      return { type: 'PHONE_NUMBER', text: b.text, phone_number: b.phoneNumber || '' };
    }
    return { type: 'QUICK_REPLY', text: b.text };
  });
}

/** Monta o payload de create a partir do estado do builder (sem channel_id, que o caller injeta). */
export function buildGupshupCreatePayload(state: GupshupBuilderState): GupshupCreatePayload {
  const payload: GupshupCreatePayload = {
    elementName: state.name,
    languageCode: state.language,
    category: state.category,
    templateType: 'TEXT',
    content: state.bodyText,
    example: interpolateExamples(state.bodyText, state.bodyExamples),
    enableSample: true,
    allowTemplateCategoryChange: true,
  };
  const header = state.headerText.trim();
  if (header) {
    payload.header = header;
    // exampleHeader só faz sentido se o header tiver variável.
    payload.exampleHeader = /\{\{\d+\}\}/.test(header)
      ? header.replace(/\{\{\d+\}\}/g, () => state.headerExample || '')
      : header;
  }
  const footer = state.footerText.trim();
  if (footer) payload.footer = footer;
  if (state.buttons.length > 0) payload.buttons = buildGupshupButtons(state.buttons);
  return payload;
}

/** Valida o estado. Devolve lista de erros (vazia = ok). */
export function validateGupshupBuilder(state: GupshupBuilderState): string[] {
  const errors: string[] = [];

  if (!state.name.trim()) errors.push('Dê um nome ao template.');
  else if (!isValidElementName(state.name)) {
    errors.push('Nome inválido: use só letras minúsculas, números e underscore.');
  }

  if (!state.language) errors.push('Escolha o idioma.');

  const body = state.bodyText.trim();
  if (!body) errors.push('Escreva o corpo da mensagem.');
  if (body.length > 1024) errors.push('O corpo passa de 1024 caracteres.');
  if (/\}\}\s*\{\{/.test(body)) errors.push('Duas variáveis coladas: separe com texto.');

  // Variáveis posicionais têm que ser sequenciais começando em 1.
  const vars = detectVariables(body).map(Number);
  vars.forEach((n, i) => {
    if (n !== i + 1) {
      errors.push(`Variáveis fora de ordem: use {{1}}, {{2}}... sequencialmente (achei {{${n}}} na posição ${i + 1}).`);
    }
  });
  // Toda variável do corpo precisa de exemplo.
  detectVariables(body).forEach((n) => {
    if (!state.bodyExamples[n]?.trim()) errors.push(`Preencha o exemplo da variável {{${n}}}.`);
  });

  if (state.headerText.trim().length > 60) errors.push('O cabeçalho passa de 60 caracteres.');
  const headerVars = detectVariables(state.headerText);
  if (headerVars.length > 1) errors.push('O cabeçalho aceita no máximo 1 variável.');
  if (headerVars.length === 1 && !state.headerExample.trim()) {
    errors.push('Preencha o exemplo da variável do cabeçalho.');
  }

  if (state.footerText.trim().length > 60) errors.push('O rodapé passa de 60 caracteres.');

  state.buttons.forEach((b, i) => {
    if (!b.text.trim()) errors.push(`Botão ${i + 1}: falta o texto.`);
    if (b.kind === 'url' && !b.url?.trim()) errors.push(`Botão ${i + 1}: falta a URL.`);
    if (b.kind === 'phone_number' && !b.phoneNumber?.trim()) {
      errors.push(`Botão ${i + 1}: falta o telefone.`);
    }
  });
  if (state.buttons.length > 10) errors.push('Máximo de 10 botões.');

  return errors;
}

/** Parser reverso: components_json (forma nativa Gupshup ou Meta) -> estado do builder, pra duplicar. */
export function parseGupshupTemplate(
  tpl: {
    name: string;
    language: string;
    category: string;
    components_json: Record<string, unknown> | null | undefined;
  }
): GupshupBuilderState {
  const state = emptyGupshupBuilderState();
  state.name = tpl.name;
  state.language = tpl.language || 'pt_BR';
  const cat = (tpl.category || 'UTILITY').toUpperCase();
  state.category = (['MARKETING', 'UTILITY', 'AUTHENTICATION'].includes(cat)
    ? cat
    : 'UTILITY') as GupshupCategory;

  const c = (tpl.components_json || {}) as Record<string, unknown>;
  // Forma nativa Gupshup: { data, sampleText }.
  if (typeof c.data === 'string') {
    state.bodyText = c.data;
  } else if (typeof (c as { body?: unknown }).body === 'string') {
    state.bodyText = (c as { body: string }).body;
  } else if (Array.isArray((c as { components?: unknown }).components)) {
    const comps = (c as { components: Array<Record<string, unknown>> }).components;
    const body = comps.find((x) => String(x.type).toUpperCase() === 'BODY');
    if (body && typeof body.text === 'string') state.bodyText = body.text;
    const footer = comps.find((x) => String(x.type).toUpperCase() === 'FOOTER');
    if (footer && typeof footer.text === 'string') state.footerText = footer.text;
  }
  return state;
}

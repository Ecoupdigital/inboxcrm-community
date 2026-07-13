/**
 * ESPELHO DENO de src/lib/wacl-template-send.ts (Fase 99-01). TS puro, ZERO
 * imports (Deno/browser compatível) — mantido em sincronia manualmente; o
 * teste de paridade (src/lib/wacl-template-send.parity.test.ts) falha se os
 * dois módulos divergirem em qualquer output.
 */

/**
 * Parse dos `components` de um template WhatsApp Cloud (shape do GET da Meta,
 * UPPERCASE) e montagem do payload de envio (`template.components` do
 * `whatsapp-cloud-send`). Ver .plano/fases/96-templates-canal-oficial/96-03-PLAN.md
 * e research/f96-create-api.md §4 (payloads verbatim).
 *
 * Tipos estruturais PRÓPRIOS: não depende dos tipos do hook `useWhatsAppCloudTemplates`
 * (96-02 roda em paralelo). O picker converte com `as unknown as TemplateComponent[]`.
 */

export interface TemplateComponent {
  type: string; // HEADER | BODY | FOOTER | BUTTONS | CAROUSEL (qualquer caixa)
  format?: string; // TEXT | IMAGE | VIDEO | DOCUMENT | LOCATION
  text?: string;
  buttons?: Array<{ type: string; text?: string; url?: string; phone_number?: string; example?: unknown }>;
  cards?: Array<{ components: TemplateComponent[] }>;
  example?: Record<string, unknown>;
}

export interface ButtonParamSpec {
  index: number; // posição no array buttons do template (zero-based, vira o index do envio)
  subType: 'url' | 'quick_reply' | 'copy_code';
  label: string; // texto do botão p/ UI
  urlTemplate?: string; // url com {{1}} (subType url dinâmica)
}

export interface CardParamSpec {
  cardIndex: number;
  headerFormat: 'IMAGE' | 'VIDEO';
  buttons: ButtonParamSpec[];
}

export interface SendParamsSpec {
  parameterFormat: 'POSITIONAL' | 'NAMED'; // derivado: alguma var de body não-numérica → NAMED
  isAuth: boolean; // category AUTHENTICATION: 1 código no body + botão OTP
  headerTextVar: string | null; // nome/número da var do header TEXT (máx 1)
  headerMediaFormat: 'IMAGE' | 'VIDEO' | 'DOCUMENT' | null;
  bodyVars: string[]; // ordem de aparição no texto
  bodyText: string; // p/ preview
  footerText: string | null;
  buttons: ButtonParamSpec[]; // SÓ botões que exigem parâmetro no envio
  allButtons: Array<{ type: string; text: string }>; // todos, p/ preview
  cards: CardParamSpec[]; // vazio se não é carousel
}

export interface SendParamValues {
  headerText?: string;
  headerMedia?: { mode: 'link' | 'id'; value: string; filename?: string };
  body: Record<string, string>;
  buttons: Record<number, string>; // index → sufixo url | payload | cupom
  cards: Record<number, { media: { mode: 'link' | 'id'; value: string }; buttons: Record<number, string> }>;
  authCode?: string;
}

const VAR_RE = /\{\{(\d+|[a-z][a-z0-9_]*)\}\}/gi;

function extractVars(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  let m: RegExpExecArray | null;
  VAR_RE.lastIndex = 0;
  while ((m = VAR_RE.exec(text)) !== null) {
    const name = m[1];
    if (!seen.has(name)) {
      seen.add(name);
      out.push(name);
    }
  }
  return out;
}

function parseButtons(rawButtons: NonNullable<TemplateComponent['buttons']>): {
  specs: ButtonParamSpec[];
  all: Array<{ type: string; text: string }>;
} {
  const specs: ButtonParamSpec[] = [];
  const all: Array<{ type: string; text: string }> = [];
  rawButtons.forEach((b, index) => {
    const btnType = (b.type || '').toUpperCase();
    const label = b.text || '';
    all.push({ type: btnType, text: label });
    if (btnType === 'URL' && b.url && b.url.includes('{{')) {
      specs.push({ index, subType: 'url', label, urlTemplate: b.url });
    } else if (btnType === 'QUICK_REPLY') {
      specs.push({ index, subType: 'quick_reply', label });
    } else if (btnType === 'COPY_CODE') {
      specs.push({ index, subType: 'copy_code', label });
    }
    // PHONE_NUMBER e URL fixa (sem {{) não têm parâmetro de envio.
  });
  return { specs, all };
}

export function parseTemplateParams(category: string, components: TemplateComponent[]): SendParamsSpec {
  const isAuth = (category || '').toUpperCase() === 'AUTHENTICATION';

  if (isAuth) {
    return {
      parameterFormat: 'POSITIONAL',
      isAuth: true,
      headerTextVar: null,
      headerMediaFormat: null,
      bodyVars: ['1'],
      bodyText: '',
      footerText: null,
      buttons: [{ index: 0, subType: 'url', label: 'Código de verificação' }],
      allButtons: [],
      cards: [],
    };
  }

  let headerTextVar: string | null = null;
  let headerMediaFormat: 'IMAGE' | 'VIDEO' | 'DOCUMENT' | null = null;
  let bodyVars: string[] = [];
  let bodyText = '';
  let footerText: string | null = null;
  const buttons: ButtonParamSpec[] = [];
  const allButtons: Array<{ type: string; text: string }> = [];
  const cards: CardParamSpec[] = [];

  for (const c of components || []) {
    const type = (c.type || '').toUpperCase();
    const format = (c.format || '').toUpperCase();

    if (type === 'HEADER') {
      if (format === 'TEXT') {
        const vars = extractVars(c.text || '');
        headerTextVar = vars[0] ?? null;
      } else if (format === 'IMAGE' || format === 'VIDEO' || format === 'DOCUMENT') {
        headerMediaFormat = format;
      }
    } else if (type === 'BODY') {
      bodyText = c.text || '';
      bodyVars = extractVars(bodyText);
    } else if (type === 'FOOTER') {
      footerText = c.text || null;
    } else if (type === 'BUTTONS') {
      const parsed = parseButtons(c.buttons || []);
      buttons.push(...parsed.specs);
      allButtons.push(...parsed.all);
    } else if (type === 'CAROUSEL') {
      (c.cards || []).forEach((card, cardIndex) => {
        let cardHeaderFormat: 'IMAGE' | 'VIDEO' = 'IMAGE';
        const cardButtons: ButtonParamSpec[] = [];
        for (const cc of card.components || []) {
          const ccType = (cc.type || '').toUpperCase();
          const ccFormat = (cc.format || '').toUpperCase();
          if (ccType === 'HEADER' && (ccFormat === 'IMAGE' || ccFormat === 'VIDEO')) {
            cardHeaderFormat = ccFormat;
          } else if (ccType === 'BUTTONS') {
            const parsedCard = parseButtons(cc.buttons || []);
            cardButtons.push(...parsedCard.specs);
          }
          // Body de card com variáveis está fora desta fase (builder 96-02 não cria).
        }
        cards.push({ cardIndex, headerFormat: cardHeaderFormat, buttons: cardButtons });
      });
    }
  }

  const parameterFormat: 'POSITIONAL' | 'NAMED' = bodyVars.some(v => !/^\d+$/.test(v)) ? 'NAMED' : 'POSITIONAL';

  return {
    parameterFormat,
    isAuth: false,
    headerTextVar,
    headerMediaFormat,
    bodyVars,
    bodyText,
    footerText,
    buttons,
    allButtons,
    cards,
  };
}

function buildButtonComponent(btn: ButtonParamSpec, value: string): Record<string, unknown> {
  let parameters: Array<Record<string, unknown>>;
  if (btn.subType === 'url') {
    parameters = [{ type: 'text', text: value }];
  } else if (btn.subType === 'quick_reply') {
    parameters = [{ type: 'payload', payload: value || btn.label }];
  } else {
    parameters = [{ type: 'coupon_code', coupon_code: value }];
  }
  return { type: 'button', sub_type: btn.subType, index: String(btn.index), parameters };
}

export function buildSendComponents(spec: SendParamsSpec, values: SendParamValues): Array<Record<string, unknown>> {
  if (spec.isAuth) {
    const code = values.authCode || '';
    return [
      { type: 'body', parameters: [{ type: 'text', text: code }] },
      { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] },
    ];
  }

  const components: Array<Record<string, unknown>> = [];

  if (spec.headerTextVar) {
    const param: Record<string, unknown> = { type: 'text', text: values.headerText || '' };
    if (spec.parameterFormat === 'NAMED') param.parameter_name = spec.headerTextVar;
    components.push({ type: 'header', parameters: [param] });
  } else if (spec.headerMediaFormat && values.headerMedia) {
    const mediaKey = spec.headerMediaFormat.toLowerCase();
    const mediaObj: Record<string, unknown> = values.headerMedia.mode === 'id'
      ? { id: values.headerMedia.value }
      : { link: values.headerMedia.value };
    if (mediaKey === 'document' && values.headerMedia.filename) {
      mediaObj.filename = values.headerMedia.filename;
    }
    components.push({ type: 'header', parameters: [{ type: mediaKey, [mediaKey]: mediaObj }] });
  }

  if (spec.bodyVars.length > 0) {
    const parameters = spec.bodyVars.map(name => {
      const param: Record<string, unknown> = { type: 'text', text: values.body[name] || '' };
      if (spec.parameterFormat === 'NAMED') param.parameter_name = name;
      return param;
    });
    components.push({ type: 'body', parameters });
  }

  for (const btn of spec.buttons) {
    components.push(buildButtonComponent(btn, values.buttons[btn.index] || ''));
  }

  if (spec.cards.length > 0) {
    const cards = spec.cards.map(card => {
      const cardValues = values.cards[card.cardIndex];
      const cardComponents: Array<Record<string, unknown>> = [];
      const mediaKey = card.headerFormat.toLowerCase();
      if (cardValues?.media) {
        const mediaObj = cardValues.media.mode === 'id'
          ? { id: cardValues.media.value }
          : { link: cardValues.media.value };
        cardComponents.push({ type: 'header', parameters: [{ type: mediaKey, [mediaKey]: mediaObj }] });
      }
      for (const btn of card.buttons) {
        cardComponents.push(buildButtonComponent(btn, cardValues?.buttons?.[btn.index] || ''));
      }
      return { card_index: card.cardIndex, components: cardComponents };
    });
    components.push({ type: 'carousel', cards });
  }

  return components;
}

export function missingParams(spec: SendParamsSpec, values: SendParamValues): string[] {
  const missing: string[] = [];

  if (spec.isAuth) {
    const code = values.authCode || '';
    if (code.length < 1 || code.length > 15) {
      missing.push('Código de verificação');
    }
    return missing;
  }

  if (spec.headerTextVar && !values.headerText) {
    missing.push(`Cabeçalho {{${spec.headerTextVar}}}`);
  }
  if (spec.headerMediaFormat && !values.headerMedia?.value) {
    missing.push('Mídia do cabeçalho');
  }
  for (const name of spec.bodyVars) {
    if (!values.body[name]) {
      missing.push(`Corpo {{${name}}}`);
    }
  }
  for (const btn of spec.buttons) {
    const value = values.buttons[btn.index];
    if (btn.subType === 'url' && !value) {
      missing.push(`Sufixo da URL: ${btn.label}`);
    } else if (btn.subType === 'copy_code' && !value) {
      missing.push(`Cupom: ${btn.label}`);
    }
    // quick_reply tem default (label) — não bloqueia.
  }
  for (const card of spec.cards) {
    const cardValues = values.cards[card.cardIndex];
    if (!cardValues?.media?.value) {
      missing.push(`Mídia do card ${card.cardIndex + 1}`);
    }
    for (const btn of card.buttons) {
      const value = cardValues?.buttons?.[btn.index];
      if (btn.subType === 'url' && !value) {
        missing.push(`Sufixo da URL (card ${card.cardIndex + 1}): ${btn.label}`);
      } else if (btn.subType === 'copy_code' && !value) {
        missing.push(`Cupom (card ${card.cardIndex + 1}): ${btn.label}`);
      }
    }
  }

  return missing;
}

// ===== Fase 99: mapeamento de campanha (contato → parâmetro do template) =====

/** Origem de um valor de parâmetro: fixo (mesma string p/ todos os contatos) ou
 *  campo do contato (resolvido por destinatário no enqueue da campanha). */
export interface MappingValue {
  kind: 'fixed' | 'contact_field' | 'template';
  value?: string; // usado quando kind === 'fixed' (texto fixo) ou kind === 'template' (expressão {{...}})
  field?: string; // usado quando kind === 'contact_field': 'name' | 'phone' | 'email' | 'attributes_json.<chave>'
}

/** Config de mapeamento de uma campanha oficial (persistido em
 *  campaigns_crmecoup.template_config.mapping, Fase 99 D2). Sem cards/authCode:
 *  carrossel e AUTHENTICATION não são suportados em campanhas (fast-follow). */
export interface TemplateMapping {
  headerText?: MappingValue;
  headerMedia?: { mode: 'link'; value: string } | null; // Fase 99 D8: só link fixo, sem upload por campanha
  body: Record<string, MappingValue>;
  buttons: Record<number, MappingValue>;
}

/** Resolve `field` contra o `contact_data` de get_campaign_contacts (shape
 *  `{name, phone, email, attributes}`) — mesmo dual-key de `resolvePlaceholder`
 *  em campaigns-process/index.ts (attributes vs attributes_json). */
function resolveContactField(field: string, contactData: Record<string, unknown>): string {
  if (field === 'name' || field === 'phone' || field === 'email') {
    const v = contactData[field];
    return v != null ? String(v) : '';
  }
  const prefix = 'attributes_json.';
  if (field.startsWith(prefix)) {
    const key = field.slice(prefix.length);
    const attrs = (contactData['attributes'] ?? contactData['attributes_json']) as Record<string, unknown> | undefined;
    const v = attrs?.[key];
    return v != null ? String(v) : '';
  }
  return '';
}

function resolveMappingValue(
  mv: MappingValue | undefined,
  contactData: Record<string, unknown>,
  interpolate?: (s: string) => string,
): string {
  if (!mv) return '';
  if (mv.kind === 'fixed') return mv.value || '';
  // kind 'template': expressão {{...}} resolvida contra o contexto (usado na automação).
  // Sem interpolador (ex: campanha) retorna o valor cru — campanhas nunca usam este kind.
  if (mv.kind === 'template') return interpolate ? interpolate(mv.value || '') : (mv.value || '');
  return resolveContactField(mv.field || '', contactData);
}

/** Converte `mapping` (fixo ou campo do contato) num SendParamValues resolvido
 *  PARA UM CONTATO ESPECÍFICO (chamado por contato no enqueue da campanha, ou
 *  no preview do frontend). Cards sempre vazios (sem carrossel em campanha). */
export function resolveMappingToParamValues(
  spec: SendParamsSpec,
  mapping: TemplateMapping,
  contactData: Record<string, unknown>,
  opts?: { interpolate?: (s: string) => string },
): SendParamValues {
  const interpolate = opts?.interpolate;
  const values: SendParamValues = { body: {}, buttons: {}, cards: {} };
  if (spec.isAuth) return values; // AUTH não suportado em campanha (validateMappingCompleteness rejeita antes)

  if (spec.headerTextVar) {
    values.headerText = resolveMappingValue(mapping.headerText, contactData, interpolate);
  }
  if (spec.headerMediaFormat && mapping.headerMedia?.value) {
    const raw = mapping.headerMedia.value;
    values.headerMedia = { mode: 'link', value: interpolate ? interpolate(raw) : raw };
  }
  for (const name of spec.bodyVars) {
    values.body[name] = resolveMappingValue(mapping.body[name], contactData, interpolate);
  }
  for (const btn of spec.buttons) {
    values.buttons[btn.index] = resolveMappingValue(mapping.buttons[btn.index], contactData, interpolate);
  }
  return values;
}

/** Um slot está "completo" se o mapeamento resolve pra um valor não-vazio
 *  independente do contato: fixo com texto, ou campo do contato nomeado. O valor
 *  por contato ainda pode faltar em runtime (validado por contato no enqueue via
 *  missingParams); aqui validamos só a FORMA do mapping. */
function isMappingComplete(mv: MappingValue | undefined): boolean {
  if (!mv) return false;
  if (mv.kind === 'fixed' || mv.kind === 'template') return !!(mv.value && mv.value.trim());
  return !!(mv.field && mv.field.trim());
}

/** Valida que o MAPEAMENTO (não os valores por contato) cobre todos os slots
 *  obrigatórios do template — 1x na configuração/validação da campanha (não por
 *  contato). Rejeita AUTHENTICATION e CAROUSEL (fora de escopo, Fase 99 D8). */
export function validateMappingCompleteness(spec: SendParamsSpec, mapping: TemplateMapping): string[] {
  const errors: string[] = [];
  if (spec.isAuth) {
    errors.push('Templates de autenticação não são suportados em campanhas');
    return errors;
  }
  if (spec.cards.length > 0) {
    errors.push('Templates com carrossel não são suportados em campanhas ainda');
    return errors;
  }
  if (spec.headerTextVar && !isMappingComplete(mapping.headerText)) {
    errors.push(`Cabeçalho {{${spec.headerTextVar}}} sem mapeamento`);
  }
  if (spec.headerMediaFormat && !mapping.headerMedia?.value) {
    errors.push('Mídia do cabeçalho sem URL configurada');
  }
  for (const name of spec.bodyVars) {
    if (!isMappingComplete(mapping.body[name])) errors.push(`Corpo {{${name}}} sem mapeamento`);
  }
  for (const btn of spec.buttons) {
    // quick_reply tem default (o próprio label) — alinhado com missingParams, não exige mapeamento
    if (btn.subType === 'quick_reply') continue;
    if (!isMappingComplete(mapping.buttons[btn.index])) errors.push(`Botão "${btn.label}" sem mapeamento`);
  }
  return errors;
}

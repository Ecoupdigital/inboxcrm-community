/* eslint-disable @typescript-eslint/no-explicit-any -- shape Graph API é livre (components[] heterogêneo); ver convencao do projeto */
// Fase 96-02: lib pura (sem JSX, testável em vitest) do builder de templates do canal oficial.
// Espelha as regras server de _shared/wacl-templates.ts (96-01) + monta o payload Graph exato.

export type BuilderCategory = 'MARKETING' | 'UTILITY' | 'AUTHENTICATION';
export type HeaderKind = 'none' | 'text' | 'image' | 'video' | 'document';

export interface BuilderButton {
  kind: 'quick_reply' | 'url' | 'phone_number' | 'copy_code';
  text: string; // rótulo (<=25); vazio em copy_code
  url?: string; // kind url (pode terminar com {{1}})
  urlExample?: string; // obrigatório quando url tem {{1}}
  phoneNumber?: string; // <=20
  copyCodeExample?: string; // 1..15 chars
}

export interface BuilderCard {
  headerFormat: 'IMAGE' | 'VIDEO';
  file: File | null; // upload no submit (purpose example)
  bodyText: string; // <=160, SEM variáveis nesta fase
  buttons: BuilderButton[]; // <=2
}

export interface BuilderState {
  name: string;
  language: string; // default 'pt_BR'
  category: BuilderCategory;
  parameterFormat: 'POSITIONAL' | 'NAMED';
  headerKind: HeaderKind;
  headerText: string; // <=60, <=1 variável
  headerFile: File | null;
  headerExamples: Record<string, string>;
  bodyText: string;
  bodyExamples: Record<string, string>; // chave = '1','2'... ou nome named
  footerText: string;
  buttons: BuilderButton[];
  carousel: BuilderCard[] | null; // null = sem carousel
  ttlSeconds: number | null;
  auth: {
    addSecurityRecommendation: boolean;
    codeExpirationMinutes: number | null; // 1..90
    otpType: 'copy_code' | 'one_tap' | 'zero_tap';
    buttonText: string; // default 'Copiar código'
    autofillText: string; // default 'Preencher automaticamente'
    supportedApps: Array<{ packageName: string; signatureHash: string }>;
    // Rule 2 (deviation): campo extra não listado no contrato original — necessário
    // pra validar o checkbox obrigatório "Aceito os termos do zero-tap" (task 4/UI) e
    // pro corpo OTP zero_tap exigir zero_tap_terms_accepted:true (f96-create-api.md §2).
    zeroTapTermsAccepted: boolean;
  };
}

export function emptyBuilderState(): BuilderState {
  return {
    name: '',
    language: 'pt_BR',
    category: 'MARKETING',
    parameterFormat: 'POSITIONAL',
    headerKind: 'none',
    headerText: '',
    headerFile: null,
    headerExamples: {},
    bodyText: '',
    bodyExamples: {},
    footerText: '',
    buttons: [],
    carousel: null,
    ttlSeconds: null,
    auth: {
      addSecurityRecommendation: false,
      codeExpirationMinutes: null,
      otpType: 'copy_code',
      buttonText: 'Copiar código',
      autofillText: 'Preencher automaticamente',
      supportedApps: [],
      zeroTapTermsAccepted: false,
    },
  };
}

export function normalizeTemplateName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 512);
}

export function detectVariables(text: string): string[] {
  const re = /\{\{(\d+|[a-z][a-z0-9_]*)\}\}/g;
  const seen = new Set<string>();
  const result: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (!seen.has(m[1])) {
      seen.add(m[1]);
      result.push(m[1]);
    }
  }
  return result;
}

function validateButtonsList(
  buttons: BuilderButton[],
  errors: string[],
  opts: { max: number; checkGrouping: boolean; label: string },
) {
  if (buttons.length > opts.max) {
    errors.push(`${opts.label}: no máximo ${opts.max} botões`);
  }
  const counts = { quick_reply: 0, url: 0, phone_number: 0, copy_code: 0 };
  buttons.forEach((b) => { counts[b.kind]++; });
  if (counts.quick_reply > 10) errors.push('Máximo de 10 botões de resposta rápida');
  if (counts.url > 2) errors.push('Máximo de 2 botões de URL');
  if (counts.phone_number > 1) errors.push('Máximo de 1 botão de telefone');
  if (counts.copy_code > 1) errors.push('Máximo de 1 botão de copiar código');

  buttons.forEach((b, i) => {
    const n = i + 1;
    if (b.kind === 'quick_reply' || b.kind === 'url' || b.kind === 'phone_number') {
      if (!b.text.trim()) errors.push(`${opts.label} botão ${n}: rótulo é obrigatório`);
      else if (b.text.length > 25) errors.push(`${opts.label} botão ${n}: rótulo deve ter até 25 caracteres`);
    }
    if (b.kind === 'url') {
      if (!b.url?.trim()) {
        errors.push(`${opts.label} botão ${n}: URL é obrigatória`);
      } else {
        if (b.url.length > 2000) errors.push(`${opts.label} botão ${n}: URL deve ter até 2000 caracteres`);
        if (b.url.includes('{{')) {
          const vars = detectVariables(b.url);
          const endsWithVar = /\{\{(\d+|[a-z][a-z0-9_]*)\}\}$/.test(b.url.trim());
          if (vars.length !== 1 || !endsWithVar) {
            errors.push('Variável de URL deve ser única e ficar no final da URL');
          } else if (!b.urlExample?.trim()) {
            errors.push(`${opts.label} botão ${n}: informe a URL completa de exemplo`);
          }
        }
      }
    } else if (b.kind === 'phone_number') {
      if (!b.phoneNumber?.trim()) errors.push(`${opts.label} botão ${n}: telefone é obrigatório`);
      else if (b.phoneNumber.length > 20) errors.push(`${opts.label} botão ${n}: telefone deve ter até 20 caracteres`);
    } else if (b.kind === 'copy_code') {
      const code = b.copyCodeExample ?? '';
      if (!code.trim() || code.length > 15) {
        errors.push(`${opts.label} botão ${n}: código de exemplo deve ter entre 1 e 15 caracteres`);
      }
    }
  });

  if (opts.checkGrouping) {
    // Espelha o server (_shared/wacl-templates.ts): QUICK_REPLYs formam UM grupo contíguo que
    // precisa ficar no INÍCIO ou no FIM da lista. "URL,QR,URL" (QR ensanduichado) é inválido
    // mesmo sendo contíguo, assim como "QR,URL,QR" (grupo quebrado) — ambos rejeitados pela Meta.
    const qrIndexes = buttons.map((b, i) => (b.kind === 'quick_reply' ? i : -1)).filter((i) => i >= 0);
    if (qrIndexes.length > 0) {
      const first = qrIndexes[0];
      const last = qrIndexes[qrIndexes.length - 1];
      const contiguous = last - first + 1 === qrIndexes.length;
      const atEdge = first === 0 || last === buttons.length - 1;
      if (!contiguous || !atEdge) {
        errors.push('Botões de resposta rápida devem ficar agrupados no início ou no fim (sem outros tipos no meio)');
      }
    }
  }
}

function validateHeader(state: BuilderState, errors: string[]) {
  if (state.headerKind === 'none') return;
  if (state.headerKind === 'text') {
    if (!state.headerText.trim()) {
      errors.push('Texto do cabeçalho é obrigatório');
      return;
    }
    if (state.headerText.length > 60) errors.push('Cabeçalho de texto deve ter até 60 caracteres');
    const vars = detectVariables(state.headerText);
    if (vars.length > 1) errors.push('Cabeçalho aceita no máximo 1 variável');
    for (const v of vars) {
      if (!state.headerExamples[v]?.trim()) {
        errors.push(`Informe um exemplo para a variável {{${v}}} do cabeçalho`);
      }
    }
  } else if (!state.headerFile) {
    errors.push('Selecione o arquivo de exemplo do cabeçalho');
  }
}

function validateBody(state: BuilderState, errors: string[]) {
  const text = state.bodyText;
  if (!text.trim()) {
    errors.push('Corpo da mensagem é obrigatório');
    return;
  }
  if (text.length > 1024) errors.push('Corpo deve ter até 1024 caracteres');
  if (/\}\}\s*\{\{/.test(text)) {
    errors.push('Variáveis adjacentes sem texto entre elas são rejeitadas pela Meta');
  }
  const vars = detectVariables(text);
  if (state.parameterFormat === 'POSITIONAL') {
    const nums: number[] = [];
    for (const v of vars) {
      if (!/^\d+$/.test(v)) {
        errors.push(`Formato de parâmetro é posicional; use variáveis numéricas como {{1}} em vez de {{${v}}}`);
      } else {
        nums.push(parseInt(v, 10));
      }
    }
    const sorted = [...nums].sort((a, b) => a - b);
    const isSequential = sorted.every((n, i) => n === i + 1);
    if (nums.length > 0 && !isSequential) {
      errors.push('Variáveis posicionais devem ser sequenciais (1, 2, 3, ...) sem pular números');
    }
  } else {
    for (const v of vars) {
      if (!/^[a-z][a-z0-9_]*$/.test(v)) {
        errors.push(`Formato de parâmetro é nomeado; use variáveis como {{nome_da_variavel}} em vez de {{${v}}}`);
      }
    }
  }
  for (const v of vars) {
    if (!state.bodyExamples[v]?.trim()) {
      errors.push(`Informe um exemplo para a variável {{${v}}} do corpo`);
    }
  }
}

function validateFooter(state: BuilderState, errors: string[]) {
  if (state.footerText && state.footerText.length > 60) {
    errors.push('Rodapé deve ter até 60 caracteres');
  }
}

function validateAuth(state: BuilderState, errors: string[]) {
  const auth = state.auth;
  if (auth.codeExpirationMinutes !== null) {
    if (!Number.isInteger(auth.codeExpirationMinutes) || auth.codeExpirationMinutes < 1 || auth.codeExpirationMinutes > 90) {
      errors.push('Expiração do código deve ser um número inteiro entre 1 e 90 minutos');
    }
  }
  if (!auth.buttonText.trim() || auth.buttonText.length > 25) {
    errors.push('Texto do botão deve ter entre 1 e 25 caracteres');
  }
  if (auth.otpType === 'one_tap' || auth.otpType === 'zero_tap') {
    if (!auth.autofillText.trim() || auth.autofillText.length > 25) {
      errors.push('Texto de preenchimento automático deve ter entre 1 e 25 caracteres');
    }
    if (auth.supportedApps.length < 1 || auth.supportedApps.length > 5) {
      errors.push('Informe de 1 a 5 apps suportados');
    }
    auth.supportedApps.forEach((app, i) => {
      if (!app.packageName.trim() || app.packageName.length > 224) {
        errors.push(`App ${i + 1}: nome do pacote deve ter até 224 caracteres`);
      }
      if (app.signatureHash.length !== 11) {
        errors.push(`App ${i + 1}: hash de assinatura deve ter exatamente 11 caracteres`);
      }
    });
    if (auth.otpType === 'zero_tap' && !auth.zeroTapTermsAccepted) {
      errors.push('Aceite os termos do zero-tap para continuar');
    }
  }
}

function validateCarousel(cards: BuilderCard[], errors: string[]) {
  if (cards.length < 2 || cards.length > 10) {
    errors.push('Carrossel deve ter entre 2 e 10 cards');
  }
  const bodyPresence: boolean[] = [];
  const buttonSignatures: string[] = [];
  cards.forEach((card, i) => {
    if (!card.file) errors.push(`Selecione a mídia do card ${i + 1}`);
    if (card.bodyText.length > 160) errors.push(`Corpo do card ${i + 1} deve ter até 160 caracteres`);
    validateButtonsList(card.buttons, errors, { max: 2, checkGrouping: false, label: `Card ${i + 1}` });
    bodyPresence.push(!!card.bodyText.trim());
    buttonSignatures.push(card.buttons.map((b) => b.kind).join(','));
  });
  if (cards.length >= 2) {
    const allSameBody = bodyPresence.every((v) => v === bodyPresence[0]);
    const allSameButtons = buttonSignatures.every((v) => v === buttonSignatures[0]);
    if (!allSameBody || !allSameButtons) {
      errors.push('Todos os cards do carrossel devem ter os mesmos componentes');
    }
  }
}

export function validateBuilder(state: BuilderState): string[] {
  const errors: string[] = [];

  if (!/^[a-z0-9_]{1,512}$/.test(state.name)) {
    errors.push('Nome deve ter só letras minúsculas, dígitos e underscore (até 512 caracteres)');
  }
  if (!state.language || !/^[a-z]{2,3}(_[A-Z]{2})?$/.test(state.language)) {
    errors.push('Idioma é obrigatório');
  }
  if (state.ttlSeconds !== null && (!Number.isInteger(state.ttlSeconds) || state.ttlSeconds < 30)) {
    errors.push('TTL deve ser um número inteiro (segundos), no mínimo 30');
  }

  // AUTHENTICATION valida só o bloco auth (header/body/footer/botões livres não existem nesse modo).
  if (state.category === 'AUTHENTICATION') {
    validateAuth(state, errors);
    return errors;
  }

  // Carousel substitui header/footer/botões top-level (mesma regra do server).
  if (state.carousel !== null) {
    if (state.category !== 'MARKETING') {
      errors.push('Carrossel só é permitido em templates MARKETING');
    }
    validateBody(state, errors);
    validateCarousel(state.carousel, errors);
    return errors;
  }

  validateHeader(state, errors);
  validateBody(state, errors);
  validateFooter(state, errors);
  validateButtonsList(state.buttons, errors, { max: 10, checkGrouping: true, label: 'Botões' });

  return errors;
}

function buildHeaderComponent(state: BuilderState, headerHandle?: string): Record<string, unknown> | null {
  if (state.headerKind === 'none') return null;
  if (state.headerKind === 'text') {
    const vars = detectVariables(state.headerText);
    const component: Record<string, unknown> = { type: 'HEADER', format: 'TEXT', text: state.headerText };
    if (vars.length > 0) {
      if (state.parameterFormat === 'NAMED') {
        component.example = {
          header_text_named_params: vars.map((v) => ({ param_name: v, example: state.headerExamples[v] })),
        };
      } else {
        component.example = { header_text: [state.headerExamples[vars[0]]] };
      }
    }
    return component;
  }
  return {
    type: 'HEADER',
    format: state.headerKind.toUpperCase(),
    example: { header_handle: [headerHandle ?? ''] },
  };
}

function buildBodyComponent(state: BuilderState): Record<string, unknown> {
  const vars = detectVariables(state.bodyText);
  const component: Record<string, unknown> = { type: 'BODY', text: state.bodyText };
  if (vars.length > 0) {
    if (state.parameterFormat === 'NAMED') {
      component.example = {
        body_text_named_params: vars.map((v) => ({ param_name: v, example: state.bodyExamples[v] })),
      };
    } else {
      const ordered = [...vars].sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
      component.example = { body_text: [ordered.map((v) => state.bodyExamples[v])] };
    }
  }
  return component;
}

function buildButtonPayload(b: BuilderButton): Record<string, unknown> {
  switch (b.kind) {
    case 'quick_reply':
      return { type: 'QUICK_REPLY', text: b.text };
    case 'url': {
      const payload: Record<string, unknown> = { type: 'URL', text: b.text, url: b.url };
      if (b.url?.includes('{{') && b.urlExample) payload.example = [b.urlExample];
      return payload;
    }
    case 'phone_number':
      return { type: 'PHONE_NUMBER', text: b.text, phone_number: b.phoneNumber };
    case 'copy_code':
      return { type: 'COPY_CODE', example: b.copyCodeExample };
    default:
      throw new Error('Tipo de botão desconhecido');
  }
}

function buildAuthButtonsComponent(state: BuilderState): Record<string, unknown> {
  const auth = state.auth;
  const otpButton: Record<string, unknown> = { type: 'OTP', otp_type: auth.otpType, text: auth.buttonText };
  if (auth.otpType === 'one_tap' || auth.otpType === 'zero_tap') {
    otpButton.autofill_text = auth.autofillText;
    otpButton.supported_apps = auth.supportedApps.map((a) => ({
      package_name: a.packageName,
      signature_hash: a.signatureHash,
    }));
  }
  if (auth.otpType === 'zero_tap') otpButton.zero_tap_terms_accepted = true;
  return { type: 'BUTTONS', buttons: [otpButton] };
}

function buildCarouselComponent(cards: BuilderCard[], cardHandles: string[]): Record<string, unknown> {
  return {
    type: 'CAROUSEL',
    cards: cards.map((card, i) => {
      const components: unknown[] = [
        { type: 'HEADER', format: card.headerFormat, example: { header_handle: [cardHandles[i] ?? ''] } },
      ];
      if (card.bodyText.trim()) components.push({ type: 'BODY', text: card.bodyText });
      if (card.buttons.length > 0) components.push({ type: 'BUTTONS', buttons: card.buttons.map(buildButtonPayload) });
      return { components };
    }),
  };
}

export function buildCreatePayload(
  state: BuilderState,
  uploads: { headerHandle?: string; cardHandles: string[] },
): {
  name: string;
  language: string;
  category: string;
  parameter_format?: string;
  message_send_ttl_seconds?: number;
  components: unknown[];
} {
  const components: unknown[] = [];

  if (state.category === 'AUTHENTICATION') {
    components.push({ type: 'BODY', add_security_recommendation: state.auth.addSecurityRecommendation });
    if (state.auth.codeExpirationMinutes !== null) {
      components.push({ type: 'FOOTER', code_expiration_minutes: state.auth.codeExpirationMinutes });
    }
    components.push(buildAuthButtonsComponent(state));
  } else if (state.carousel !== null) {
    components.push(buildBodyComponent(state));
    components.push(buildCarouselComponent(state.carousel, uploads.cardHandles));
  } else {
    const header = buildHeaderComponent(state, uploads.headerHandle);
    if (header) components.push(header);
    components.push(buildBodyComponent(state));
    if (state.footerText.trim()) components.push({ type: 'FOOTER', text: state.footerText });
    if (state.buttons.length > 0) components.push({ type: 'BUTTONS', buttons: state.buttons.map(buildButtonPayload) });
  }

  const payload: { name: string; language: string; category: string; parameter_format?: string; message_send_ttl_seconds?: number; components: unknown[] } = {
    name: state.name,
    language: state.language,
    category: state.category,
    components,
  };
  if (state.parameterFormat === 'NAMED') payload.parameter_format = 'NAMED';
  if (state.ttlSeconds !== null) payload.message_send_ttl_seconds = state.ttlSeconds;
  return payload;
}

export interface ParsedBuilder {
  state: BuilderState;
  needsMediaReupload: boolean;
}

function parseButton(b: any): BuilderButton {
  const type = String(b.type).toUpperCase();
  if (type === 'QUICK_REPLY') return { kind: 'quick_reply', text: b.text || '' };
  if (type === 'URL') return { kind: 'url', text: b.text || '', url: b.url || '', urlExample: b.example?.[0] };
  if (type === 'PHONE_NUMBER') return { kind: 'phone_number', text: b.text || '', phoneNumber: b.phone_number || '' };
  if (type === 'COPY_CODE') return { kind: 'copy_code', text: '', copyCodeExample: b.example || '' };
  return { kind: 'quick_reply', text: b.text || '' };
}

/**
 * Parser reverso do modo edição. Mapeia components (GET da Meta) de volta pra BuilderState.
 *
 * Finding I-01 (PLANNING-AUDIT): o GET da Meta devolve o botão OTP como `type: "URL"` —
 * não dá pra confiar no `type` do botão pra detectar AUTH. Detectamos AUTH por
 * `category === 'AUTHENTICATION'` (já sabido antes de olhar botões) e reconstruímos o
 * bloco auth só com o que existe no GET; `otp_type`/`supported_apps` NÃO são
 * recuperáveis dessa forma — o usuário reconfigura esses campos ao editar um template
 * AUTH (a UI de edição mostra aviso disso, ver WhatsAppCloudTemplateBuilder.tsx).
 */
export function parseTemplateToBuilderState(tpl: {
  name: string;
  language: string;
  category: string;
  components: any[];
}): ParsedBuilder {
  const state = emptyBuilderState();
  state.name = tpl.name;
  state.language = tpl.language;
  state.category = (String(tpl.category || 'MARKETING').toUpperCase() as BuilderCategory);
  let needsMediaReupload = false;

  const components = (tpl.components || []).map((c: any) => ({ ...c, type: String(c.type).toUpperCase() }));
  const headerComp = components.find((c: any) => c.type === 'HEADER');
  const bodyComp = components.find((c: any) => c.type === 'BODY');
  const footerComp = components.find((c: any) => c.type === 'FOOTER');
  const buttonsComp = components.find((c: any) => c.type === 'BUTTONS');
  const carouselComp = components.find((c: any) => c.type === 'CAROUSEL');

  if (state.category === 'AUTHENTICATION') {
    if (bodyComp) state.auth.addSecurityRecommendation = !!bodyComp.add_security_recommendation;
    if (footerComp?.code_expiration_minutes != null) state.auth.codeExpirationMinutes = footerComp.code_expiration_minutes;
    const otpButton = buttonsComp?.buttons?.[0];
    if (otpButton?.text) state.auth.buttonText = otpButton.text;
    // otp_type, autofill_text e supported_apps ficam nos defaults — não recuperáveis do GET (I-01).
    return { state, needsMediaReupload: false };
  }

  if (headerComp) {
    const format = String(headerComp.format || 'TEXT').toUpperCase();
    if (format === 'TEXT') {
      state.headerKind = 'text';
      state.headerText = headerComp.text || '';
    } else {
      state.headerKind = format.toLowerCase() as HeaderKind;
      needsMediaReupload = true;
    }
  }
  if (bodyComp) state.bodyText = bodyComp.text || '';
  if (footerComp) state.footerText = footerComp.text || '';
  if (buttonsComp?.buttons) state.buttons = buttonsComp.buttons.map(parseButton);

  // parameter_format derivado da forma das variáveis: qualquer variável não-numérica → NAMED.
  const headerVars = detectVariables(state.headerText);
  const bodyVars = detectVariables(state.bodyText);
  const allVars = [...headerVars, ...bodyVars];
  state.parameterFormat = allVars.some((v) => !/^\d+$/.test(v)) ? 'NAMED' : 'POSITIONAL';

  if (headerComp && state.headerKind === 'text' && headerVars.length > 0) {
    if (state.parameterFormat === 'NAMED') {
      const named = headerComp.example?.header_text_named_params || [];
      for (const p of named) state.headerExamples[p.param_name] = p.example;
    } else {
      const positional = headerComp.example?.header_text || [];
      state.headerExamples[headerVars[0]] = positional[0];
    }
  }
  if (bodyComp && bodyVars.length > 0) {
    if (state.parameterFormat === 'NAMED') {
      const named = bodyComp.example?.body_text_named_params || [];
      for (const p of named) state.bodyExamples[p.param_name] = p.example;
    } else {
      const ordered = [...bodyVars].sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
      const positional = bodyComp.example?.body_text?.[0] || [];
      ordered.forEach((v, i) => { state.bodyExamples[v] = positional[i]; });
    }
  }

  if (carouselComp?.cards) {
    needsMediaReupload = true;
    state.carousel = carouselComp.cards.map((card: any) => {
      const cardComponents = (card.components || []).map((c: any) => ({ ...c, type: String(c.type).toUpperCase() }));
      const cardHeader = cardComponents.find((c: any) => c.type === 'HEADER');
      const cardBody = cardComponents.find((c: any) => c.type === 'BODY');
      const cardButtons = cardComponents.find((c: any) => c.type === 'BUTTONS');
      return {
        headerFormat: (String(cardHeader?.format || 'IMAGE').toUpperCase() === 'VIDEO' ? 'VIDEO' : 'IMAGE') as 'IMAGE' | 'VIDEO',
        file: null,
        bodyText: cardBody?.text || '',
        buttons: (cardButtons?.buttons || []).map(parseButton),
      };
    });
  }

  return { state, needsMediaReupload };
}

export interface SerializableBuilderCard {
  headerFormat: 'IMAGE' | 'VIDEO';
  needsMedia: boolean; // true se havia File selecionado (não serializável em JSON)
  bodyText: string;
  buttons: BuilderButton[];
}

export interface SerializableBuilderState extends Omit<BuilderState, 'headerFile' | 'carousel'> {
  needsHeaderMedia: boolean;
  carousel: SerializableBuilderCard[] | null;
}

/**
 * Prepara o BuilderState para gravar em JSONB (rascunhos, Fase 98). `File` não é
 * serializável: headerFile vira o flag `needsHeaderMedia`; cada `card.file` vira
 * `needsMedia`. Ao hidratar (hydrateBuilderState), a UI reusa o aviso "reenvie a
 * mídia" já existente no modo edição (needsMediaReupload).
 */
export function serializeBuilderState(state: BuilderState): SerializableBuilderState {
  const { headerFile, carousel, ...rest } = state;
  return {
    ...rest,
    needsHeaderMedia: !!headerFile,
    carousel: carousel
      ? carousel.map((card) => ({
          headerFormat: card.headerFormat,
          needsMedia: !!card.file,
          bodyText: card.bodyText,
          buttons: card.buttons,
        }))
      : null,
  };
}

/**
 * Reconstrói um BuilderState a partir de um rascunho salvo. Faz merge com
 * emptyBuilderState() para tolerar rascunhos antigos com campos ausentes
 * (schema_version desatualizado, Fase 98 risco de schema). `file` sempre volta null.
 */
export function hydrateBuilderState(
  serialized: Partial<SerializableBuilderState> | null | undefined,
): ParsedBuilder {
  const base = emptyBuilderState();
  if (!serialized) return { state: base, needsMediaReupload: false };

  const { needsHeaderMedia, carousel, auth, ...rest } = serialized;
  const merged: BuilderState = {
    ...base,
    ...rest,
    headerFile: null,
    auth: { ...base.auth, ...(auth || {}) },
    carousel: null,
  };

  let needsMediaReupload = !!needsHeaderMedia;
  if (Array.isArray(carousel)) {
    needsMediaReupload = needsMediaReupload || carousel.some((c) => c.needsMedia);
    merged.carousel = carousel.map((c) => ({
      headerFormat: c.headerFormat === 'VIDEO' ? 'VIDEO' : 'IMAGE',
      file: null,
      bodyText: c.bodyText || '',
      buttons: Array.isArray(c.buttons) ? c.buttons : [],
    }));
  }

  return { state: merged, needsMediaReupload };
}

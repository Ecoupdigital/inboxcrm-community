/**
 * Modulo compartilhado de templates WhatsApp Cloud (Fase 96).
 *
 * `extractVariableNames`: versao profunda (desce em botoes e cards de carousel) da funcao
 * antes inline em whatsapp-cloud-templates-sync/index.ts. Usada por sync, manage e webhook
 * para manter variable_count/variable_names coerentes em todo lugar que escreve a tabela.
 *
 * `validateTemplateDefinition`: validacao server-side que espelha as regras da Meta Graph API
 * (v25.0) documentadas em research/f96-create-api.md, para dar erro honesto em PT-BR ANTES de
 * gastar uma chamada de criacao (limite de 100/h por WABA).
 */

// TS puro, sem imports (roda em Deno via import relativo simples).
//
// Os tipos abaixo cobrem o shape (solto por natureza) dos `components` da Graph API — cada
// tipo de componente usa um subconjunto diferente de campos. Em vez de `any`, tipamos os campos
// que de fato lemos como opcionais/`unknown`-narrowed; o restante do arquivo já faz narrowing
// explícito (`typeof`/`Array.isArray`) antes de usar qualquer valor.
export interface TemplateExample {
  header_handle?: string[];
  header_text?: string[];
  header_text_named_params?: Array<{ param_name?: string; example?: string }>;
  body_text?: string[][];
  body_text_named_params?: Array<{ param_name?: string; example?: string }>;
}

export interface TemplateButton {
  type?: string;
  text?: string;
  url?: string;
  phone_number?: string;
  example?: string | string[];
  otp_type?: string;
  autofill_text?: string;
  supported_apps?: Array<{ package_name?: string; signature_hash?: string }>;
  zero_tap_terms_accepted?: boolean;
}

export interface TemplateComponent {
  type?: string;
  format?: string;
  text?: string;
  example?: TemplateExample;
  buttons?: TemplateButton[];
  cards?: Array<{ components?: TemplateComponent[] }>;
  add_security_recommendation?: boolean;
  code_expiration_minutes?: number;
}

export interface TemplateDefinition {
  name: string;
  language: string;
  category: string; // MARKETING | UTILITY | AUTHENTICATION
  parameter_format?: string; // POSITIONAL (default) | NAMED
  message_send_ttl_seconds?: number;
  components: TemplateComponent[]; // shape Graph, types UPPERCASE
}

const VAR_RE = /\{\{(\d+|[a-zA-Z_][a-zA-Z0-9_]*)\}\}/g;

function sortVarNames(names: Set<string>): string[] {
  return Array.from(names).sort((a, b) => {
    const na = parseInt(a, 10);
    const nb = parseInt(b, 10);
    if (!isNaN(na) && !isNaN(nb)) return na - nb;
    return a.localeCompare(b);
  });
}

/**
 * Extracao profunda de nomes de variavel `{{...}}` de um array de components (shape Graph).
 * Desce em: texto do proprio component (`c.text`); `b.url` de cada botao (`c.buttons[]`);
 * e, em CAROUSEL (`c.cards[]`), `cc.text` e `cc.buttons[].url` de cada `card.components[]`.
 */
export function extractVariableNames(components: TemplateComponent[]): { count: number; names: string[] } {
  const names = new Set<string>();

  const collectFromText = (text: unknown) => {
    if (typeof text !== 'string' || !text) return;
    const matches = text.match(VAR_RE) || [];
    for (const m of matches) names.add(m.replace(/[{}]/g, ''));
  };

  const collectFromButtons = (buttons: TemplateButton[] | undefined) => {
    for (const b of buttons || []) {
      collectFromText(b?.url);
    }
  };

  for (const c of components || []) {
    collectFromText(c?.text);
    collectFromButtons(c?.buttons);

    if (Array.isArray(c?.cards)) {
      for (const card of c.cards) {
        for (const cc of card?.components || []) {
          collectFromText(cc?.text);
          collectFromButtons(cc?.buttons);
        }
      }
    }
  }

  const arr = sortVarNames(names);
  return { count: arr.length, names: arr };
}

const CATEGORIES = ['MARKETING', 'UTILITY', 'AUTHENTICATION'];
const PARAM_FORMATS = ['POSITIONAL', 'NAMED'];
const NAME_RE = /^[a-z0-9_]{1,512}$/;
const LANGUAGE_RE = /^[a-z]{2,3}(_[A-Z]{2})?$/;
const NAMED_VAR_RE = /^[a-z][a-z0-9_]*$/;

function upper(v: unknown): string {
  return typeof v === 'string' ? v.toUpperCase() : '';
}

function extractPositionalIndexes(text: string): number[] {
  const matches = text.match(VAR_RE) || [];
  const idxs: number[] = [];
  for (const m of matches) {
    const inner = m.replace(/[{}]/g, '');
    const n = parseInt(inner, 10);
    if (!isNaN(n)) idxs.push(n);
  }
  return idxs;
}

function extractNamedVars(text: string): string[] {
  const matches = text.match(VAR_RE) || [];
  const names: string[] = [];
  for (const m of matches) {
    const inner = m.replace(/[{}]/g, '');
    if (isNaN(parseInt(inner, 10))) names.push(inner);
  }
  return names;
}

/**
 * Valida BODY/HEADER TEXT com variaveis: retorna [] se ok, ou mensagem de erro.
 * `label` identifica a origem no erro (ex: "Corpo", "Cabeçalho", "Corpo do card 2").
 */
function validateTextWithVars(
  text: string,
  example: TemplateExample | undefined,
  parameterFormat: string,
  label: string,
  opts: { maxHeaderVars?: number } = {}
): string[] {
  const errors: string[] = [];

  if (/\}\}\s*\{\{/.test(text)) {
    errors.push('Variáveis adjacentes sem texto entre elas são rejeitadas pela Meta');
  }

  if (parameterFormat === 'NAMED') {
    const namedVars = Array.from(new Set(extractNamedVars(text)));
    for (const v of namedVars) {
      if (!NAMED_VAR_RE.test(v)) {
        errors.push(`${label}: variável nomeada "${v}" deve ser lowercase, dígitos e underscore, começando por letra`);
      }
    }
    if (namedVars.length > 0) {
      const provided = new Set(
        (example?.body_text_named_params || example?.header_text_named_params || [])
          .map(p => p?.param_name)
          .filter(Boolean)
      );
      const missing = namedVars.filter(v => !provided.has(v));
      if (missing.length) {
        errors.push(`${label}: falta example para a(s) variável(is) nomeada(s): ${missing.join(', ')}`);
      }
    }
  } else {
    const idxs = extractPositionalIndexes(text);
    if (idxs.length > 0) {
      const uniqueSorted = Array.from(new Set(idxs)).sort((a, b) => a - b);
      const maxIdx = uniqueSorted[uniqueSorted.length - 1];
      const expected = Array.from({ length: maxIdx }, (_, i) => i + 1);
      const missing = expected.filter(n => !uniqueSorted.includes(n));
      if (missing.length || uniqueSorted[0] !== 1) {
        errors.push(`${label}: variáveis posicionais devem ser sequenciais a partir de {{1}} sem buracos (faltando: ${missing.length ? missing.join(', ') : uniqueSorted[0]})`);
      }
      if (opts.maxHeaderVars !== undefined && maxIdx > opts.maxHeaderVars) {
        errors.push(`${label}: aceita no máximo ${opts.maxHeaderVars} variável(is)`);
      }
      const bodyText = example?.body_text || example?.header_text;
      if (!bodyText) {
        errors.push(`${label}: com variáveis, o example é obrigatório`);
      } else if (label.startsWith('Cabeçalho')) {
        // header_text: array simples ["valor"]
        if (!Array.isArray(bodyText) || bodyText.length !== 1 || typeof bodyText[0] !== 'string' || !bodyText[0]) {
          errors.push(`${label}: example.header_text deve ser um array com exatamente 1 valor`);
        }
      } else {
        // body_text: array de arrays [[...]]
        const row = Array.isArray(bodyText) ? bodyText[0] : undefined;
        if (!Array.isArray(row) || row.length !== maxIdx) {
          errors.push(`${label}: example.body_text[0] deve ter exatamente ${maxIdx} valor(es)`);
        }
      }
    }
  }

  return errors;
}

function validateButtons(buttons: TemplateButton[] | undefined, category: string, context: string): string[] {
  const errors: string[] = [];

  if (!Array.isArray(buttons) || buttons.length === 0) {
    errors.push(`${context}: buttons deve ter ao menos 1 botão`);
    return errors;
  }
  if (buttons.length > 10) {
    errors.push(`${context}: no máximo 10 botões no total`);
  }

  const types = buttons.map(b => upper(b?.type));

  // Agrupamento: QUICK_REPLYs formam UM grupo contíguo que precisa ficar no INÍCIO ou no FIM
  // da lista de botões (mesmo com 1 único QR). "URL,QR,URL" é inválido (QR ensanduichado no
  // meio), assim como "QR,URL,QR" (grupo quebrado) — ambos rejeitados pela Meta.
  const qrIdxs = types.map((t, i) => (t === 'QUICK_REPLY' ? i : -1)).filter(i => i >= 0);
  if (qrIdxs.length > 0) {
    const first = qrIdxs[0];
    const last = qrIdxs[qrIdxs.length - 1];
    const contiguous = last - first + 1 === qrIdxs.length;
    const atEdge = first === 0 || last === types.length - 1;
    if (!contiguous || !atEdge) {
      errors.push(`${context}: botões de resposta rápida devem ficar agrupados no início ou no fim (sem outros tipos no meio)`);
    }
  }
  if (qrIdxs.length > 10) {
    errors.push(`${context}: no máximo 10 botões de resposta rápida`);
  }

  const urlCount = types.filter(t => t === 'URL').length;
  if (urlCount > 2) errors.push(`${context}: no máximo 2 botões de URL`);
  const phoneCount = types.filter(t => t === 'PHONE_NUMBER').length;
  if (phoneCount > 1) errors.push(`${context}: no máximo 1 botão de telefone`);
  const copyCount = types.filter(t => t === 'COPY_CODE').length;
  if (copyCount > 1) errors.push(`${context}: no máximo 1 botão de copiar código`);
  const otpCount = types.filter(t => t === 'OTP').length;

  for (const b of buttons) {
    const t = upper(b?.type);
    const text = typeof b?.text === 'string' ? b.text : '';

    if (t === 'QUICK_REPLY') {
      if (text.length > 25) errors.push(`${context}: texto do botão de resposta rápida deve ter até 25 caracteres`);
    } else if (t === 'URL') {
      if (text.length > 25) errors.push(`${context}: texto do botão de URL deve ter até 25 caracteres`);
      const url = typeof b?.url === 'string' ? b.url : '';
      if (!url) {
        errors.push(`${context}: botão de URL exige url`);
      } else {
        if (url.length > 2000) errors.push(`${context}: url do botão deve ter até 2000 caracteres`);
        if (url.includes('{{')) {
          const idxs = extractPositionalIndexes(url);
          const endsWithLast = /\{\{1\}\}\s*$/.test(url);
          if (idxs.length !== 1 || idxs[0] !== 1 || !endsWithLast) {
            errors.push('Variável de URL deve ser única e ficar no final da URL');
          }
          if (!Array.isArray(b?.example) || b.example.length !== 1 || !b.example[0]) {
            errors.push(`${context}: botão de URL com variável exige example com 1 URL completa`);
          }
        }
      }
    } else if (t === 'PHONE_NUMBER') {
      if (text.length > 25) errors.push(`${context}: texto do botão de telefone deve ter até 25 caracteres`);
      const phone = typeof b?.phone_number === 'string' ? b.phone_number : '';
      if (!phone) errors.push(`${context}: botão de telefone exige phone_number`);
      else if (phone.length > 20) errors.push(`${context}: phone_number deve ter até 20 caracteres`);
    } else if (t === 'COPY_CODE') {
      const example = b?.example;
      if (typeof example !== 'string' || example.length < 1 || example.length > 15) {
        errors.push(`${context}: botão de copiar código exige example (string, 1 a 15 caracteres)`);
      }
    } else if (t === 'OTP') {
      if (category !== 'AUTHENTICATION') {
        errors.push(`${context}: botão OTP só é permitido em templates AUTHENTICATION`);
      }
    } else {
      errors.push(`${context}: tipo de botão não suportado: ${b?.type}`);
    }
  }

  if (category === 'AUTHENTICATION') {
    if (otpCount !== 1 || buttons.length !== 1) {
      errors.push(`${context}: template AUTHENTICATION exige exatamente 1 botão OTP`);
    } else {
      const otp = buttons[0];
      const otpType = otp?.otp_type;
      if (!otpType || !['one_tap', 'zero_tap', 'copy_code'].includes(otpType)) {
        errors.push(`${context}: otp_type deve ser one_tap, zero_tap ou copy_code`);
      }
      if (typeof otp?.text === 'string' && otp.text.length > 25) {
        errors.push(`${context}: text do botão OTP deve ter até 25 caracteres`);
      }
      if (otpType === 'one_tap' || otpType === 'zero_tap') {
        const apps = otp?.supported_apps;
        if (!Array.isArray(apps) || apps.length < 1 || apps.length > 5) {
          errors.push(`${context}: supported_apps deve ter de 1 a 5 apps`);
        } else {
          for (const app of apps) {
            if (typeof app?.package_name !== 'string' || app.package_name.length > 224) {
              errors.push(`${context}: package_name deve ter até 224 caracteres`);
            }
            if (typeof app?.signature_hash !== 'string' || app.signature_hash.length !== 11) {
              errors.push(`${context}: signature_hash deve ter exatamente 11 caracteres`);
            }
          }
        }
        if (otpType === 'zero_tap' && otp?.zero_tap_terms_accepted !== true) {
          errors.push(`${context}: zero_tap exige zero_tap_terms_accepted = true`);
        }
      }
    }
  } else if (otpCount > 0) {
    errors.push(`${context}: botão OTP só é permitido em templates AUTHENTICATION`);
  }

  return errors;
}

/**
 * Valida uma definicao de template contra as regras da Meta (espelho, ver f96-create-api.md).
 * Retorna array de mensagens de erro em PT-BR ([] = valido).
 */
export function validateTemplateDefinition(tpl: TemplateDefinition): string[] {
  const errors: string[] = [];

  if (!tpl || typeof tpl !== 'object') {
    return ['Template inválido'];
  }

  const name = tpl.name || '';
  if (!NAME_RE.test(name)) {
    errors.push('Nome deve ter só letras minúsculas, dígitos e underscore (até 512 caracteres)');
  }

  const language = tpl.language || '';
  if (!LANGUAGE_RE.test(language)) {
    errors.push('language é obrigatório e deve seguir o formato de idioma (ex: pt_BR, en, es_MX)');
  }

  const category = upper(tpl.category);
  if (!CATEGORIES.includes(category)) {
    errors.push(`category deve ser uma das opções: ${CATEGORIES.join(', ')}`);
  }

  const parameterFormat = tpl.parameter_format ? upper(tpl.parameter_format) : 'POSITIONAL';
  if (tpl.parameter_format && !PARAM_FORMATS.includes(parameterFormat)) {
    errors.push(`parameter_format deve ser uma das opções: ${PARAM_FORMATS.join(', ')}`);
  }

  if (tpl.message_send_ttl_seconds !== undefined) {
    const ttl = tpl.message_send_ttl_seconds;
    if (!Number.isInteger(ttl) || ttl < 30) {
      errors.push('message_send_ttl_seconds deve ser um inteiro maior ou igual a 30');
    }
  }

  const components = Array.isArray(tpl.components) ? tpl.components : [];
  const typesUpper = components.map(c => upper(c?.type));

  const bodyCount = typesUpper.filter(t => t === 'BODY').length;
  const headerCount = typesUpper.filter(t => t === 'HEADER').length;
  const footerCount = typesUpper.filter(t => t === 'FOOTER').length;
  const buttonsCount = typesUpper.filter(t => t === 'BUTTONS').length;
  const carouselCount = typesUpper.filter(t => t === 'CAROUSEL').length;

  if (bodyCount !== 1) errors.push('Template deve ter exatamente 1 componente BODY');
  if (headerCount > 1) errors.push('Template aceita no máximo 1 componente HEADER');
  if (footerCount > 1) errors.push('Template aceita no máximo 1 componente FOOTER');
  if (buttonsCount > 1) errors.push('Template aceita no máximo 1 componente BUTTONS');
  if (carouselCount > 1) errors.push('Template aceita no máximo 1 componente CAROUSEL');

  if (carouselCount > 0) {
    if (category !== 'MARKETING') {
      errors.push('CAROUSEL exige category = MARKETING');
    }
    if (headerCount > 0 || footerCount > 0 || buttonsCount > 0) {
      errors.push('CAROUSEL não aceita HEADER, FOOTER ou BUTTONS no nível do template');
    }
  }
  if (category === 'AUTHENTICATION') {
    if (headerCount > 0) errors.push('AUTHENTICATION não aceita HEADER');
    if (carouselCount > 0) errors.push('AUTHENTICATION não aceita CAROUSEL');
  }

  for (const c of components) {
    const t = upper(c?.type);

    if (t === 'HEADER') {
      const format = upper(c?.format);
      if (format === 'TEXT') {
        const text = typeof c?.text === 'string' ? c.text : '';
        if (!text) {
          errors.push('Cabeçalho de texto exige text');
        } else {
          if (text.length > 60) errors.push('Cabeçalho de texto deve ter até 60 caracteres');
          errors.push(...validateTextWithVars(text, c?.example, parameterFormat, 'Cabeçalho', { maxHeaderVars: 1 }));
        }
      } else if (['IMAGE', 'VIDEO', 'DOCUMENT'].includes(format)) {
        const handles = c?.example?.header_handle;
        if (!Array.isArray(handles) || handles.length !== 1 || typeof handles[0] !== 'string' || !handles[0]) {
          errors.push('Header de mídia exige o handle de exemplo (upload do arquivo)');
        }
      } else if (format === 'LOCATION') {
        // sem parametros na criacao
      } else {
        errors.push(`Formato de cabeçalho não suportado: ${c?.format}`);
      }
    } else if (t === 'BODY') {
      if (category === 'AUTHENTICATION') {
        if (typeof c?.text === 'string' && c.text) {
          errors.push('Template de autenticação não aceita texto livre no corpo');
        }
        if (c?.add_security_recommendation !== undefined && typeof c.add_security_recommendation !== 'boolean') {
          errors.push('add_security_recommendation deve ser booleano');
        }
      } else {
        const text = typeof c?.text === 'string' ? c.text : '';
        if (!text) {
          errors.push('Corpo (BODY) exige text');
        } else {
          if (text.length > 1024) errors.push('Corpo deve ter até 1024 caracteres');
          errors.push(...validateTextWithVars(text, c?.example, parameterFormat, 'Corpo'));
        }
      }
    } else if (t === 'FOOTER') {
      if (category === 'AUTHENTICATION') {
        if (typeof c?.text === 'string' && c.text) {
          errors.push('Rodapé de template AUTHENTICATION não aceita texto livre (use code_expiration_minutes)');
        }
        if (c?.code_expiration_minutes !== undefined) {
          const mins = c.code_expiration_minutes;
          if (!Number.isInteger(mins) || mins < 1 || mins > 90) {
            errors.push('code_expiration_minutes deve ser um inteiro entre 1 e 90');
          }
        }
      } else {
        const text = typeof c?.text === 'string' ? c.text : '';
        if (text.length > 60) errors.push('Rodapé deve ter até 60 caracteres');
      }
    } else if (t === 'BUTTONS') {
      errors.push(...validateButtons(c?.buttons, category, 'Botões'));
    } else if (t === 'CAROUSEL') {
      const cards = Array.isArray(c?.cards) ? c.cards : [];
      if (cards.length < 2 || cards.length > 10) {
        errors.push('CAROUSEL exige entre 2 e 10 cards');
      }

      // Consistencia: mesmo conjunto de tipos de componente e mesma sequencia de tipos de botao.
      let referenceComponentTypes: string[] | null = null;
      let referenceButtonTypes: string[] | null = null;

      cards.forEach((card, idx: number) => {
        const cardComponents = Array.isArray(card?.components) ? card.components : [];
        const cardTypes: string[] = cardComponents.map(cc => upper(cc?.type));

        if (referenceComponentTypes === null) {
          referenceComponentTypes = cardTypes;
        } else if (JSON.stringify([...cardTypes].sort()) !== JSON.stringify([...referenceComponentTypes].sort())) {
          errors.push('Todos os cards do carrossel devem ter os mesmos componentes');
        }

        const cardHeaderCount = cardTypes.filter(t2 => t2 === 'HEADER').length;
        if (cardHeaderCount !== 1) {
          errors.push(`Card ${idx + 1} do carrossel exige exatamente 1 HEADER`);
        }
        const cardButtonsCount = cardTypes.filter(t2 => t2 === 'BUTTONS').length;
        if (cardButtonsCount > 1) {
          errors.push(`Card ${idx + 1} do carrossel aceita no máximo 1 componente BUTTONS`);
        }

        for (const cc of cardComponents) {
          const ct = upper(cc?.type);
          if (ct === 'HEADER') {
            const format = upper(cc?.format);
            if (!['IMAGE', 'VIDEO'].includes(format)) {
              errors.push(`Card ${idx + 1} do carrossel: header deve ser IMAGE ou VIDEO (DOCUMENT não é suportado)`);
            }
            const handles = cc?.example?.header_handle;
            if (!Array.isArray(handles) || handles.length !== 1 || typeof handles[0] !== 'string' || !handles[0]) {
              errors.push(`Card ${idx + 1} do carrossel: header de mídia exige o handle de exemplo`);
            }
          } else if (ct === 'BODY') {
            const text = typeof cc?.text === 'string' ? cc.text : '';
            if (text.length > 160) errors.push(`Card ${idx + 1} do carrossel: corpo deve ter até 160 caracteres`);
            if (text) errors.push(...validateTextWithVars(text, cc?.example, parameterFormat, `Corpo do card ${idx + 1}`));
          } else if (ct === 'BUTTONS') {
            const buttons = Array.isArray(cc?.buttons) ? cc.buttons : [];
            if (buttons.length > 2) errors.push(`Card ${idx + 1} do carrossel: no máximo 2 botões`);
            const buttonTypes = buttons.map(b => upper(b?.type));
            for (const bt of buttonTypes) {
              if (!['QUICK_REPLY', 'URL', 'PHONE_NUMBER'].includes(bt)) {
                errors.push(`Card ${idx + 1} do carrossel: tipo de botão não suportado: ${bt}`);
              }
            }
            errors.push(...validateButtons(buttons, category, `Botões do card ${idx + 1}`));

            if (referenceButtonTypes === null) {
              referenceButtonTypes = buttonTypes;
            } else if (JSON.stringify(buttonTypes) !== JSON.stringify(referenceButtonTypes)) {
              errors.push('Todos os cards do carrossel devem ter os mesmos componentes');
            }
          }
        }
      });
    } else {
      errors.push(`Tipo de componente não suportado: ${c?.type}`);
    }
  }

  return errors;
}

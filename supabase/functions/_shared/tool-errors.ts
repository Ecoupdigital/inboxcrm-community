// Fase 43-04: Tool error categorization
// Permite que tools retornem error_code estruturado para AI tratar,
// preservando mensagens uteis sem expor stack/paths.

export const TOOL_ERROR_CODES = {
  CONTACT_NOT_FOUND: 'contact_not_found',
  CONTACT_AMBIGUOUS: 'contact_ambiguous',
  DEAL_NOT_FOUND: 'deal_not_found',
  STAGE_NOT_FOUND: 'stage_not_found',
  PIPELINE_NOT_FOUND: 'pipeline_not_found',
  TAG_NOT_FOUND: 'tag_not_found',
  CEP_INVALID: 'cep_invalid',
  CEP_NOT_FOUND: 'cep_not_found',
  INVALID_INPUT: 'invalid_input',
  MISSING_PARAM: 'missing_param',
  PERMISSION_DENIED: 'permission_denied',
  EXTERNAL_API_ERROR: 'external_api_error',
  RATE_LIMITED: 'rate_limited',
  INTERNAL_ERROR: 'internal_error',
} as const;

export type ToolErrorCode = typeof TOOL_ERROR_CODES[keyof typeof TOOL_ERROR_CODES];

export class ToolError extends Error {
  public readonly code: ToolErrorCode;
  public readonly userMessage: string;

  constructor(code: ToolErrorCode, userMessage: string, originalError?: Error) {
    super(userMessage);
    this.name = 'ToolError';
    this.code = code;
    this.userMessage = userMessage;
    if (originalError) {
      // `cause` e ES2022; nem todo lib target declara, entao set via cast.
      (this as { cause?: unknown }).cause = originalError;
    }
  }
}

// Tenta categorizar um erro raw para um ToolErrorCode
// (heuristica baseada em texto da mensagem original)
export function categorizeError(err: unknown): { code: ToolErrorCode; userMessage: string } {
  const message = err instanceof Error ? err.message : String(err);

  if (/contato.*n[aã]o.*encontrad|nenhum contato/i.test(message)) {
    return { code: 'contact_not_found', userMessage: message };
  }
  if (/deal.*n[aã]o.*encontrad|nenhum deal|nenhuma proposta/i.test(message)) {
    return { code: 'deal_not_found', userMessage: message };
  }
  if (/stage.*n[aã]o.*encontrad|est[aá]gio.*n[aã]o/i.test(message)) {
    return { code: 'stage_not_found', userMessage: message };
  }
  if (/pipeline.*n[aã]o.*encontrad/i.test(message)) {
    return { code: 'pipeline_not_found', userMessage: message };
  }
  if (/tag.*n[aã]o.*encontrad/i.test(message)) {
    return { code: 'tag_not_found', userMessage: message };
  }
  if (/cep.*inv[aá]lid|invalid.*cep/i.test(message)) {
    return { code: 'cep_invalid', userMessage: message };
  }
  if (/cep.*n[aã]o.*encontrad/i.test(message)) {
    return { code: 'cep_not_found', userMessage: message };
  }
  if (/forne[cç]a.*par[aâ]metro|missing.*param|required.*param/i.test(message)) {
    return { code: 'missing_param', userMessage: message };
  }
  if (/inv[aá]lid/i.test(message)) {
    return { code: 'invalid_input', userMessage: message };
  }
  if (/permiss|forbidden|not allowed|unauthorized/i.test(message)) {
    return { code: 'permission_denied', userMessage: 'Permission denied' };
  }
  if (/rate.*limit|too many/i.test(message)) {
    return { code: 'rate_limited', userMessage: 'Rate limit exceeded' };
  }

  // Default — erro nao categorizado, expoe mensagem mas marca como internal
  return { code: 'internal_error', userMessage: message.slice(0, 200) };
}

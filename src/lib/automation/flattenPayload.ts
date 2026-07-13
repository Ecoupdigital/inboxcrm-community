/**
 * Fase 84-01: achata um JSON de exemplo do webhook em dot-paths utilizáveis
 * como variáveis de template ({{webhook_payload.<path>}}).
 *
 * Regras:
 * - Objetos aninhados viram `pai.filho` até MAX_DEPTH níveis.
 * - Arrays: registra o path do array (sample = preview) E desce no primeiro
 *   item (`items.0.nome`) — cobre o caso comum "lista de 1 lead".
 * - Limite de MAX_PATHS pra payload gigante não explodir a UI.
 * - Sample é truncado pra exibição (não é validação, é dica visual).
 */

export interface PayloadVariable {
  /** dot-path dentro do payload (ex: "lead.email", "items.0.sku") */
  path: string;
  /** rótulo amigável opcional, editável pelo usuário */
  label?: string;
  /** amostra do valor visto no JSON de exemplo (truncada) */
  sample?: string;
}

const MAX_DEPTH = 4;
const MAX_PATHS = 50;
const MAX_SAMPLE_LENGTH = 60;

function toSample(value: unknown): string {
  let raw: string;
  if (value === null) raw = 'null';
  else if (typeof value === 'object') raw = JSON.stringify(value);
  else raw = String(value);
  return raw.length > MAX_SAMPLE_LENGTH ? `${raw.slice(0, MAX_SAMPLE_LENGTH)}…` : raw;
}

export function flattenPayloadPaths(payload: unknown): PayloadVariable[] {
  const out: PayloadVariable[] = [];

  const walk = (value: unknown, path: string, depth: number) => {
    if (out.length >= MAX_PATHS) return;

    if (Array.isArray(value)) {
      if (path) out.push({ path, sample: toSample(value) });
      // Desce só no primeiro item — shape representativo sem explodir paths
      if (value.length > 0 && depth < MAX_DEPTH) {
        walk(value[0], path ? `${path}.0` : '0', depth + 1);
      }
      return;
    }

    if (value !== null && typeof value === 'object') {
      const entries = Object.entries(value as Record<string, unknown>);
      if (entries.length === 0 && path) {
        out.push({ path, sample: '{}' });
        return;
      }
      for (const [key, child] of entries) {
        if (out.length >= MAX_PATHS) return;
        const childPath = path ? `${path}.${key}` : key;
        if (child !== null && typeof child === 'object' && depth >= MAX_DEPTH) {
          // Fundo do poço: registra o path com preview JSON em vez de descer
          out.push({ path: childPath, sample: toSample(child) });
        } else {
          walk(child, childPath, depth + 1);
        }
      }
      return;
    }

    // primitivo (string/number/boolean/null)
    if (path) out.push({ path, sample: toSample(value) });
  };

  walk(payload, '', 0);
  return out.slice(0, MAX_PATHS);
}

/**
 * Parse tolerante do JSON colado pelo usuário. Retorna null se inválido
 * (o caller mostra toast; nunca lança).
 */
export function parseExamplePayload(text: string): unknown | null {
  const trimmed = (text || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed);
    // Payload de webhook útil é objeto ou array; primitivos soltos não geram paths
    if (parsed === null || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

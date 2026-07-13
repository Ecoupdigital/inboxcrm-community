/**
 * Centralized AI model pricing.
 * Prices are per 1K tokens (input/output).
 * Updated: 2026-04 (Claude 4.x, GPT-4.1, o4-mini, Gemini 2.5, embeddings v3)
 *
 * IMPORTANT: Order matters — first match wins.
 * More specific model names MUST come before generic fallbacks.
 */

interface ModelPricing {
  input: number;   // cost per 1K input tokens
  output: number;  // cost per 1K output tokens
}

// Pricing lookup by model name substring (checked in order, first match wins)
const PRICING_TABLE: Array<{ match: string; pricing: ModelPricing }> = [
  // ========== OpenAI ==========
  // GPT-4.1 family (April 2025+)
  { match: 'gpt-4.1-nano',      pricing: { input: 0.0001,  output: 0.0004 } },
  { match: 'gpt-4.1-mini',      pricing: { input: 0.0004,  output: 0.0016 } },
  { match: 'gpt-4.1',           pricing: { input: 0.002,   output: 0.008 } },
  // o-series reasoning models
  { match: 'o4-mini',           pricing: { input: 0.0011,  output: 0.0044 } },
  { match: 'o3-mini',           pricing: { input: 0.0011,  output: 0.0044 } },
  { match: 'o3',               pricing: { input: 0.002,   output: 0.008 } },
  // GPT-4o family (legacy but still active)
  { match: 'gpt-4o-mini',       pricing: { input: 0.00015, output: 0.0006 } },
  { match: 'gpt-4o',            pricing: { input: 0.005,   output: 0.015 } },
  // GPT-4 legacy
  { match: 'gpt-4-turbo',       pricing: { input: 0.01,    output: 0.03 } },
  { match: 'gpt-4',             pricing: { input: 0.03,    output: 0.06 } },
  // GPT-3.5 legacy
  { match: 'gpt-3.5',           pricing: { input: 0.0005,  output: 0.0015 } },

  // ========== Claude (Anthropic) ==========
  // Claude 4.x current
  { match: 'claude-opus-4-7',   pricing: { input: 0.005,   output: 0.025 } },
  { match: 'claude-opus-4-6',   pricing: { input: 0.005,   output: 0.025 } },
  { match: 'claude-opus-4-5',   pricing: { input: 0.005,   output: 0.025 } },
  { match: 'claude-opus-4-1',   pricing: { input: 0.015,   output: 0.075 } },
  { match: 'claude-opus-4-0',   pricing: { input: 0.015,   output: 0.075 } },
  { match: 'claude-sonnet-4-6', pricing: { input: 0.003,   output: 0.015 } },
  { match: 'claude-sonnet-4-5', pricing: { input: 0.003,   output: 0.015 } },
  { match: 'claude-sonnet-4-0', pricing: { input: 0.003,   output: 0.015 } },
  { match: 'claude-haiku-4-5',  pricing: { input: 0.001,   output: 0.005 } },
  // Claude 3.x legacy
  { match: 'claude-4-opus',     pricing: { input: 0.015,   output: 0.075 } },
  { match: 'claude-4-sonnet',   pricing: { input: 0.003,   output: 0.015 } },
  { match: 'claude-3-5-sonnet', pricing: { input: 0.003,   output: 0.015 } },
  { match: 'claude-3.5-sonnet', pricing: { input: 0.003,   output: 0.015 } },
  { match: 'claude-3-5-haiku',  pricing: { input: 0.001,   output: 0.005 } },
  { match: 'claude-3.5-haiku',  pricing: { input: 0.001,   output: 0.005 } },
  { match: 'claude-3-opus',     pricing: { input: 0.015,   output: 0.075 } },
  { match: 'claude-3-haiku',    pricing: { input: 0.00025, output: 0.00125 } },
  // Fallback for any claude model
  { match: 'claude',            pricing: { input: 0.003,   output: 0.015 } },

  // ========== Gemini (Google) ==========
  { match: 'gemini-2.5-pro',    pricing: { input: 0.00125, output: 0.01 } },
  { match: 'gemini-2.5-flash',  pricing: { input: 0.00015, output: 0.0006 } },
  { match: 'gemini-2.0-flash',  pricing: { input: 0.0001,  output: 0.0004 } },
  { match: 'gemini-1.5-flash',  pricing: { input: 0.000075, output: 0.0003 } },
  { match: 'gemini-1.5-pro',    pricing: { input: 0.00125, output: 0.005 } },
  // Fallback for any gemini model
  { match: 'gemini',            pricing: { input: 0.000075, output: 0.0003 } },

  // ========== Embeddings ==========
  { match: 'text-embedding-3-small', pricing: { input: 0.00002, output: 0 } },
  { match: 'text-embedding-3-large', pricing: { input: 0.00013, output: 0 } },
  { match: 'text-embedding-ada-002', pricing: { input: 0.0001,  output: 0 } },
];

/**
 * Calculate cost for a given model and token counts.
 * Falls back to zero if model is not recognized.
 */
export function calculateCost(
  model: string,
  inputTokens: number,
  outputTokens: number
): number {
  const modelLower = model.toLowerCase();
  const entry = PRICING_TABLE.find(e => modelLower.includes(e.match));

  if (!entry) {
    console.warn(`[ai-pricing] Unknown model for cost calculation: ${model}, defaulting to 0`);
    return 0;
  }

  return (inputTokens * entry.pricing.input / 1000) + (outputTokens * entry.pricing.output / 1000);
}

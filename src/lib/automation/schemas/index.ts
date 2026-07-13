import { z } from 'zod';
import { conditionSchemas } from './conditions';
import { actionSchemas } from './actions';
import { delaySchemas } from './delays';
import { triggerSchemas } from './triggers';
import { utilitySchemas } from './utility';

/**
 * FONTE UNICA de schemas Zod por node_subtype.
 *
 * Compartilhado entre forms (Vite/React) e executor (Deno via _schemas.ts espelho).
 * Cada schema usa .passthrough() — config legado com campos extras NAO causa erro.
 * Todos os campos nao-essenciais sao .optional() — backward-compat absoluta.
 *
 * Espelho Deno: supabase/functions/automation-executor/_schemas.ts
 * Contract test: tests/e2e/74-onda5/74-01-schema-contract.mjs
 */
export const NODE_CONFIG_SCHEMAS: Record<string, z.ZodTypeAny> = {
  ...triggerSchemas,
  ...conditionSchemas,
  ...actionSchemas,
  ...delaySchemas,
  ...utilitySchemas,
};

/**
 * Retorna o schema Zod para um node_subtype.
 * Retorna undefined para subtypes desconhecidos (backward-compat: nao valida o que nao conhece).
 */
export function getNodeConfigSchema(subtype: string): z.ZodTypeAny | undefined {
  return NODE_CONFIG_SCHEMAS[subtype];
}

// Re-exports por categoria (conveniente para quem importa so um grupo)
export { triggerSchemas } from './triggers';
export { conditionSchemas } from './conditions';
export { actionSchemas } from './actions';
export { delaySchemas } from './delays';
export { utilitySchemas } from './utility';

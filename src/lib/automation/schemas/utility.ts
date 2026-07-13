import { z } from 'zod';

// FONTE UNICA: schemas de utility nodes — espelhado em supabase/functions/automation-executor/_schemas.ts
// Mudou aqui? Mude la tambem. Contract test 74-01 falha se divergirem.

// note: apenas texto
const noteSchema = z
  .object({
    text: z.string().optional(),
    description: z.string().optional(),
  })
  .passthrough();

// stop: sem config obrigatoria
const stopSchema = z
  .object({
    reason: z.string().optional(),
    description: z.string().optional(),
  })
  .passthrough();

export const utilitySchemas: Record<string, z.ZodTypeAny> = {
  note: noteSchema,
  stop: stopSchema,
};

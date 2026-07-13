import { z } from 'zod';

// FONTE UNICA: schemas de delays — espelhado em supabase/functions/automation-executor/_schemas.ts
// Mudou aqui? Mude la tambem. Contract test 74-01 falha se divergirem.

// wait_time: duracao fixa
const waitTimeSchema = z
  .object({
    duration_value: z.number().min(1).optional(),
    duration_unit: z.enum(['seconds', 'minutes', 'hours', 'days']).optional(),
    description: z.string().optional(),
  })
  .passthrough();

// wait_random: duracao aleatoria — aceita min_value/max_value (novo) e min/max (aliases legados)
const waitRandomSchema = z
  .object({
    min_value: z.number().min(0).optional(),
    max_value: z.number().min(1).optional(),
    min: z.number().optional(), // alias legado
    max: z.number().optional(), // alias legado
    duration_unit: z.enum(['seconds', 'minutes', 'hours', 'days']).optional(),
    description: z.string().optional(),
  })
  .passthrough();

// wait_until_time: aguardar ate horario especifico — aceita target_time (novo) e time (alias legado)
const waitUntilTimeSchema = z
  .object({
    target_time: z.string().optional(),
    time: z.string().optional(), // alias legado
    target_date: z.string().optional(),
    timezone: z.string().optional(), // vazio = timezone da org (executor resolve)
    description: z.string().optional(),
  })
  .passthrough();

export const delaySchemas: Record<string, z.ZodTypeAny> = {
  wait_time: waitTimeSchema,
  wait_random: waitRandomSchema,
  wait_until_time: waitUntilTimeSchema,
};

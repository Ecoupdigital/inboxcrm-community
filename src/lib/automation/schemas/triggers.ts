import { z } from 'zod';

// FONTE UNICA: schemas de triggers — espelhado em supabase/functions/automation-executor/_schemas.ts
// Mudou aqui? Mude la tambem. Contract test 74-01 falha se divergirem.

const baseTriggerSchema = z
  .object({
    description: z.string().optional(),
  })
  .passthrough();

const newMessageSchema = baseTriggerSchema.extend({
  direction: z.enum(['in', 'out', 'both']).optional(),
  channel: z.string().optional(),
  // Fase 85 Onda 7: from_specific_contact removido — nenhum form oferecia e o dispatcher não filtrava.
});

// Fase 85 Onda 7: deal_created removido (gatilho fantasma — não era criável na UI e nada o disparava).

const dealStageChangeSchema = baseTriggerSchema.extend({
  pipeline_id: z.string().optional(),
  from_stage: z.string().optional(),
  to_stage: z.string().optional(),
});

// Fase 107 O3: filtros opcionais do gatilho deal_outcome. Valores validos de outcome:
// 'won' | 'lost' | '' (sem filtro). String (nao enum) pelo contrato de sentinela '' do
// repo (padrao dealStageChangeSchema); o matcher SQL e o form garantem os valores.
const dealOutcomeSchema = baseTriggerSchema.extend({
  outcome: z.string().optional(),
  pipeline_id: z.string().optional(),
});

// Fase 100-05 TRG-05: filtros de origem/tag eram campos mortos — nenhum form os expunha,
// nenhum trigger dispatcher os lia. new_contact sem filtros (igual manual).
const newContactSchema = baseTriggerSchema; // new_contact sem filtros — Fase 100 TRG-05

const tagAddedSchema = baseTriggerSchema.extend({
  tag_name: z.string().optional(),
});

const scheduledSchema = baseTriggerSchema.extend({
  schedule_type: z.enum(['interval', 'cron', 'specific_time']).optional(),
  interval_minutes: z.number().optional(),
  cron_expression: z.string().optional(),
  specific_time: z.string().optional(),
  timezone: z.string().optional().default('America/Sao_Paulo'),
});

const webhookTriggerSchema = baseTriggerSchema.extend({
  // uuid quando preenchido em runtime; string vazia no defaultConfig (gerado pelo Automations.tsx)
  webhook_id: z.string().optional(),
  webhook_secret: z.string().optional(),
  // Fase 84-01: variáveis do payload registradas via JSON de exemplo (UI)
  payload_variables: z
    .array(
      z.object({
        path: z.string(),
        label: z.string().optional(),
        sample: z.string().optional(),
      })
    )
    .optional(),
});

const manualSchema = baseTriggerSchema;

export const triggerSchemas: Record<string, z.ZodTypeAny> = {
  new_message: newMessageSchema,
  deal_stage_change: dealStageChangeSchema,
  deal_outcome: dealOutcomeSchema,
  new_contact: newContactSchema,
  tag_added: tagAddedSchema,
  scheduled: scheduledSchema,
  webhook: webhookTriggerSchema,
  manual: manualSchema,
};

import { describe, it, expect, vi } from 'vitest';

// CampaignForm.tsx importa o cliente supabase real no top-level, que lança se
// as env vars VITE_SUPABASE_URL/VITE_SUPABASE_ANON_KEY não estiverem setadas
// (não estão no ambiente de teste). Este teste só precisa do `campaignSchema`
// (zod puro) exportado pelo módulo — mock mínimo pra permitir o import sem
// exercitar nenhuma chamada real.
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => ({
      select: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }),
    }),
  },
}));

import { campaignSchema } from './CampaignForm';

const base = {
  name: 'Camp E2E', channel_id: 'ch-cloud-1',
  delay_min_seconds: 5, delay_max_seconds: 15,
  filter_type: 'deals' as const, filter_config: {},
};

describe('campaignSchema (Fase 99 — mensagem condicional ao canal)', () => {
  it('aceita message_template vazio (modo cloud) → handleSubmit chega no onValid', () => {
    // ANTES da fase 99 (min(1)) isto FALHAVA e onValid nunca rodava (bloqueador).
    expect(campaignSchema.safeParse({ ...base, message_template: '' }).success).toBe(true);
  });
  it('aceita o body sintético [template:<name>] da campanha cloud', () => {
    expect(campaignSchema.safeParse({ ...base, message_template: '[template:pedido_ok]' }).success).toBe(true);
  });
  it('aceita mensagem de texto livre (modo UazAPI)', () => {
    expect(campaignSchema.safeParse({ ...base, message_template: 'Olá {{nome}}' }).success).toBe(true);
  });
});

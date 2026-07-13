-- Fase 98 Plano 01: rascunhos do builder de templates do canal oficial (D1-D3 BRIEFING.md).
-- Timestamp 20260707100000 (ultima migration existente antes desta: 20260706180000).
-- Aditiva; NAO aplicar automaticamente em nenhum alvo (SaaS/Pincbar sao owner-gated,
-- ver CLAUDE.md secao "DOIS ALVOS DE DEPLOY" e runbook 98-03-RUNBOOK-MIGRATION.md).

CREATE TABLE IF NOT EXISTS public.whatsapp_cloud_template_drafts_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations_crmecoup(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES public.channels_crmecoup(id) ON DELETE CASCADE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  name TEXT NOT NULL DEFAULT '',
  language TEXT NOT NULL DEFAULT 'pt_BR',
  category TEXT NOT NULL DEFAULT 'MARKETING'
    CHECK (category IN ('MARKETING','UTILITY','AUTHENTICATION')),
  builder_state JSONB NOT NULL DEFAULT '{}'::jsonb,
  schema_version INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_wacl_template_drafts_org_channel
  ON public.whatsapp_cloud_template_drafts_crmecoup(org_id, channel_id);

ALTER TABLE public.whatsapp_cloud_template_drafts_crmecoup ENABLE ROW LEVEL SECURITY;

-- RLS: CRUD por qualquer membro da org (ou super admin via user_has_org_access_crmecoup),
-- diferente de whatsapp_cloud_templates_crmecoup (espelho da Meta, escrita so service_role).
-- Rascunho e dado local nosso, sem chamada a Meta - D2 do BRIEFING.
DROP POLICY IF EXISTS wacl_template_drafts_access ON public.whatsapp_cloud_template_drafts_crmecoup;
CREATE POLICY wacl_template_drafts_access
  ON public.whatsapp_cloud_template_drafts_crmecoup
  FOR ALL TO authenticated
  USING (public.user_has_org_access_crmecoup(auth.uid(), org_id))
  WITH CHECK (public.user_has_org_access_crmecoup(auth.uid(), org_id));

DROP TRIGGER IF EXISTS update_wacl_template_drafts_updated_at ON public.whatsapp_cloud_template_drafts_crmecoup;
CREATE TRIGGER update_wacl_template_drafts_updated_at
  BEFORE UPDATE ON public.whatsapp_cloud_template_drafts_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

COMMENT ON TABLE public.whatsapp_cloud_template_drafts_crmecoup IS
  'Rascunhos do builder de templates do canal oficial (Fase 98): builder_state serializavel (sem File), CRUD por qualquer membro da org (RLS via user_has_org_access_crmecoup), nao sincroniza com a Meta. schema_version tolera mudancas futuras no shape do BuilderState.';
COMMENT ON COLUMN public.whatsapp_cloud_template_drafts_crmecoup.builder_state IS
  'BuilderState serializado (src/lib/wacl-template-builder.ts serializeBuilderState): headerFile/File de carousel omitidos, substituidos por needsHeaderMedia/needsMedia (bool). Hidratar com hydrateBuilderState().';

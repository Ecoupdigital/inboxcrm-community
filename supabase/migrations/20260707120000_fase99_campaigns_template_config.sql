-- Fase 99: campanhas via WhatsApp oficial (Meta Cloud) por template aprovado.
-- Coluna aditiva, nullable. NULL = campanha de texto livre (UazAPI, legado).
-- Shape ({ template: {id,name,language,category,components}, mapping: {...} }):
-- ver src/lib/wacl-template-send.ts (TemplateMapping) e
-- supabase/functions/_shared/wacl-template-send.ts (mirror Deno, Fase 99-01).
-- Aditiva; NAO aplicar automaticamente em nenhum alvo (SaaS/Pincbar sao
-- owner-gated, ver CLAUDE.md secao "DOIS ALVOS DE DEPLOY").

ALTER TABLE public.campaigns_crmecoup
  ADD COLUMN IF NOT EXISTS template_config JSONB;

COMMENT ON COLUMN public.campaigns_crmecoup.template_config IS
  'Fase 99: config de template para campanha oficial (whatsapp_cloud). NULL = campanha de texto livre (UazAPI). Shape: { template: {id, name, language, category, components}, mapping: {headerText?, headerMedia?, body, buttons} }.';

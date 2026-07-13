-- Fase 48-02 — expandir CHECK constraint de ai_tools_crmecoup.category
--
-- Razao: o form CRUD super-admin (UI ManageSystemTools) usa ToolCategorySchema
-- com 7 categorias para alinhar com custom_ai_tools_crmecoup. A constraint
-- original (fase 25-01) so aceitava 4 (crm, communication, task, automation).
-- Sem essa migration, criar tool global com category='integration|data|utility'
-- falha em runtime com violacao de constraint.
--
-- Alinhamento: custom_ai_tools_crmecoup.category aceita
-- ('custom', 'integration', 'data', 'utility') desde 20250128000000. Aqui
-- adicionamos 'integration', 'data', 'utility' a ai_tools_crmecoup. Mantemos
-- 'crm', 'communication', 'task', 'automation' (compat) e omitimos 'custom'
-- (system tools nao se auto-classificam como custom — esse rotulo eh de
-- custom_ai_tools_crmecoup).

BEGIN;

ALTER TABLE ai_tools_crmecoup
  DROP CONSTRAINT IF EXISTS ai_tools_crmecoup_category_check;

ALTER TABLE ai_tools_crmecoup
  ADD CONSTRAINT ai_tools_crmecoup_category_check
  CHECK (category IN (
    'crm',
    'communication',
    'task',
    'automation',
    'integration',
    'data',
    'utility'
  ));

COMMIT;

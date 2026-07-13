BEGIN;

-- Coluna nova: template de mapping para construir output final.
-- NULL = comportamento legacy (retorna ultimo stepResult cru, sem schema validation).
-- JSONB porque pode ser objeto estruturado com {{step_X.field}} embedded, ou string.
ALTER TABLE custom_ai_tools_crmecoup
  ADD COLUMN IF NOT EXISTS output_template jsonb;

COMMENT ON COLUMN custom_ai_tools_crmecoup.output_template IS
  'Template de mapping para output final. Suporta {{step_X_output.field}} via interpolateConfig.
   NULL = retorna ultimo stepResult cru (legacy). Introducido em fase 49-01.';

COMMIT;

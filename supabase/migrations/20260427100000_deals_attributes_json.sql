-- Fase 28-04: descoberto que update_custom_field com target_type='deal' falhava
-- porque deals_crmecoup não tem coluna attributes_json. Adicionar pra paridade
-- com contacts_crmecoup.

ALTER TABLE deals_crmecoup
  ADD COLUMN IF NOT EXISTS attributes_json jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN deals_crmecoup.attributes_json IS
  'Custom fields livre (JSONB merge). Usado por automation node update_custom_field.';

-- =====================================================
-- Fase 27 Plano 05: start_campaign — template flag em campaigns
--
-- Objetivo: permitir que automation node start_campaign clone
-- uma campaign marcada como template e dispare o processamento.
--
-- Truths:
--  - is_template boolean default false
--  - started_by_automation_id uuid (rastreabilidade da clonagem)
--  - Index parcial em is_template pra listagem rápida
-- =====================================================

ALTER TABLE campaigns_crmecoup
  ADD COLUMN IF NOT EXISTS is_template boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS started_by_automation_id uuid
    REFERENCES automations_crmecoup(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_campaigns_template
  ON campaigns_crmecoup(org_id, is_template)
  WHERE is_template = true;

COMMENT ON COLUMN campaigns_crmecoup.is_template IS
  'Quando true, esta campaign é apenas um molde a ser clonado pelo automation node start_campaign. Não é processada diretamente.';

COMMENT ON COLUMN campaigns_crmecoup.started_by_automation_id IS
  'Quando esta campaign foi criada por clonagem via start_campaign, aponta pra automation que gerou.';

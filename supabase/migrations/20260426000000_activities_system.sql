-- =====================================================
-- Fase 27 Plano 04: activities system
--
-- Objetivo: criar tabela crm_activities_crmecoup pra suportar
-- o nó create_activity em automations + timeline UI por
-- contact e deal.
--
-- Truths:
--  - Tabela crm_activities_crmecoup com tipos call/meeting/note/task
--  - Status pending/completed/cancelled
--  - FK pra contacts e deals (ON DELETE CASCADE)
--  - RLS por org_id usando get_current_org_id()
--  - Indexes em contact_id, deal_id e (org_id, due_at)
-- =====================================================

CREATE TABLE IF NOT EXISTS crm_activities_crmecoup (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('call','meeting','note','task')),
  title text NOT NULL,
  description text,
  due_at timestamptz,
  completed_at timestamptz,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','completed','cancelled')),
  assignee_id uuid REFERENCES auth.users(id),
  contact_id uuid REFERENCES contacts_crmecoup(id) ON DELETE CASCADE,
  deal_id uuid REFERENCES deals_crmecoup(id) ON DELETE CASCADE,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_activities_contact
  ON crm_activities_crmecoup(contact_id)
  WHERE contact_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_activities_deal
  ON crm_activities_crmecoup(deal_id)
  WHERE deal_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_activities_org_due
  ON crm_activities_crmecoup(org_id, due_at)
  WHERE due_at IS NOT NULL;

ALTER TABLE crm_activities_crmecoup ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS activities_org_iso ON crm_activities_crmecoup;
CREATE POLICY activities_org_iso ON crm_activities_crmecoup FOR ALL
  USING (org_id = get_current_org_id())
  WITH CHECK (org_id = get_current_org_id());

-- Trigger pra manter updated_at
CREATE OR REPLACE FUNCTION activities_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_activities_updated_at ON crm_activities_crmecoup;
CREATE TRIGGER trg_activities_updated_at
  BEFORE UPDATE ON crm_activities_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION activities_set_updated_at();

COMMENT ON TABLE crm_activities_crmecoup IS
  'Atividades de CRM (calls, meetings, notes, tasks) atreladas a contacts e/ou deals. Criadas via automation node create_activity ou UI manualmente.';

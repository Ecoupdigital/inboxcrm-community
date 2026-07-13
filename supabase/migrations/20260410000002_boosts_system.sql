-- Boosts/Impulsos system
-- Allows bulk execution of automations against selected leads

CREATE TABLE IF NOT EXISTS boosts_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  boost_type TEXT NOT NULL DEFAULT 'automation', -- 'automation' or 'template'
  automation_id UUID REFERENCES automations_crmecoup(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'draft', -- draft, running, paused, completed, failed
  total_leads INT DEFAULT 0,
  processed_leads INT DEFAULT 0,
  successful_leads INT DEFAULT 0,
  failed_leads INT DEFAULT 0,
  config JSONB DEFAULT '{}', -- delay_between_ms, batch_size, etc.
  started_at TIMESTAMP WITH TIME ZONE,
  completed_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

CREATE TABLE IF NOT EXISTS boost_leads_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  boost_id UUID NOT NULL REFERENCES boosts_crmecoup(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending, processing, success, failed, skipped
  error_message TEXT,
  processed_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_boosts_org ON boosts_crmecoup(org_id);
CREATE INDEX IF NOT EXISTS idx_boosts_status ON boosts_crmecoup(status);
CREATE INDEX IF NOT EXISTS idx_boost_leads_boost ON boost_leads_crmecoup(boost_id);
CREATE INDEX IF NOT EXISTS idx_boost_leads_status ON boost_leads_crmecoup(status);

-- RLS
ALTER TABLE boosts_crmecoup ENABLE ROW LEVEL SECURITY;
ALTER TABLE boost_leads_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "boosts_org_select" ON boosts_crmecoup
  FOR SELECT USING (org_id = current_setting('app.current_org_id')::uuid);
CREATE POLICY "boosts_org_insert" ON boosts_crmecoup
  FOR INSERT WITH CHECK (org_id = current_setting('app.current_org_id')::uuid);
CREATE POLICY "boosts_org_update" ON boosts_crmecoup
  FOR UPDATE USING (org_id = current_setting('app.current_org_id')::uuid);
CREATE POLICY "boosts_org_delete" ON boosts_crmecoup
  FOR DELETE USING (org_id = current_setting('app.current_org_id')::uuid);

CREATE POLICY "boost_leads_select" ON boost_leads_crmecoup
  FOR SELECT USING (
    boost_id IN (SELECT id FROM boosts_crmecoup WHERE org_id = current_setting('app.current_org_id')::uuid)
  );
CREATE POLICY "boost_leads_insert" ON boost_leads_crmecoup
  FOR INSERT WITH CHECK (
    boost_id IN (SELECT id FROM boosts_crmecoup WHERE org_id = current_setting('app.current_org_id')::uuid)
  );
CREATE POLICY "boost_leads_update" ON boost_leads_crmecoup
  FOR UPDATE USING (
    boost_id IN (SELECT id FROM boosts_crmecoup WHERE org_id = current_setting('app.current_org_id')::uuid)
  );
CREATE POLICY "boost_leads_delete" ON boost_leads_crmecoup
  FOR DELETE USING (
    boost_id IN (SELECT id FROM boosts_crmecoup WHERE org_id = current_setting('app.current_org_id')::uuid)
  );

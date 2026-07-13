-- Fase 74-07: frequency cap / once-per-contact (atrás de feature flag, default OFF).
-- Aditiva e backward-compat: automações existentes ficam once_per_contact=false.

ALTER TABLE automations_crmecoup
  ADD COLUMN IF NOT EXISTS once_per_contact BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS cooldown_minutes INTEGER; -- NULL = sem cooldown

CREATE TABLE IF NOT EXISTS automation_contact_runs_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  automation_id UUID NOT NULL REFERENCES automations_crmecoup(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES contacts_crmecoup(id) ON DELETE CASCADE,
  run_count INTEGER NOT NULL DEFAULT 1,
  last_run_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (automation_id, contact_id)
);
CREATE INDEX IF NOT EXISTS idx_acr_lookup ON automation_contact_runs_crmecoup(automation_id, contact_id);

ALTER TABLE automation_contact_runs_crmecoup ENABLE ROW LEVEL SECURITY;

-- RLS pela convenção do projeto (sem GUC): acesso por org via helper.
DROP POLICY IF EXISTS acr_org_isolation ON automation_contact_runs_crmecoup;
CREATE POLICY acr_org_isolation ON automation_contact_runs_crmecoup
  USING (user_has_org_access_crmecoup(auth.uid(), org_id));

-- Função de checagem: sem dados cross-org (recebe ids), mas lockdown defense-in-depth.
CREATE OR REPLACE FUNCTION automation_can_run_for_contact(
  p_automation_id UUID, p_contact_id UUID, p_once BOOLEAN, p_cooldown INT
) RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_last TIMESTAMPTZ;
BEGIN
  IF p_contact_id IS NULL THEN RETURN true; END IF;
  SELECT last_run_at INTO v_last FROM automation_contact_runs_crmecoup
    WHERE automation_id = p_automation_id AND contact_id = p_contact_id;
  IF v_last IS NULL THEN RETURN true; END IF;
  IF p_once THEN RETURN false; END IF;
  IF p_cooldown IS NOT NULL AND v_last > now() - make_interval(mins => p_cooldown) THEN RETURN false; END IF;
  RETURN true;
END; $$;

REVOKE EXECUTE ON FUNCTION automation_can_run_for_contact(UUID, UUID, BOOLEAN, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION automation_can_run_for_contact(UUID, UUID, BOOLEAN, INT) TO authenticated, service_role;

-- Upsert atômico do run por contato (incremento sem race).
CREATE OR REPLACE FUNCTION record_automation_contact_run(
  p_org_id UUID, p_automation_id UUID, p_contact_id UUID
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_contact_id IS NULL THEN RETURN; END IF;
  INSERT INTO automation_contact_runs_crmecoup (org_id, automation_id, contact_id, run_count, last_run_at)
  VALUES (p_org_id, p_automation_id, p_contact_id, 1, now())
  ON CONFLICT (automation_id, contact_id)
  DO UPDATE SET run_count = automation_contact_runs_crmecoup.run_count + 1, last_run_at = now();
END; $$;

REVOKE EXECUTE ON FUNCTION record_automation_contact_run(UUID, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION record_automation_contact_run(UUID, UUID, UUID) TO authenticated, service_role;

COMMENT ON TABLE automation_contact_runs_crmecoup IS
  'Fase 74-07: estado de dedup por (automação, contato) para frequency cap. Flag automation_frequency_cap.';

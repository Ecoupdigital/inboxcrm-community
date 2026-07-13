-- Hotfix onda 5 (revisor): guard de org nas 2 RPCs de frequency cap (74-07).
-- Defense-in-depth: derivam a org da automação e validam acesso quando chamadas por
-- usuário JWT (service role / executor bypassa via auth.uid() IS NULL). record_* passa
-- a usar a org DERIVADA (ignora p_org_id forjável). Backward-compat: executor inalterado.

CREATE OR REPLACE FUNCTION automation_can_run_for_contact(p_automation_id UUID, p_contact_id UUID, p_once BOOLEAN, p_cooldown INT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_last TIMESTAMPTZ; v_org UUID;
BEGIN
  IF p_contact_id IS NULL THEN RETURN true; END IF;
  SELECT org_id INTO v_org FROM automations_crmecoup WHERE id = p_automation_id;
  IF v_org IS NOT NULL AND auth.uid() IS NOT NULL AND NOT user_has_org_access_crmecoup(auth.uid(), v_org) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';
  END IF;
  SELECT last_run_at INTO v_last FROM automation_contact_runs_crmecoup WHERE automation_id=p_automation_id AND contact_id=p_contact_id;
  IF v_last IS NULL THEN RETURN true; END IF;
  IF p_once THEN RETURN false; END IF;
  IF p_cooldown IS NOT NULL AND v_last > now() - make_interval(mins => p_cooldown) THEN RETURN false; END IF;
  RETURN true;
END; $$;

CREATE OR REPLACE FUNCTION record_automation_contact_run(p_org_id UUID, p_automation_id UUID, p_contact_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_org UUID;
BEGIN
  IF p_contact_id IS NULL THEN RETURN; END IF;
  SELECT org_id INTO v_org FROM automations_crmecoup WHERE id = p_automation_id;
  IF v_org IS NULL THEN RETURN; END IF;
  IF auth.uid() IS NOT NULL AND NOT user_has_org_access_crmecoup(auth.uid(), v_org) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';
  END IF;
  INSERT INTO automation_contact_runs_crmecoup (org_id, automation_id, contact_id, run_count, last_run_at)
  VALUES (v_org, p_automation_id, p_contact_id, 1, now())
  ON CONFLICT (automation_id, contact_id) DO UPDATE SET run_count = automation_contact_runs_crmecoup.run_count + 1, last_run_at = now();
END; $$;

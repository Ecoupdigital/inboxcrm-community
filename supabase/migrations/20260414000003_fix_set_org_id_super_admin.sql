-- Fix: super admins can switch to any organization (not just their memberships)
CREATE OR REPLACE FUNCTION public.set_current_org_id(org_id_param uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  -- Super admins podem acessar qualquer organização
  IF NOT user_has_org_access_crmecoup(auth.uid(), org_id_param)
     AND NOT is_super_admin_crmecoup(auth.uid()) THEN
    RAISE EXCEPTION 'User does not have access to organization';
  END IF;

  INSERT INTO user_context_crmecoup (user_id, current_org_id, updated_at)
  VALUES (auth.uid(), org_id_param, NOW())
  ON CONFLICT (user_id)
  DO UPDATE SET
    current_org_id = org_id_param,
    updated_at = NOW();
END;
$$;

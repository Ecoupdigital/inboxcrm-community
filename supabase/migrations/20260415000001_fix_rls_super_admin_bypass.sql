-- CRITICAL FIX: Super admins bypass RLS on ALL tables
-- These two functions are used in RLS policies of 20+ tables.
-- Without super_admin check, super admins get 403 on tables where
-- they have no membership.

-- FIX 1: user_has_org_access — used in SELECT policies
CREATE OR REPLACE FUNCTION public.user_has_org_access_crmecoup(user_id uuid, org_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.memberships_crmecoup
    WHERE memberships_crmecoup.user_id = user_has_org_access_crmecoup.user_id
    AND memberships_crmecoup.org_id = user_has_org_access_crmecoup.org_id
  )
  OR is_super_admin_crmecoup(user_has_org_access_crmecoup.user_id);
$$;

-- FIX 2: user_has_org_role — used in INSERT/UPDATE/DELETE policies
CREATE OR REPLACE FUNCTION public.user_has_org_role_crmecoup(org_id_param uuid, allowed_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT is_super_admin_crmecoup(auth.uid())
  OR EXISTS (
    SELECT 1 FROM memberships_crmecoup
    WHERE org_id = org_id_param
    AND user_id = auth.uid()
    AND role = ANY(allowed_roles)
  );
$$;

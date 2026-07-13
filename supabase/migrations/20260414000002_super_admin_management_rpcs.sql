-- RPCs for super admin management UI
-- Both use SECURITY DEFINER + is_super_admin_crmecoup check

CREATE OR REPLACE FUNCTION list_super_admins_crmecoup()
RETURNS TABLE (
  id uuid,
  user_id uuid,
  is_active boolean,
  permissions jsonb,
  created_at timestamptz,
  created_by uuid,
  last_login_at timestamptz,
  notes text,
  email text,
  full_name text
)
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT
    sa.id,
    sa.user_id,
    sa.is_active,
    sa.permissions,
    sa.created_at,
    sa.created_by,
    sa.last_login_at,
    sa.notes,
    u.email::text,
    COALESCE(
      (u.raw_user_meta_data->>'full_name')::text,
      (u.raw_user_meta_data->>'name')::text,
      p.nome,
      u.email::text
    ) as full_name
  FROM super_admins_crmecoup sa
  JOIN auth.users u ON sa.user_id = u.id
  LEFT JOIN profiles_crmecoup p ON p.user_id = sa.user_id
  WHERE is_super_admin_crmecoup(auth.uid())
  ORDER BY sa.created_at;
$$;

CREATE OR REPLACE FUNCTION find_user_by_email_crmecoup(target_email text)
RETURNS TABLE (user_id uuid, email text, full_name text)
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT
    u.id as user_id,
    u.email::text,
    COALESCE(
      (u.raw_user_meta_data->>'full_name')::text,
      (u.raw_user_meta_data->>'name')::text,
      u.email::text
    ) as full_name
  FROM auth.users u
  WHERE u.email = target_email
    AND is_super_admin_crmecoup(auth.uid());
$$;

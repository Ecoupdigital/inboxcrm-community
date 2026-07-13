-- Fix: super admins get all permissions even without org membership
CREATE OR REPLACE FUNCTION public.get_user_permissions_crmecoup(user_id uuid, org_id uuid)
 RETURNS TABLE(permission_name text, category text, granted_via text)
 LANGUAGE sql
 SECURITY DEFINER
AS $$
    -- Super admin tem todas as permissões
    SELECT
        p.name as permission_name,
        p.category,
        'super_admin' as granted_via
    FROM public.permissions_crmecoup p
    WHERE is_super_admin_crmecoup(get_user_permissions_crmecoup.user_id)

    UNION

    -- Owner tem todas as permissões
    SELECT
        p.name as permission_name,
        p.category,
        'owner' as granted_via
    FROM public.permissions_crmecoup p
    WHERE EXISTS (
        SELECT 1 FROM public.memberships_crmecoup
        WHERE memberships_crmecoup.user_id = get_user_permissions_crmecoup.user_id
        AND memberships_crmecoup.org_id = get_user_permissions_crmecoup.org_id
        AND role = 'owner'
    )

    UNION

    -- Permissões via role personalizada
    SELECT
        p.name as permission_name,
        p.category,
        'custom_role' as granted_via
    FROM public.memberships_crmecoup m
    JOIN public.role_permissions_crmecoup rp ON m.custom_role_id = rp.role_id
    JOIN public.permissions_crmecoup p ON rp.permission_id = p.id
    WHERE m.user_id = get_user_permissions_crmecoup.user_id
    AND m.org_id = get_user_permissions_crmecoup.org_id
    AND m.custom_role_id IS NOT NULL

    UNION

    -- Permissões via role legacy
    SELECT
        p.name as permission_name,
        p.category,
        'legacy_role' as granted_via
    FROM public.memberships_crmecoup m
    JOIN public.user_roles_crmecoup r ON r.name =
        CASE
            WHEN m.role = 'admin' THEN 'administrator'
            WHEN m.role = 'agent' THEN 'agent_full'
            ELSE m.role
        END
    JOIN public.role_permissions_crmecoup rp ON r.id = rp.role_id
    JOIN public.permissions_crmecoup p ON rp.permission_id = p.id
    WHERE m.user_id = get_user_permissions_crmecoup.user_id
    AND m.org_id = get_user_permissions_crmecoup.org_id
    AND m.custom_role_id IS NULL

    UNION

    -- Permissões individuais concedidas
    SELECT
        p.name as permission_name,
        p.category,
        'individual' as granted_via
    FROM public.user_permissions_crmecoup up
    JOIN public.permissions_crmecoup p ON up.permission_id = p.id
    WHERE up.user_id = get_user_permissions_crmecoup.user_id
    AND up.org_id = get_user_permissions_crmecoup.org_id
    AND up.granted = true;
$$;

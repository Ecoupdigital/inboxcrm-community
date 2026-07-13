-- SECURITY: caller-guard em get_user_permissions_crmecoup (info-disclosure de permissoes).
--
-- A funcao e SECURITY DEFINER (bypassa RLS), LANGUAGE sql, e TINHA EXECUTE pra PUBLIC/anon e
-- ZERO checagem de caller. Qualquer um (inclusive anon) podia chamar
--   get_user_permissions_crmecoup(<qualquer user_id>, <qualquer org_id>)
-- e enumerar o conjunto de permissoes daquele usuario naquela org (revela estrutura de papeis,
-- quem e owner/admin, etc). Provado ao vivo em PROD (RED): chamada sem auth retornou 37 linhas.
--
-- Fix (risco minimo): a logica do UNION fica IDENTICA, so embrulhada num subselect com um WHERE
-- de autorizacao no nivel de fora. Caller so ve resultado se:
--   • estiver autenticado (auth.uid() NAO nulo)  -> bloqueia anon; e
--   • consultar as PROPRIAS permissoes (user_id = auth.uid())  -> caso real do frontend
--     (usePermissions.ts passa user.id do proprio usuario), OU
--   • tiver acesso aquela org (membership na org OU super_admin) -> permite admin/colega da
--     mesma org ver permissoes de um membro, e super_admin ver tudo.
-- Caso nao-autorizado retorna ZERO linhas (sem vazamento; o frontend ja trata data vazio como
-- "sem permissoes"). Nenhuma funcao SQL/policy/edge chama esta funcao (so o frontend), entao o
-- guard nao quebra fluxo interno. Validado red/green contra PROD (tx+rollback):
--   RED anon=37 -> GREEN anon=0, GREEN own-user=37 (preservado), GREEN cross-user-outsider=0.
--
-- Tambem endurece a ACL: remove EXECUTE de PUBLIC/anon, concede so a authenticated/service_role
-- (defesa em profundidade alem do guard interno). Adiciona SET search_path = public (hardening
-- padrao de SECURITY DEFINER).

CREATE OR REPLACE FUNCTION public.get_user_permissions_crmecoup(user_id uuid, org_id uuid)
 RETURNS TABLE(permission_name text, category text, granted_via text)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path = public
AS $function$
  SELECT q.permission_name, q.category, q.granted_via
  FROM (
    SELECT p.name, p.category, 'super_admin'
    FROM public.permissions_crmecoup p
    WHERE public.is_super_admin_crmecoup(get_user_permissions_crmecoup.user_id)

    UNION

    SELECT p.name, p.category, 'owner'
    FROM public.permissions_crmecoup p
    WHERE EXISTS (
        SELECT 1 FROM public.memberships_crmecoup
        WHERE memberships_crmecoup.user_id = get_user_permissions_crmecoup.user_id
        AND memberships_crmecoup.org_id = get_user_permissions_crmecoup.org_id
        AND role = 'owner'
    )

    UNION

    -- F2: custom role precisa ser system OU da mesma org da membership
    SELECT p.name, p.category, 'custom_role'
    FROM public.memberships_crmecoup m
    JOIN public.user_roles_crmecoup ur
      ON ur.id = m.custom_role_id
     AND (ur.is_system = true OR ur.org_id = m.org_id)
    JOIN public.role_permissions_crmecoup rp ON rp.role_id = m.custom_role_id
    JOIN public.permissions_crmecoup p ON rp.permission_id = p.id
    WHERE m.user_id = get_user_permissions_crmecoup.user_id
    AND m.org_id = get_user_permissions_crmecoup.org_id
    AND m.custom_role_id IS NOT NULL

    UNION

    -- F3a: legacy so por system role
    SELECT p.name, p.category, 'legacy_role'
    FROM public.memberships_crmecoup m
    JOIN public.user_roles_crmecoup r
      ON r.is_system = true
     AND r.name = CASE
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

    SELECT p.name, p.category, 'individual'
    FROM public.user_permissions_crmecoup up
    JOIN public.permissions_crmecoup p ON up.permission_id = p.id
    WHERE up.user_id = get_user_permissions_crmecoup.user_id
    AND up.org_id = get_user_permissions_crmecoup.org_id
    AND up.granted = true
  ) q(permission_name, category, granted_via)
  WHERE auth.uid() IS NOT NULL
    AND (
      get_user_permissions_crmecoup.user_id = auth.uid()
      OR public.user_has_org_access_crmecoup(auth.uid(), get_user_permissions_crmecoup.org_id)
    );
$function$;

-- ACL: remove EXECUTE de PUBLIC/anon, concede so a authenticated/service_role.
REVOKE ALL ON FUNCTION public.get_user_permissions_crmecoup(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_user_permissions_crmecoup(uuid, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_user_permissions_crmecoup(uuid, uuid) TO authenticated, service_role;

-- SECURITY (sweep a50): fecha count_tasks_by_status (read-leak cross-org) e find_user_by_email
-- (enumeracao de usuarios por email).
--
--   • count_tasks_by_status(p_org_id) — SECURITY DEFINER, SEM guard. Retorna a contagem de tasks
--     por status de QUALQUER org (info-disclosure cross-org: quantas tasks/quais status uma org tem).
--     Sibling exato de get_overdue_tasks (corrigido em #264). => mesmo caller-guard.
--   • find_user_by_email(p_email) — SECURITY DEFINER, SEM guard. Retorna o id (auth.users) de um
--     email. Primitiva de ENUMERACAO: anon/authenticated podia checar se um email tem conta e pegar
--     o UUID. Os unicos callers sao 3 edge functions ADMIN que usam service role (admin-reseller-
--     create, admin-create-organization, create-user). => so service_role; sem vetor anon/auth.
--
-- count_tasks_by_status: guard espelha #264 (anon ou cross-org -> RAISE forbidden); REVOKE anon,
-- GRANT authenticated/service_role. find_user_by_email: REVOKE anon+authenticated, GRANT service_role.
-- Validado red/green contra PROD (tx+rollback) por RAISE + has_function_privilege.

CREATE OR REPLACE FUNCTION public.count_tasks_by_status(p_org_id uuid)
 RETURNS TABLE(status text, count bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.user_has_org_access_crmecoup(auth.uid(), p_org_id) THEN
    RAISE EXCEPTION 'forbidden: no access to org' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    t.status,
    COUNT(*)::BIGINT
  FROM public.tasks_crmecoup t
  WHERE t.org_id = p_org_id
  GROUP BY t.status;
END;
$function$;

REVOKE ALL ON FUNCTION public.count_tasks_by_status(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.count_tasks_by_status(uuid) TO authenticated, service_role;

-- find_user_by_email: primitiva admin-only (callers usam service role). Sem vetor anon/authenticated.
REVOKE ALL ON FUNCTION public.find_user_by_email(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.find_user_by_email(text) TO service_role;

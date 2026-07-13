-- Fase 74-03: série temporal de execuções por automação (exclui simulações).
-- Lockdown de segurança: SECURITY DEFINER + guard por user_has_org_access (sem GUC),
-- REVOKE de PUBLIC/anon, GRANT só a authenticated/service_role.

CREATE OR REPLACE FUNCTION public.get_automation_daily_stats(
  p_automation_id uuid,
  p_days int DEFAULT 30
)
RETURNS TABLE (
  day date,
  total bigint,
  completed bigint,
  failed bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id uuid;
BEGIN
  -- org da automação (fonte confiável para o check de acesso)
  SELECT a.org_id INTO v_org_id
  FROM public.automations_crmecoup a
  WHERE a.id = p_automation_id;

  IF v_org_id IS NULL THEN
    RETURN; -- automação inexistente: nada a retornar
  END IF;

  -- auth.uid() IS NULL = service_role (sem JWT) → bypass de autorização.
  -- usuário autenticado → exige acesso à org da automação.
  IF auth.uid() IS NOT NULL AND NOT public.user_has_org_access_crmecoup(auth.uid(), v_org_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    date_trunc('day', e.started_at)::date AS day,
    count(*)::bigint AS total,
    count(*) FILTER (WHERE e.status = 'completed')::bigint AS completed,
    count(*) FILTER (WHERE e.status = 'failed')::bigint AS failed
  FROM public.automation_executions_crmecoup e
  WHERE e.automation_id = p_automation_id
    AND e.is_simulation = false
    AND e.started_at >= (now() - make_interval(days => GREATEST(p_days, 1)))
  GROUP BY 1
  ORDER BY 1;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_automation_daily_stats(uuid, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_automation_daily_stats(uuid, int) TO authenticated, service_role;

COMMENT ON FUNCTION public.get_automation_daily_stats(uuid, int) IS
  'Fase 74-03: execuções/sucessos/falhas por dia (exclui simulações). Guard por org.';

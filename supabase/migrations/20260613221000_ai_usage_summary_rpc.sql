-- Fase 75-03: RPC de agregação de uso/custos de IA para o dashboard.
-- LOCKDOWN (padrão das ondas anteriores): SECURITY DEFINER + service_role por claim JWT
-- (NUNCA por auth.uid() IS NULL — anon também é null, vazou na onda 3) + user_has_org_access.
-- NOTA: ai_execution_logs_crmecoup NÃO tem coluna de agente; breakdown "por agente" exigiria
-- join frágil por node_id. Esta RPC entrega dia/provider/model (sólido).

CREATE OR REPLACE FUNCTION public.ai_usage_summary(
  p_org_id uuid,
  p_from   timestamptz DEFAULT (now() - interval '30 days'),
  p_to     timestamptz DEFAULT now()
)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_is_service_role boolean;
  v_result jsonb;
BEGIN
  v_is_service_role := (current_setting('request.jwt.claims', true)::json ->> 'role' = 'service_role');
  IF NOT v_is_service_role THEN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
    IF NOT public.user_has_org_access_crmecoup(auth.uid(), p_org_id) THEN
      RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT jsonb_build_object(
    'totals', (SELECT jsonb_build_object(
        'tokens', COALESCE(SUM(tokens_used),0),
        'cost_usd', COALESCE(SUM(cost_usd),0),
        'calls', COUNT(*),
        'avg_latency_ms', COALESCE(ROUND(AVG(latency_ms)),0))
      FROM ai_execution_logs_crmecoup
      WHERE org_id = p_org_id AND created_at >= p_from AND created_at <= p_to),
    'by_day', (SELECT COALESCE(jsonb_agg(
          jsonb_build_object('day', day, 'tokens', tokens, 'cost_usd', cost, 'calls', calls)
          ORDER BY day), '[]'::jsonb) FROM (
        SELECT date_trunc('day', created_at)::date AS day,
          SUM(tokens_used) AS tokens, SUM(cost_usd) AS cost, COUNT(*) AS calls
        FROM ai_execution_logs_crmecoup
        WHERE org_id = p_org_id AND created_at >= p_from AND created_at <= p_to
        GROUP BY 1) s),
    'by_provider_model', (SELECT COALESCE(jsonb_agg(
          jsonb_build_object('provider', provider, 'model', model, 'tokens', tokens, 'cost_usd', cost, 'calls', calls)
          ORDER BY cost DESC), '[]'::jsonb) FROM (
        SELECT provider, model,
          SUM(tokens_used) AS tokens, SUM(cost_usd) AS cost, COUNT(*) AS calls
        FROM ai_execution_logs_crmecoup
        WHERE org_id = p_org_id AND created_at >= p_from AND created_at <= p_to
        GROUP BY provider, model) s)
  ) INTO v_result;
  RETURN v_result;
END; $$;

REVOKE EXECUTE ON FUNCTION public.ai_usage_summary(uuid, timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ai_usage_summary(uuid, timestamptz, timestamptz) TO authenticated, service_role;

COMMENT ON FUNCTION public.ai_usage_summary(uuid, timestamptz, timestamptz) IS
  'Fase 75-03: agrega tokens/custo/latência de ai_execution_logs por dia/provider/model. Lockdown por org.';

-- =====================================================================
-- Fase 24 Plano 24-08: v_admin_reseller_mrr_monthly
-- Materialized view agregando MRR + churn dos resellers por mes.
-- Fonte: reseller_master_payments_crmecoup + organizations_crmecoup.
--
-- Colunas:
--   month            DATE      - primeiro dia do mes (date_trunc)
--   mrr_cents        BIGINT    - soma de value_cents dos payments CONFIRMED/RECEIVED
--   reseller_count   INT       - resellers ativos no fim do mes
--   new_count        INT       - resellers criados no mes (created_at)
--   churned_count    INT       - resellers que transicionaram pra canceled no mes (updated_at)
--   churn_rate       NUMERIC   - churned_count / reseller_count (0..1)
--
-- UNIQUE INDEX em (month) pra permitir REFRESH CONCURRENTLY.
-- Refresh inicial bloqueante; refresh diario via pg_cron (migration 20260418180001).
-- RPC get_admin_mrr_timeseries(p_months) defense-in-depth: super_admin gate.
-- =====================================================================
BEGIN;

DROP MATERIALIZED VIEW IF EXISTS public.v_admin_reseller_mrr_monthly CASCADE;

CREATE MATERIALIZED VIEW public.v_admin_reseller_mrr_monthly AS
WITH months AS (
  SELECT generate_series(
    date_trunc('month', NOW() - INTERVAL '24 months'),
    date_trunc('month', NOW()),
    INTERVAL '1 month'
  )::date AS month
),
-- Receita recebida por mes (fonte da verdade: reseller_master_payments com status=CONFIRMED/RECEIVED)
mrr_by_month AS (
  SELECT
    date_trunc('month', paid_at)::date AS month,
    SUM(value_cents)::bigint AS mrr_cents,
    COUNT(DISTINCT org_id)::int AS paying_count
  FROM public.reseller_master_payments_crmecoup
  WHERE paid_at IS NOT NULL
    AND status IN ('CONFIRMED', 'RECEIVED')
  GROUP BY 1
),
-- Novos resellers que nasceram no mes (created_at)
new_by_month AS (
  SELECT
    date_trunc('month', created_at)::date AS month,
    COUNT(*)::int AS new_count
  FROM public.organizations_crmecoup
  WHERE org_type = 'reseller'
  GROUP BY 1
),
-- Reseller count ativo no fim do mes (billing_status nao canceled ate o fim do mes,
-- OR canceled mas a transicao aconteceu apos o fim do mes).
active_by_month AS (
  SELECT
    m.month,
    COUNT(*)::int AS reseller_count
  FROM months m
  LEFT JOIN public.organizations_crmecoup o
    ON o.org_type = 'reseller'
   AND o.created_at <= (m.month + INTERVAL '1 month')
   AND (
     COALESCE(o.billing_status, '') <> 'canceled'
     OR o.updated_at > (m.month + INTERVAL '1 month')
   )
  GROUP BY m.month
),
-- Churned no mes: transicao pra canceled. Approximacao via updated_at + billing_status=canceled.
-- Obs: se o mesmo reseller ficou canceled->reactivate->canceled, este count conta a transicao
-- mais recente. Aceito como trade-off (schema nao tem historico de transicoes explicito).
churned_by_month AS (
  SELECT
    date_trunc('month', updated_at)::date AS month,
    COUNT(*)::int AS churned_count
  FROM public.organizations_crmecoup
  WHERE org_type = 'reseller' AND billing_status = 'canceled'
  GROUP BY 1
)
SELECT
  m.month,
  COALESCE(mrr.mrr_cents, 0)::bigint AS mrr_cents,
  COALESCE(act.reseller_count, 0)::int AS reseller_count,
  COALESCE(n.new_count, 0)::int AS new_count,
  COALESCE(c.churned_count, 0)::int AS churned_count,
  CASE
    WHEN COALESCE(act.reseller_count, 0) = 0 THEN 0.0::numeric
    ELSE (COALESCE(c.churned_count, 0)::numeric / act.reseller_count::numeric)
  END AS churn_rate
FROM months m
LEFT JOIN mrr_by_month mrr ON mrr.month = m.month
LEFT JOIN active_by_month act ON act.month = m.month
LEFT JOIN new_by_month n ON n.month = m.month
LEFT JOIN churned_by_month c ON c.month = m.month
ORDER BY m.month ASC;

COMMENT ON MATERIALIZED VIEW public.v_admin_reseller_mrr_monthly IS
  'Fase 24-08: MRR + churn mensal dos resellers (last 24 months). Refresh diario 04:30 UTC via pg_cron. UNIQUE INDEX em (month) pra REFRESH CONCURRENTLY.';

-- UNIQUE INDEX obrigatorio pra REFRESH MATERIALIZED VIEW CONCURRENTLY
CREATE UNIQUE INDEX idx_v_admin_reseller_mrr_monthly_month
  ON public.v_admin_reseller_mrr_monthly (month);

-- Grants: materialized view sem RLS nativa. Acesso controlado via RPC super_admin-gated.
REVOKE ALL ON public.v_admin_reseller_mrr_monthly FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.v_admin_reseller_mrr_monthly TO service_role;

-- =====================================================================
-- RPC: get_admin_mrr_timeseries(p_months)
-- Defense-in-depth super_admin gate. Frontend chama via supabase.rpc.
-- =====================================================================
CREATE OR REPLACE FUNCTION public.get_admin_mrr_timeseries(p_months integer DEFAULT 12)
RETURNS TABLE (
  month date,
  mrr_cents bigint,
  reseller_count int,
  new_count int,
  churned_count int,
  churn_rate numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public, pg_catalog
AS $$
BEGIN
  -- Super admin gate (signature: is_super_admin_crmecoup(user_id_param UUID))
  IF NOT public.is_super_admin_crmecoup(auth.uid()) THEN
    RAISE EXCEPTION 'Forbidden: super admin only' USING ERRCODE = '42501';
  END IF;

  -- Clamp p_months entre 1 e 24 (intervalo da view)
  p_months := GREATEST(1, LEAST(24, COALESCE(p_months, 12)));

  RETURN QUERY
    SELECT
      v.month,
      v.mrr_cents,
      v.reseller_count,
      v.new_count,
      v.churned_count,
      v.churn_rate
    FROM public.v_admin_reseller_mrr_monthly v
    WHERE v.month >= date_trunc('month', NOW() - (p_months || ' months')::interval)::date
    ORDER BY v.month ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_mrr_timeseries(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_mrr_timeseries(integer) TO authenticated;

COMMENT ON FUNCTION public.get_admin_mrr_timeseries(integer) IS
  'Fase 24-08: retorna p_months (1..24, default 12) ultimos meses da view v_admin_reseller_mrr_monthly. Gate: super_admin ativo (is_super_admin_crmecoup).';

-- Refresh inicial (bloqueante — primeira carga nao pode ser CONCURRENTLY)
REFRESH MATERIALIZED VIEW public.v_admin_reseller_mrr_monthly;

-- Post-check fail-fast
DO $$
DECLARE
  v_rows int;
  v_idx int;
BEGIN
  SELECT COUNT(*) INTO v_rows FROM public.v_admin_reseller_mrr_monthly;
  IF v_rows < 1 THEN
    RAISE EXCEPTION 'Post-check 24-08 FAIL: esperava >=1 row, got %', v_rows;
  END IF;

  SELECT COUNT(*) INTO v_idx
  FROM pg_indexes
  WHERE schemaname = 'public'
    AND tablename = 'v_admin_reseller_mrr_monthly'
    AND indexname = 'idx_v_admin_reseller_mrr_monthly_month';
  IF v_idx <> 1 THEN
    RAISE EXCEPTION 'Post-check 24-08 FAIL: UNIQUE INDEX nao encontrado (precisa pra CONCURRENTLY)';
  END IF;

  RAISE NOTICE 'v_admin_reseller_mrr_monthly: OK (% rows, UNIQUE INDEX ativo)', v_rows;
END $$;

COMMIT;

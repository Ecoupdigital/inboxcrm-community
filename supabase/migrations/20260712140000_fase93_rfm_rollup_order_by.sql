-- Fase 93 (fix pos-deploy): rfm_rollup ganha ORDER BY contact_id determinístico.
-- =============================================================================================
-- MODULO B2B / PINCBAR-ONLY. NUNCA aplicar no SaaS (YOUR_PROJECT_REF).
-- Aplicar SOMENTE na instancia ExampleCorp (YOUR_PROJECT_REF) via psql + registro em
-- supabase_migrations.schema_migrations (convencao go-forward do INSTALL.md secao 12).
--
-- MOTIVO: o PostgREST da instancia tem db_max_rows=1000. O recompute (edge rfm-recompute)
-- chama .rpc('rfm_rollup') e recebia no maximo 1000 linhas -> com 1341 contatos qualificados,
-- 341 ficavam de fora E os quintis de computePopulationThresholds eram calculados sobre uma
-- populacao truncada (segmentos enviesados). O edge passa a PAGINAR via .range(); para a
-- paginacao ser estavel (sem overlap/gap entre paginas) a RPC precisa de ORDER BY deterministico.
-- Unica mudanca vs 20260712110000: adiciona ORDER BY o.contact_id. Guard/grants identicos.
-- =============================================================================================

CREATE OR REPLACE FUNCTION public.rfm_rollup(
  p_org_id uuid, p_sample_min numeric, p_window_start date
)
RETURNS TABLE(
  contact_id uuid,
  qualified_dates date[],
  frequency_window integer,
  monetary_window numeric,
  orders_count integer
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_is_service boolean;
BEGIN
  -- COALESCE: fora do PostgREST (psql/cron) o claim e NULL; NULL nao pode liberar acesso.
  v_is_service := COALESCE(current_setting('request.jwt.claims', true)::json ->> 'role','') = 'service_role';
  IF NOT v_is_service THEN
    IF auth.uid() IS NULL OR NOT public.user_has_org_access_crmecoup(auth.uid(), p_org_id) THEN
      RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN QUERY
  SELECT o.contact_id,
         array_agg(o.order_date ORDER BY o.order_date)
           FILTER (WHERE o.total > p_sample_min)                                   AS qualified_dates,
         count(*) FILTER (WHERE o.total > p_sample_min AND o.order_date >= p_window_start)::int AS frequency_window,
         COALESCE(sum(o.total) FILTER (WHERE o.total > p_sample_min AND o.order_date >= p_window_start),0) AS monetary_window,
         count(*) FILTER (WHERE o.total > p_sample_min)::int                        AS orders_count
  FROM public.orders_crmecoup o
  WHERE o.org_id = p_org_id
    AND o.status IN ('synced','imported')
    AND o.contact_id IS NOT NULL
  GROUP BY o.contact_id
  HAVING count(*) FILTER (WHERE o.total > p_sample_min) >= 1
  ORDER BY o.contact_id;  -- deterministico: paginacao .range() estavel no edge
END; $$;

REVOKE ALL ON FUNCTION public.rfm_rollup(uuid, numeric, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rfm_rollup(uuid, numeric, date) TO authenticated, service_role;

DO $$
BEGIN
  IF to_regprocedure('public.rfm_rollup(uuid, numeric, date)') IS NULL THEN
    RAISE EXCEPTION 'rfm_rollup nao existe apos replace';
  END IF;
  RAISE NOTICE 'Migration 93-fix OK: rfm_rollup com ORDER BY contact_id';
END $$;

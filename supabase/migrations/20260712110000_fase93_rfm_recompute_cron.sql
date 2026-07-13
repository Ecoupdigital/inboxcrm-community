-- Fase 93 Plano 03: RPC de rollup + cron diario do recompute RFM.
-- MODULO B2B/PINCBAR-ONLY. NUNCA aplicar no SaaS (YOUR_PROJECT_REF).
-- Deploy SO na instancia ExampleCorp (YOUR_PROJECT_REF) via psql + INSERT em
-- schema_migrations, owner-gated (ver 93-06 runbook). Tudo aditivo, dormente
-- ate a flag rfm_engine estar ON numa org (early-exit abaixo).
--
-- Padrao hibrido A+B (gabarito 20260706110000_fase92_omie_reconcile_cron.sql):
-- url de app_config_internal, secret do Vault (cron_secret), net.http_post
-- com header x-cron-secret. Early exit barato: sem nenhuma org com
-- rfm_engine=true, a funcao nao faz nenhuma chamada HTTP.
--
-- Roda 05:30, DEPOIS do import incremental Omie de 93-04 (05:15), pra pedido
-- lancado direto no Omie entrar no calculo RFM do mesmo dia.

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- ============================================================
-- BLOCO 1: RPC de rollup -- agrega pedidos por contato (org+status+corte de
-- amostra+janela). A matematica RFM (score/segmento/ciclo/risco) fica 100%
-- na edge (supabase/functions/_shared/rfm.ts), esta RPC so agrega.
-- ============================================================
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
  HAVING count(*) FILTER (WHERE o.total > p_sample_min) >= 1;
END; $$;

REVOKE ALL ON FUNCTION public.rfm_rollup(uuid, numeric, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rfm_rollup(uuid, numeric, date) TO authenticated, service_role;

COMMENT ON FUNCTION public.rfm_rollup IS
  'Fase 93-03: agrega pedidos synced+imported por contato (corte sample_min, janela p_window_start..hoje) para o recompute RFM. Guard identico ao search_orders 94-02. Matematica fica na edge.';

-- ============================================================
-- BLOCO 2: invoke_rfm_recompute -- hibrido A+B, early-exit por org com a
-- flag rfm_engine ON (organizations_crmecoup.feature_flags jsonb).
-- ============================================================
CREATE OR REPLACE FUNCTION public.invoke_rfm_recompute()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_url text; v_secret text;
BEGIN
  -- Early exit barato: nenhuma org com rfm_engine ON -> nao faz HTTP.
  IF NOT EXISTS (
    SELECT 1 FROM public.organizations_crmecoup
    WHERE feature_flags @> '{"rfm_engine": true}'::jsonb
  ) THEN RETURN; END IF;

  SELECT value INTO v_url FROM app_config_internal WHERE key = 'supabase_url';
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1;
  IF v_url IS NULL OR v_secret IS NULL THEN
    RAISE WARNING 'invoke_rfm_recompute: config ausente (supabase_url ou cron_secret)'; RETURN;
  END IF;

  PERFORM net.http_post(
    url := v_url || '/functions/v1/rfm-recompute',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret', v_secret),
    body := jsonb_build_object('mode','recompute'),
    timeout_milliseconds := 55000
  );
END; $$;

REVOKE EXECUTE ON FUNCTION public.invoke_rfm_recompute() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invoke_rfm_recompute() TO service_role;

-- ============================================================
-- BLOCO 3: Job rfm-recompute-daily (diario, 05:30 -- depois do import
-- incremental Omie de 93-04, que roda 05:15).
-- ============================================================

-- Unschedule idempotente (mesmo padrao de 20260706110000/20260712120000).
DO $$
BEGIN
  PERFORM cron.unschedule('rfm-recompute-daily')
  WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'rfm-recompute-daily');
EXCEPTION
  WHEN others THEN NULL;
END $$;

SELECT cron.schedule(
  'rfm-recompute-daily',
  '30 5 * * *',
  'SELECT public.invoke_rfm_recompute()'
);

-- ============================================================
-- Verificacao pos-install: RPC + funcao + job devem existir e o job ativo.
-- ============================================================
DO $$
DECLARE
  v_active   boolean;
  v_schedule text;
BEGIN
  IF to_regprocedure('public.rfm_rollup(uuid, numeric, date)') IS NULL THEN
    RAISE EXCEPTION 'rfm_rollup nao foi criada';
  END IF;

  IF to_regprocedure('public.invoke_rfm_recompute()') IS NULL THEN
    RAISE EXCEPTION 'invoke_rfm_recompute nao foi criada';
  END IF;

  SELECT active, schedule INTO v_active, v_schedule
  FROM cron.job WHERE jobname = 'rfm-recompute-daily';

  IF v_active IS NULL THEN
    RAISE EXCEPTION 'rfm-recompute-daily job nao foi criado';
  END IF;

  IF NOT v_active THEN
    RAISE EXCEPTION 'rfm-recompute-daily job criado inativo (active=false)';
  END IF;

  RAISE NOTICE 'Migration 93-03 OK: rfm_rollup + invoke_rfm_recompute criadas, job rfm-recompute-daily ativo (schedule=%)', v_schedule;
END $$;

-- ============================================================================
-- Migration: Usage Counters + Enforcement — Fase 22 (Plano 22-02)
-- ============================================================================
-- usage_counters_crmecoup: (org_id, period YYYY-MM, metric) -> value + limit_snapshot
-- quota_warnings_crmecoup: soft warn 80% (dedupe por org/metric/period)
-- check_org_quota: levanta EXCEPTION check_violation se passa 100%, warn se >= 80%
-- Triggers BEFORE INSERT em contacts + channels chamam check + incrementam counter
-- Ref: WL-22-04 / RESEARCH 4
-- ============================================================================

BEGIN;

-- =========================================================
-- Tabela usage_counters_crmecoup
-- =========================================================
CREATE TABLE IF NOT EXISTS public.usage_counters_crmecoup (
  org_id uuid NOT NULL REFERENCES public.organizations_crmecoup(id) ON DELETE CASCADE,
  period char(7) NOT NULL,  -- YYYY-MM
  metric text NOT NULL CHECK (metric IN ('contacts','channels','storage_bytes','client_count')),
  value bigint NOT NULL DEFAULT 0 CHECK (value >= 0),
  limit_snapshot bigint,  -- snapshot do limite no inicio do periodo
  last_updated timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, period, metric)
);

CREATE INDEX IF NOT EXISTS idx_usage_counters_org ON public.usage_counters_crmecoup (org_id, period DESC);

COMMENT ON TABLE public.usage_counters_crmecoup IS 'Fase 22: contadores mensais por org+metric. Atualizados por triggers BEFORE INSERT em contacts/channels + cron storage.';

ALTER TABLE public.usage_counters_crmecoup ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS usage_counters_select_org ON public.usage_counters_crmecoup;
CREATE POLICY usage_counters_select_org
  ON public.usage_counters_crmecoup
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (org_id = (SELECT get_current_org_id()));

DROP POLICY IF EXISTS usage_counters_reseller_children ON public.usage_counters_crmecoup;
CREATE POLICY usage_counters_reseller_children
  ON public.usage_counters_crmecoup
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (org_id IN (SELECT id FROM public.organizations_crmecoup WHERE parent_org_id = (SELECT get_current_org_id())));

DROP POLICY IF EXISTS usage_counters_super_admin ON public.usage_counters_crmecoup;
CREATE POLICY usage_counters_super_admin
  ON public.usage_counters_crmecoup
  AS PERMISSIVE FOR ALL TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()))
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

-- UPDATE/DELETE/INSERT pra authenticated: bloqueado (so service_role via trigger SECURITY DEFINER toca)
DROP POLICY IF EXISTS usage_counters_no_write ON public.usage_counters_crmecoup;
CREATE POLICY usage_counters_no_write
  ON public.usage_counters_crmecoup
  AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (false);

-- =========================================================
-- Tabela quota_warnings_crmecoup
-- =========================================================
CREATE TABLE IF NOT EXISTS public.quota_warnings_crmecoup (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations_crmecoup(id) ON DELETE CASCADE,
  metric text NOT NULL,
  period char(7) NOT NULL,
  current_value bigint NOT NULL,
  limit_value bigint NOT NULL,
  threshold_percent int NOT NULL DEFAULT 80,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, metric, period, threshold_percent)
);

CREATE INDEX IF NOT EXISTS idx_quota_warnings_org ON public.quota_warnings_crmecoup (org_id, created_at DESC);

COMMENT ON TABLE public.quota_warnings_crmecoup IS 'Fase 22: warnings 80% por org+metric+period. Dedup via UNIQUE.';

ALTER TABLE public.quota_warnings_crmecoup ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS quota_warnings_select_org ON public.quota_warnings_crmecoup;
CREATE POLICY quota_warnings_select_org
  ON public.quota_warnings_crmecoup
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (org_id = (SELECT get_current_org_id()));

DROP POLICY IF EXISTS quota_warnings_reseller_children ON public.quota_warnings_crmecoup;
CREATE POLICY quota_warnings_reseller_children
  ON public.quota_warnings_crmecoup
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (org_id IN (SELECT id FROM public.organizations_crmecoup WHERE parent_org_id = (SELECT get_current_org_id())));

DROP POLICY IF EXISTS quota_warnings_super_admin ON public.quota_warnings_crmecoup;
CREATE POLICY quota_warnings_super_admin
  ON public.quota_warnings_crmecoup
  AS PERMISSIVE FOR ALL TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()))
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

-- =========================================================
-- Funcao check_org_quota(org_id, metric, delta)
-- =========================================================
CREATE OR REPLACE FUNCTION public.check_org_quota(
  p_org_id uuid,
  p_metric text,
  p_delta int DEFAULT 1
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_plan_id uuid;
  v_limit bigint;
  v_current bigint;
  v_period char(7);
  v_new_value bigint;
BEGIN
  v_period := to_char(now(), 'YYYY-MM');

  SELECT plan_id INTO v_plan_id FROM public.organizations_crmecoup WHERE id = p_org_id;
  IF v_plan_id IS NULL THEN
    -- Org sem plano (platform root, ou pre-seed) -- nao enforce
    RETURN;
  END IF;

  SELECT (limits_jsonb->>p_metric)::bigint INTO v_limit
    FROM public.plans_ecoup WHERE id = v_plan_id;

  -- NULL limit = unlimited (Unlimited tier)
  IF v_limit IS NULL THEN
    -- incrementa counter mesmo assim pra visibility
    INSERT INTO public.usage_counters_crmecoup(org_id, period, metric, value, last_updated)
    VALUES (p_org_id, v_period, p_metric, p_delta, now())
    ON CONFLICT (org_id, period, metric)
    DO UPDATE SET value = usage_counters_crmecoup.value + EXCLUDED.value, last_updated = now();
    RETURN;
  END IF;

  SELECT COALESCE(value, 0) INTO v_current
    FROM public.usage_counters_crmecoup
    WHERE org_id = p_org_id AND period = v_period AND metric = p_metric;

  v_new_value := COALESCE(v_current, 0) + p_delta;

  -- Hard block 100%
  IF v_new_value > v_limit THEN
    RAISE EXCEPTION 'QUOTA_EXCEEDED: % (current=%, delta=%, limit=%)',
      p_metric, v_current, p_delta, v_limit
      USING ERRCODE = 'check_violation',
            HINT = 'Upgrade plan or wait for next monthly reset';
  END IF;

  -- Soft warn 80% (idempotente via UNIQUE constraint)
  IF v_limit > 0 AND (v_new_value * 100.0 / v_limit) >= 80 THEN
    BEGIN
      INSERT INTO public.quota_warnings_crmecoup(org_id, metric, period, current_value, limit_value, threshold_percent)
      VALUES (p_org_id, p_metric, v_period, v_new_value, v_limit, 80)
      ON CONFLICT (org_id, metric, period, threshold_percent) DO NOTHING;
    EXCEPTION WHEN OTHERS THEN
      -- Warning logging nao deve bloquear operacao
      RAISE WARNING 'quota_warnings INSERT falhou: %', SQLERRM;
    END;
  END IF;

  -- Incrementa counter
  INSERT INTO public.usage_counters_crmecoup(org_id, period, metric, value, limit_snapshot, last_updated)
  VALUES (p_org_id, v_period, p_metric, p_delta, v_limit, now())
  ON CONFLICT (org_id, period, metric)
  DO UPDATE SET
    value = usage_counters_crmecoup.value + EXCLUDED.value,
    limit_snapshot = COALESCE(usage_counters_crmecoup.limit_snapshot, EXCLUDED.limit_snapshot),
    last_updated = now();
END;
$$;

REVOKE ALL ON FUNCTION public.check_org_quota(uuid, text, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_org_quota(uuid, text, int) TO authenticated, service_role;

-- =========================================================
-- Trigger: BEFORE INSERT em contacts_crmecoup
-- =========================================================
CREATE OR REPLACE FUNCTION public.contacts_quota_check_trigger()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  -- Envelope defensivo: check_org_quota pode levantar EXCEPTION (hard block) -- esse eh o comportamento desejado
  PERFORM public.check_org_quota(NEW.org_id, 'contacts', 1);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tg_contacts_quota_check ON public.contacts_crmecoup;
CREATE TRIGGER tg_contacts_quota_check
  BEFORE INSERT ON public.contacts_crmecoup
  FOR EACH ROW EXECUTE FUNCTION public.contacts_quota_check_trigger();

-- =========================================================
-- Trigger: BEFORE INSERT em channels_crmecoup
-- =========================================================
CREATE OR REPLACE FUNCTION public.channels_quota_check_trigger()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM public.check_org_quota(NEW.org_id, 'channels', 1);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tg_channels_quota_check ON public.channels_crmecoup;
CREATE TRIGGER tg_channels_quota_check
  BEFORE INSERT ON public.channels_crmecoup
  FOR EACH ROW EXECUTE FUNCTION public.channels_quota_check_trigger();

-- Post-check
DO $$
DECLARE v_tables int; v_funcs int; v_triggers int;
BEGIN
  SELECT count(*) INTO v_tables FROM information_schema.tables
    WHERE table_schema='public'
      AND table_name IN ('usage_counters_crmecoup','quota_warnings_crmecoup');
  IF v_tables <> 2 THEN RAISE EXCEPTION 'Post-check: esperava 2 tabelas, encontrou %', v_tables; END IF;

  SELECT count(*) INTO v_funcs FROM pg_proc
    WHERE proname IN ('check_org_quota','contacts_quota_check_trigger','channels_quota_check_trigger');
  IF v_funcs < 3 THEN RAISE EXCEPTION 'Post-check: esperava 3 funcoes, encontrou %', v_funcs; END IF;

  SELECT count(*) INTO v_triggers FROM pg_trigger
    WHERE tgname IN ('tg_contacts_quota_check','tg_channels_quota_check');
  IF v_triggers <> 2 THEN RAISE EXCEPTION 'Post-check: esperava 2 triggers, encontrou %', v_triggers; END IF;

  RAISE NOTICE 'Post-check 22-02 migration 2 (counters + enforcement): OK';
END $$;

COMMIT;

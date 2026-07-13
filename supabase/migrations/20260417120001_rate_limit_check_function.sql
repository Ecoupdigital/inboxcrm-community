-- ============================================================================
-- Migration: check_rate_limit() -- Fase 21
-- ============================================================================
-- Atomico via INSERT ... ON CONFLICT DO UPDATE + RETURNING.
-- 1 roundtrip do Edge Function. RESEARCH 2.3.
-- Retorna (allowed bool, remaining int, reset_at timestamptz).
-- Ref: WL-21-05
-- ============================================================================

CREATE OR REPLACE FUNCTION public.check_rate_limit(
  p_org_id uuid,
  p_endpoint text,
  p_limit int,
  p_window_seconds int DEFAULT 60
)
RETURNS TABLE(allowed bool, remaining int, reset_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_bucket timestamptz;
  v_count int;
BEGIN
  -- Truncar ao inicio da janela (janelas de 1 min quando p_window_seconds=60)
  v_bucket := date_trunc('minute', now());

  -- Upsert atomico: incrementa counter se bucket ja existe, senao cria.
  INSERT INTO public.rate_limit_counters_crmecoup (org_id, endpoint, bucket_start, count)
  VALUES (p_org_id, p_endpoint, v_bucket, 1)
  ON CONFLICT (org_id, endpoint, bucket_start) DO UPDATE
    SET count = public.rate_limit_counters_crmecoup.count + 1
  RETURNING public.rate_limit_counters_crmecoup.count INTO v_count;

  RETURN QUERY SELECT
    v_count <= p_limit,
    GREATEST(0, p_limit - v_count),
    v_bucket + (p_window_seconds || ' seconds')::interval;
END;
$$;

COMMENT ON FUNCTION public.check_rate_limit IS
  'Rate limit atomico por (org, endpoint, janela 1min). Retorna allowed/remaining/reset_at. RESEARCH 2.3.';

-- Somente service_role executa (Edge Functions via supabaseAdmin)
REVOKE ALL ON FUNCTION public.check_rate_limit(uuid, text, int, int) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.check_rate_limit(uuid, text, int, int) FROM anon;
REVOKE ALL ON FUNCTION public.check_rate_limit(uuid, text, int, int) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.check_rate_limit(uuid, text, int, int) TO service_role;

-- ============================================================================
-- Migration: Org Usage Materialized View — Fase 21
-- ============================================================================
-- Agregacoes por org: msgs 30d, api calls 24h, contacts, deals, campanhas,
-- storage aprox (via org_id prefix em storage.objects.name).
-- Refresh 1h via pg_cron CONCURRENTLY (nao bloqueia leitura).
-- Ref: WL-21-08 / RESEARCH 3.7
-- Data: 2026-04-17
-- ============================================================================

BEGIN;

-- Idempotent drop (permite re-aplicar)
DROP MATERIALIZED VIEW IF EXISTS public.v_org_usage_crmecoup CASCADE;

CREATE MATERIALIZED VIEW public.v_org_usage_crmecoup AS
SELECT
  o.id AS org_id,
  o.name AS org_name,
  o.created_at AS org_created_at,

  -- contacts total
  COALESCE((
    SELECT count(*) FROM public.contacts_crmecoup WHERE org_id = o.id
  ), 0)::bigint AS contacts_total,

  -- deals ativos (com stage atribuido)
  COALESCE((
    SELECT count(*) FROM public.deals_crmecoup
    WHERE org_id = o.id
    AND stage_id IS NOT NULL
  ), 0)::bigint AS deals_active,

  -- msgs outbound 30d (envios whatsapp/ig)
  COALESCE((
    SELECT count(*) FROM public.messages_crmecoup
    WHERE org_id = o.id
    AND direction = 'out'
    AND created_at >= now() - interval '30 days'
  ), 0)::bigint AS msgs_out_30d,

  -- msgs inbound 30d (recebidas)
  COALESCE((
    SELECT count(*) FROM public.messages_crmecoup
    WHERE org_id = o.id
    AND direction = 'in'
    AND created_at >= now() - interval '30 days'
  ), 0)::bigint AS msgs_in_30d,

  -- msgs AI (ai_conversation_history) 30d
  COALESCE((
    SELECT count(*) FROM public.ai_conversation_history_crmecoup
    WHERE org_id = o.id
    AND created_at >= now() - interval '30 days'
  ), 0)::bigint AS msgs_ai_30d,

  -- api calls 24h (soma de rate_limit_counters de todas endpoints/buckets)
  COALESCE((
    SELECT sum(count)::bigint FROM public.rate_limit_counters_crmecoup
    WHERE org_id = o.id
    AND bucket_start >= now() - interval '24 hours'
  ), 0)::bigint AS api_calls_24h,

  -- campanhas criadas 30d
  COALESCE((
    SELECT count(*) FROM public.campaigns_crmecoup
    WHERE org_id = o.id
    AND created_at >= now() - interval '30 days'
  ), 0)::bigint AS campaigns_30d,

  -- storage aprox: soma de tamanhos de arquivos em bucket media-files
  -- cujo nome comeca com o uuid da org (convencao media/<org_id>/...)
  -- Storage residual de paths legados (whatsapp/full/*) nao entra — heuristica
  -- aceita por RESEARCH 3.7 ("aproximado").
  COALESCE((
    SELECT sum((so.metadata->>'size')::bigint)
    FROM storage.objects so
    WHERE so.bucket_id = 'media-files'
    AND so.name LIKE '%/' || o.id::text || '/%'
  ), 0)::bigint AS storage_bytes,

  now() AS refreshed_at
FROM public.organizations_crmecoup o
WHERE o.name NOT LIKE '\_Quarantine%' ESCAPE '\';

-- INDEX UNIQUE em (org_id) — obrigatorio pra REFRESH CONCURRENTLY
CREATE UNIQUE INDEX idx_v_org_usage_org_id
  ON public.v_org_usage_crmecoup (org_id);

COMMENT ON MATERIALIZED VIEW public.v_org_usage_crmecoup IS
  'Agregacoes de uso por org. Refresh 1h via pg_cron CONCURRENTLY. WL-21-08.';

-- Grants: REVOKE de anon, so authenticated le via RPC get_org_usage (SEC DEF)
GRANT SELECT ON public.v_org_usage_crmecoup TO authenticated;
REVOKE ALL ON public.v_org_usage_crmecoup FROM anon;

-- ============================================================================
-- RPC helper: get_org_usage(uuid) — super-admin gate via SECURITY DEFINER
-- ============================================================================
-- Defense-in-depth: mesmo se frontend bypass AdminRoute, backend checa super_admin.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_org_usage(p_org_id uuid)
RETURNS SETOF public.v_org_usage_crmecoup
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- So super admin ativo ve
  IF NOT EXISTS (
    SELECT 1 FROM public.super_admins_crmecoup
    WHERE user_id = auth.uid() AND is_active = true
  ) THEN
    RAISE EXCEPTION 'Forbidden: super admin only' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT * FROM public.v_org_usage_crmecoup WHERE org_id = p_org_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_org_usage(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.get_org_usage(uuid) FROM anon, public;

COMMENT ON FUNCTION public.get_org_usage(uuid) IS
  'Retorna linha v_org_usage_crmecoup de uma org. Gate: super_admin ativo. WL-21-08.';

-- Primeira carga (bloqueante — nao CONCURRENTLY na primeira vez)
REFRESH MATERIALIZED VIEW public.v_org_usage_crmecoup;

-- Post-check: a view tem N rows (uma por org != _Quarantine)
DO $$
DECLARE
  v_orgs_count bigint;
  v_view_count bigint;
BEGIN
  SELECT count(*) INTO v_orgs_count FROM public.organizations_crmecoup
  WHERE name NOT LIKE '\_Quarantine%' ESCAPE '\';
  SELECT count(*) INTO v_view_count FROM public.v_org_usage_crmecoup;

  IF v_orgs_count != v_view_count THEN
    RAISE EXCEPTION 'Post-check failed: orgs=% vs view=%', v_orgs_count, v_view_count;
  END IF;

  RAISE NOTICE 'v_org_usage_crmecoup criada: % linhas (esperado %)', v_view_count, v_orgs_count;
END $$;

COMMIT;

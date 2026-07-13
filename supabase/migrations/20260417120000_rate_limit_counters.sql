-- ============================================================================
-- Migration: Rate Limit Counters -- Fase 21
-- ============================================================================
-- Schema RESEARCH 2.3:
--   PK (org_id, endpoint, bucket_start) -- bucket truncado pra minuto
-- Atomic via INSERT ... ON CONFLICT DO UPDATE (ver migration 20260417120001).
-- RLS default-deny: authenticated NUNCA acessa direto (so via RPC SECURITY DEFINER
-- chamada por service_role nas Edge Functions).
-- Ref: WL-21-05
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.rate_limit_counters_crmecoup (
  org_id uuid NOT NULL,
  endpoint text NOT NULL,
  bucket_start timestamptz NOT NULL,
  count int NOT NULL DEFAULT 0,
  PRIMARY KEY (org_id, endpoint, bucket_start)
);

COMMENT ON TABLE public.rate_limit_counters_crmecoup IS
  'Contadores por (org_id, endpoint, janela 1min). Upsert atomico via check_rate_limit(), cleanup diario por pg_cron. WL-21-05.';

CREATE INDEX IF NOT EXISTS idx_rate_limit_bucket
  ON public.rate_limit_counters_crmecoup (bucket_start);

-- Default deny -- service_role bypassa via SECURITY DEFINER na funcao check_rate_limit
ALTER TABLE public.rate_limit_counters_crmecoup ENABLE ROW LEVEL SECURITY;
-- NAO criar policies para authenticated: ninguem acessa direto.

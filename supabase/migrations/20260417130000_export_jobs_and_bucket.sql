-- ============================================================================
-- Migration: Export Jobs + Storage Bucket + claim_export_job RPC — Fase 21
-- ============================================================================
-- Tabela export_jobs_crmecoup + bucket privado 'exports' + RPC atomico
-- (FOR UPDATE SKIP LOCKED) para o worker pickar jobs sem race condition.
-- LGPD Art. 18 — portabilidade de dados.
-- Ref: WL-21-06 / RESEARCH 2.5 + 3.5
-- Data: 2026-04-17
-- ============================================================================

-- ========================================================================
-- Tabela export_jobs_crmecoup
-- ========================================================================

CREATE TABLE IF NOT EXISTS public.export_jobs_crmecoup (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations_crmecoup(id) ON DELETE CASCADE,
  requested_by uuid NOT NULL,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'processing', 'ready', 'failed', 'expired')),
  download_url text,
  download_path text,
  file_size_bytes bigint,
  manifest_json jsonb,
  error text,
  started_at timestamptz,
  completed_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.export_jobs_crmecoup IS
  'Jobs de export LGPD (Art. 18). 1 row por solicitacao. Retencao 7 dias apos ready (worker separado pode marcar expired).';

COMMENT ON COLUMN public.export_jobs_crmecoup.status IS
  'queued -> worker ainda nao processou; processing -> worker alocou; ready -> ZIP pronto e download_url preenchido; failed -> ver coluna error; expired -> url expirou (>24h apos completed_at)';

CREATE INDEX IF NOT EXISTS idx_export_jobs_org_status
  ON public.export_jobs_crmecoup (org_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_export_jobs_queued
  ON public.export_jobs_crmecoup (created_at) WHERE status = 'queued';

ALTER TABLE public.export_jobs_crmecoup ENABLE ROW LEVEL SECURITY;

-- =========================================================
-- RLS: tenant isolation via get_current_org_id()
-- =========================================================

-- SELECT: user autenticado ve jobs da propria org
DROP POLICY IF EXISTS export_jobs_select_org ON public.export_jobs_crmecoup;
CREATE POLICY export_jobs_select_org
  ON public.export_jobs_crmecoup
  AS PERMISSIVE
  FOR SELECT
  TO authenticated
  USING (org_id = (SELECT get_current_org_id()));

-- INSERT: user autenticado pode inserir jobs da propria org
-- (role check enforced tambem na Edge Function export-org-data)
DROP POLICY IF EXISTS export_jobs_insert_org ON public.export_jobs_crmecoup;
CREATE POLICY export_jobs_insert_org
  ON public.export_jobs_crmecoup
  AS PERMISSIVE
  FOR INSERT
  TO authenticated
  WITH CHECK (org_id = (SELECT get_current_org_id()));

-- UPDATE bloqueado pra authenticated (apenas service_role via worker)
DROP POLICY IF EXISTS export_jobs_no_update ON public.export_jobs_crmecoup;
CREATE POLICY export_jobs_no_update
  ON public.export_jobs_crmecoup
  AS PERMISSIVE
  FOR UPDATE
  TO authenticated
  USING (false);

-- DELETE bloqueado (audit trail)
DROP POLICY IF EXISTS export_jobs_no_delete ON public.export_jobs_crmecoup;
CREATE POLICY export_jobs_no_delete
  ON public.export_jobs_crmecoup
  AS PERMISSIVE
  FOR DELETE
  TO authenticated
  USING (false);

-- Super admin pode SELECT cross-org
DROP POLICY IF EXISTS export_jobs_super_admin ON public.export_jobs_crmecoup;
CREATE POLICY export_jobs_super_admin
  ON public.export_jobs_crmecoup
  AS PERMISSIVE
  FOR SELECT
  TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.super_admins_crmecoup s
    WHERE s.user_id = auth.uid() AND s.is_active = true
  ));

-- =========================================================
-- RPC: claim_export_job() — pick atomico para o worker
-- =========================================================
-- Usa FOR UPDATE SKIP LOCKED pra permitir multiplos workers em paralelo
-- sem race condition. Cada chamada retorna no maximo 1 job.

CREATE OR REPLACE FUNCTION public.claim_export_job()
RETURNS TABLE(id uuid, org_id uuid, requested_by uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
BEGIN
  -- Pick 1 job 'queued' mais antigo, com lock exclusivo (outras chamadas
  -- simultaneas veem outros rows via SKIP LOCKED ou nenhum).
  SELECT e.id INTO v_id
  FROM public.export_jobs_crmecoup e
  WHERE e.status = 'queued'
  ORDER BY e.created_at
  FOR UPDATE SKIP LOCKED
  LIMIT 1;

  IF v_id IS NULL THEN
    RETURN;
  END IF;

  -- Marca como processing dentro da mesma transacao -> consistente
  UPDATE public.export_jobs_crmecoup
  SET status = 'processing', started_at = now()
  WHERE id = v_id;

  RETURN QUERY
  SELECT e.id, e.org_id, e.requested_by
  FROM public.export_jobs_crmecoup e
  WHERE e.id = v_id;
END;
$$;

COMMENT ON FUNCTION public.claim_export_job() IS
  'Worker pickup atomico de 1 job queued -> processing. Retorna row vazia quando fila vazia. Idempotente entre workers paralelos via FOR UPDATE SKIP LOCKED.';

-- Apenas service_role (worker) chama esta funcao
REVOKE ALL ON FUNCTION public.claim_export_job() FROM public;
REVOKE ALL ON FUNCTION public.claim_export_job() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.claim_export_job() TO service_role;

-- ========================================================================
-- Bucket 'exports' (privado)
-- ========================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('exports', 'exports', false, 5368709120)  -- 5GB limit
ON CONFLICT (id) DO NOTHING;

-- Policies no bucket: apenas service_role (Edge Function worker) le/escreve.
-- Users nao acessam o objeto direto; consomem exclusivamente via download_url
-- assinada com expiracao de 24h, que e gerada pelo worker com service_role.
-- Logo, nao sao necessarias policies TO authenticated aqui.

-- =========================================================
-- Post-check: fail-fast se tabela / policies / RPC / bucket
-- nao foram criados corretamente
-- =========================================================

DO $$
DECLARE
  v_pcount int;
  v_bucket_exists boolean;
BEGIN
  -- Policies esperadas
  SELECT count(*) INTO v_pcount
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'export_jobs_crmecoup';

  IF v_pcount < 5 THEN
    RAISE EXCEPTION 'export_jobs_crmecoup tem % policies, esperado >= 5', v_pcount;
  END IF;

  -- Bucket criado
  SELECT EXISTS(SELECT 1 FROM storage.buckets WHERE id = 'exports') INTO v_bucket_exists;
  IF NOT v_bucket_exists THEN
    RAISE EXCEPTION 'bucket exports nao foi criado';
  END IF;

  -- RPC existe
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'claim_export_job'
  ) THEN
    RAISE EXCEPTION 'funcao claim_export_job nao foi criada';
  END IF;

  RAISE NOTICE 'export_jobs_and_bucket migration OK (% policies, bucket=%, rpc=claim_export_job)', v_pcount, v_bucket_exists;
END$$;

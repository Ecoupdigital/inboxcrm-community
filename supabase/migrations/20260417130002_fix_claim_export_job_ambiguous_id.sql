-- ============================================================================
-- Migration: Fix claim_export_job ambiguous id reference
-- ============================================================================
-- A versao inicial da funcao em 20260417130000 tinha UPDATE ... WHERE id = v_id
-- onde 'id' colidia com a coluna de retorno TABLE(id uuid, ...). Postgres
-- levantava "column reference id is ambiguous" em runtime. Corrige usando
-- alias explicito na clausula WHERE do UPDATE.
-- Ref: WL-21-06 / RESEARCH 3.5
-- ============================================================================

CREATE OR REPLACE FUNCTION public.claim_export_job()
RETURNS TABLE(id uuid, org_id uuid, requested_by uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
BEGIN
  SELECT e.id INTO v_id
  FROM public.export_jobs_crmecoup e
  WHERE e.status = 'queued'
  ORDER BY e.created_at
  FOR UPDATE SKIP LOCKED
  LIMIT 1;

  IF v_id IS NULL THEN
    RETURN;
  END IF;

  -- Usa alias explicito pra desambiguar coluna vs coluna de retorno
  UPDATE public.export_jobs_crmecoup AS e
  SET status = 'processing', started_at = now()
  WHERE e.id = v_id;

  RETURN QUERY
  SELECT e.id, e.org_id, e.requested_by
  FROM public.export_jobs_crmecoup e
  WHERE e.id = v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_export_job() FROM public;
REVOKE ALL ON FUNCTION public.claim_export_job() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.claim_export_job() TO service_role;

-- Verifica smoke: chamada nao deve mais reportar ambiguous
DO $$
DECLARE
  v_test record;
BEGIN
  -- Nao ha jobs queued no momento da migration (ambiente com 1 job do test
  -- end-to-end no 21-06), mas a funcao precisa ser chamavel sem erro.
  FOR v_test IN SELECT * FROM public.claim_export_job() LOOP
    RAISE NOTICE 'claim_export_job returned job %, status agora processing', v_test.id;
  END LOOP;
  RAISE NOTICE 'claim_export_job ambiguous fix OK';
END$$;

-- ONDA 2 / F63: claims atomicos pro motor de Impulsos (boosts).

CREATE INDEX IF NOT EXISTS idx_boost_leads_boost_status
  ON public.boost_leads_crmecoup(boost_id, status);

-- Claim de ate p_batch leads pending; so se o boost esta 'running'.
CREATE OR REPLACE FUNCTION claim_boost_leads(p_boost_id uuid, p_batch integer DEFAULT 10)
RETURNS SETOF public.boost_leads_crmecoup
LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  RETURN QUERY
  UPDATE public.boost_leads_crmecoup bl
     SET status = 'processing'
   WHERE bl.id IN (
     SELECT bl2.id FROM public.boost_leads_crmecoup bl2
      WHERE bl2.boost_id = p_boost_id AND bl2.status = 'pending'
        AND EXISTS (SELECT 1 FROM public.boosts_crmecoup b
                     WHERE b.id = p_boost_id AND b.status = 'running')
      ORDER BY bl2.created_at
      LIMIT GREATEST(p_batch, 1)
      FOR UPDATE SKIP LOCKED)
   RETURNING bl.*;
END $$;

-- Leads presos em processing > 10min (worker morreu) -> failed.
-- failed e nao re-pending: a automacao PODE ter executado antes da morte.
-- LIMITACAO DOCUMENTADA: usa created_at do lead como proxy do inicio do processing
-- (tabela nao tem updated_at). Falso-positivo so se um boost ficar parcialmente
-- processado por >10min com lead claimado -- aceitavel pro motor minimo.
-- Nao adicionar coluna nova na tabela por isso (custo nao justifica).
CREATE OR REPLACE FUNCTION fail_stale_boost_leads(p_boost_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE v_n integer;
BEGIN
  UPDATE public.boost_leads_crmecoup
     SET status = 'failed', error_message = 'worker timeout (processing > 10min)',
         processed_at = now()
   WHERE boost_id = p_boost_id AND status = 'processing'
     AND created_at < now() - interval '10 minutes';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END $$;

-- Recontagem idempotente + conclusao real do boost.
CREATE OR REPLACE FUNCTION recount_boost_progress(p_boost_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  UPDATE public.boosts_crmecoup b SET
    processed_leads  = s.done, successful_leads = s.ok, failed_leads = s.bad,
    updated_at = now()
  FROM (SELECT count(*) FILTER (WHERE status IN ('success','failed','skipped')) AS done,
               count(*) FILTER (WHERE status = 'success') AS ok,
               count(*) FILTER (WHERE status = 'failed') AS bad
          FROM public.boost_leads_crmecoup WHERE boost_id = p_boost_id) s
  WHERE b.id = p_boost_id;

  UPDATE public.boosts_crmecoup b
     SET status = 'completed', completed_at = now()
   WHERE b.id = p_boost_id AND b.status = 'running'
     AND NOT EXISTS (SELECT 1 FROM public.boost_leads_crmecoup bl
                      WHERE bl.boost_id = p_boost_id
                        AND bl.status IN ('pending','processing'));
END $$;

REVOKE EXECUTE ON FUNCTION claim_boost_leads(uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION fail_stale_boost_leads(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION recount_boost_progress(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION claim_boost_leads(uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION fail_stale_boost_leads(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION recount_boost_progress(uuid) TO service_role;

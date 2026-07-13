-- Migration: reseller_impersonation_log append-only / server-only (Fase 55-02)
-- Fecha #38 (INSERT direto forjavel) e #39 (UPDATE editavel pelo ator). Date: 2026-06-01.
-- DEPOIS: nenhuma policy INSERT/UPDATE para authenticated. Escrita so via service-role
--   (edge fns reseller-impersonate / admin-reseller-action). SELECT do ator + super_admin
--   FOR ALL intactos. ended_at server-side (#46).
BEGIN;

DROP POLICY IF EXISTS "rimp_actor_insert" ON public.reseller_impersonation_log_crmecoup; -- #38
DROP POLICY IF EXISTS "rimp_actor_update" ON public.reseller_impersonation_log_crmecoup; -- #39

-- SELECT do ator reafirmado idempotentemente (semantica inalterada)
DROP POLICY IF EXISTS "rimp_actor_select" ON public.reseller_impersonation_log_crmecoup;
CREATE POLICY "rimp_actor_select" ON public.reseller_impersonation_log_crmecoup
  FOR SELECT TO authenticated USING (actor_user_id = auth.uid());

COMMENT ON TABLE public.reseller_impersonation_log_crmecoup IS
  'Fase 55-02 (#38/#39): append-only/server-only — authenticated nao insere/edita; escrita so via service-role. ended_at server-side (#46).';

-- Post-check fail-fast: 0 policies INSERT/UPDATE authenticated; insert/update sumiram; select intacto
DO $$
DECLARE v_bad int;
BEGIN
  SELECT count(*) INTO v_bad FROM pg_policy
  WHERE polrelid='public.reseller_impersonation_log_crmecoup'::regclass
    AND (polname IN ('rimp_actor_insert','rimp_actor_update')
         OR (polcmd IN ('a','w') AND polname <> 'rimp_super_admin_all'));
  IF v_bad > 0 THEN RAISE EXCEPTION 'Post-check 55-02: % policy INSERT/UPDATE authenticated no log', v_bad; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='public.reseller_impersonation_log_crmecoup'::regclass AND polname='rimp_actor_select')
    THEN RAISE EXCEPTION 'Post-check 55-02: rimp_actor_select sumiu'; END IF;
  RAISE NOTICE 'Post-check 55-02: OK (append-only/server-only; SELECT do ator intacto)';
END $$;

COMMIT;

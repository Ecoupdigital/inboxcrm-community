-- Migration: super_admins sem self-update (Fase 59-01)
-- Fecha #23 (super admin desativado se reativa) + #42 (campo permissions auto-editável).
-- Date: 2026-06-02 (slot 20260608000000 = próximo após 20260607000000).
--
-- ANTES: policy "Users can update their own super admin record" era FOR UPDATE
--   USING (user_id = auth.uid()) SEM WITH CHECK -> dono da linha gravava qualquer valor
--   (is_active=true reativando, permissions livre), mesmo desativado (is_super_admin=false).
-- DEPOIS: só "Super admins can update all" (USING+CHECK = is_super_admin_crmecoup) governa
--   UPDATE. Super admin ATIVO continua atualizando a própria linha (inclui last_login).
--   Super admin DESATIVADO não consegue mais se reativar.

BEGIN;

DROP POLICY IF EXISTS "Users can update their own super admin record" ON public.super_admins_crmecoup;

-- Post-check: nenhuma policy UPDATE permissiva sem is_super_admin
DO $$
DECLARE v int;
BEGIN
  SELECT count(*) INTO v FROM pg_policy
  WHERE polrelid='public.super_admins_crmecoup'::regclass AND polcmd='w'
    AND COALESCE(pg_get_expr(polqual,polrelid),'') NOT LIKE '%is_super_admin%';
  IF v > 0 THEN
    RAISE EXCEPTION '59-01: ainda existe % UPDATE policy sem is_super_admin em super_admins_crmecoup', v;
  END IF;
  RAISE NOTICE '59-01: OK (super_admins so atualiza via is_super_admin; self-update removida)';
END $$;

COMMIT;

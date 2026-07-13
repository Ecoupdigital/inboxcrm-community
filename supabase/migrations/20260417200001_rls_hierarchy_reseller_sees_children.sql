-- ============================================================================
-- Migration: RLS reseller_sees_children -- Fase 22 (Plano 22-01)
-- ============================================================================
-- Policies aditivas FOR SELECT TO authenticated em 7 tabelas.
-- Padrao: reseller ve filhos (read-only). Nao substitui tenant isolation.
-- Policies permissivas somam com OR: se alguma passar, acesso e permitido.
--
-- Importante: a policy USING (org_id IN (SELECT id FROM organizations...
-- WHERE parent_org_id = current_org)) NAO funciona diretamente porque
-- organizations_crmecoup tem RLS que filtra via user_has_org_access -- o
-- reseller nao tem membership na org filha, entao a subquery retorna vazia.
-- Solucao: usar user_is_reseller_parent_of(org_id) que e SECURITY DEFINER
-- e bypassa a RLS de organizations_crmecoup.
--
-- Ref: WL-22-02 / RESEARCH 3.2
-- Data: 2026-04-17
-- ============================================================================

BEGIN;

-- ===== contacts_crmecoup =====
DROP POLICY IF EXISTS contacts_reseller_sees_children ON public.contacts_crmecoup;
CREATE POLICY contacts_reseller_sees_children
  ON public.contacts_crmecoup
  AS PERMISSIVE
  FOR SELECT
  TO authenticated
  USING (user_is_reseller_parent_of(org_id));
COMMENT ON POLICY contacts_reseller_sees_children ON public.contacts_crmecoup IS
  'Fase 22: reseller ve contatos das orgs filhas (read-only). Usa helper SECURITY DEFINER.';

-- ===== deals_crmecoup =====
DROP POLICY IF EXISTS deals_reseller_sees_children ON public.deals_crmecoup;
CREATE POLICY deals_reseller_sees_children
  ON public.deals_crmecoup
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (user_is_reseller_parent_of(org_id));
COMMENT ON POLICY deals_reseller_sees_children ON public.deals_crmecoup IS
  'Fase 22: reseller ve deals das orgs filhas (read-only). Usa helper SECURITY DEFINER.';

-- ===== conversations_crmecoup =====
DROP POLICY IF EXISTS conversations_reseller_sees_children ON public.conversations_crmecoup;
CREATE POLICY conversations_reseller_sees_children
  ON public.conversations_crmecoup
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (user_is_reseller_parent_of(org_id));
COMMENT ON POLICY conversations_reseller_sees_children ON public.conversations_crmecoup IS
  'Fase 22: reseller ve conversations das orgs filhas (read-only). Usa helper SECURITY DEFINER.';

-- ===== messages_crmecoup =====
DROP POLICY IF EXISTS messages_reseller_sees_children ON public.messages_crmecoup;
CREATE POLICY messages_reseller_sees_children
  ON public.messages_crmecoup
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (user_is_reseller_parent_of(org_id));
COMMENT ON POLICY messages_reseller_sees_children ON public.messages_crmecoup IS
  'Fase 22: reseller ve messages das orgs filhas (read-only). Usa helper SECURITY DEFINER.';

-- ===== channels_crmecoup =====
DROP POLICY IF EXISTS channels_reseller_sees_children ON public.channels_crmecoup;
CREATE POLICY channels_reseller_sees_children
  ON public.channels_crmecoup
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (user_is_reseller_parent_of(org_id));
COMMENT ON POLICY channels_reseller_sees_children ON public.channels_crmecoup IS
  'Fase 22: reseller ve channels das orgs filhas (read-only). Usa helper SECURITY DEFINER.';

-- ===== automations_crmecoup =====
DROP POLICY IF EXISTS automations_reseller_sees_children ON public.automations_crmecoup;
CREATE POLICY automations_reseller_sees_children
  ON public.automations_crmecoup
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (user_is_reseller_parent_of(org_id));
COMMENT ON POLICY automations_reseller_sees_children ON public.automations_crmecoup IS
  'Fase 22: reseller ve automations das orgs filhas (read-only). Usa helper SECURITY DEFINER.';

-- ===== campaigns_crmecoup =====
DROP POLICY IF EXISTS campaigns_reseller_sees_children ON public.campaigns_crmecoup;
CREATE POLICY campaigns_reseller_sees_children
  ON public.campaigns_crmecoup
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (user_is_reseller_parent_of(org_id));
COMMENT ON POLICY campaigns_reseller_sees_children ON public.campaigns_crmecoup IS
  'Fase 22: reseller ve campaigns das orgs filhas (read-only). Usa helper SECURITY DEFINER.';

-- ===== Post-check: 7 policies criadas =====
DO $$
DECLARE v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM pg_policies
  WHERE policyname LIKE '%_reseller_sees_children'
    AND schemaname = 'public';
  IF v_count <> 7 THEN
    RAISE EXCEPTION 'Post-check failed: esperava 7 policies *_reseller_sees_children, encontrou %', v_count;
  END IF;
  RAISE NOTICE 'Post-check 22-01 migration 2: OK (7 policies reseller_sees_children criadas via user_is_reseller_parent_of)';
END $$;

COMMIT;

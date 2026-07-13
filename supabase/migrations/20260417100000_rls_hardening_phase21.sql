-- ============================================================================
-- Migration: RLS Hardening -- Fase 21 (Plano 21-03)
-- ============================================================================
-- Consome RLS-AUDIT.md secao "Acao Imediata" + PENTEST-BASELINE.md.
-- Padrao canonico (RESEARCH 2.1):
--   USING (org_id = (SELECT get_current_org_id()))   -- initPlan cache
--   TO authenticated                                  -- nao roda pra anon
--   CREATE INDEX btree em org_id                      -- evita seq scan
-- Super admin em policy SEPARADA (AS PERMISSIVE), nao via OR (RESEARCH 3.3).
-- Idempotente: DROP POLICY IF EXISTS em tudo; CREATE INDEX IF NOT EXISTS.
-- Ref: WL-21-02 / RESEARCH 2.1 + 3.3
-- Data: 2026-04-17
-- ============================================================================

BEGIN;

-- ========================================================================
-- SECAO 1: Habilitar RLS em tabelas CRITICAL (RLS_DISABLED)
-- ========================================================================
-- handover_logs_crmecoup: confirmado CRITICAL em RESEARCH 1.2 + PENTEST-BASELINE
-- Pre-validado: zero referencias em supabase/functions/ e src/ (grep vazio),
-- nao ha Edge Function gravando via anon. Habilitar RLS e seguro.

ALTER TABLE public.handover_logs_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_handover_logs_org_id
  ON public.handover_logs_crmecoup (org_id);

DROP POLICY IF EXISTS handover_logs_org_isolation ON public.handover_logs_crmecoup;
CREATE POLICY handover_logs_org_isolation
  ON public.handover_logs_crmecoup
  AS PERMISSIVE
  FOR ALL
  TO authenticated
  USING (org_id = (SELECT get_current_org_id()))
  WITH CHECK (org_id = (SELECT get_current_org_id()));

DROP POLICY IF EXISTS handover_logs_super_admin ON public.handover_logs_crmecoup;
CREATE POLICY handover_logs_super_admin
  ON public.handover_logs_crmecoup
  AS PERMISSIVE
  FOR ALL
  TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()))
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

COMMENT ON POLICY handover_logs_org_isolation ON public.handover_logs_crmecoup IS
  'Phase 21-03 hardening -- org isolation (RESEARCH 2.1: SELECT subquery + TO authenticated).';
COMMENT ON POLICY handover_logs_super_admin ON public.handover_logs_crmecoup IS
  'Phase 21-03 hardening -- super admin permissive policy (split from OR pattern, RESEARCH 3.3).';

-- ========================================================================
-- SECAO 2: Restringir BYPASS_POLICY (USING (true)) a authenticated
-- ========================================================================
-- permissions_crmecoup e role_permissions_crmecoup sao catalogos globais
-- legitimamente compartilhados entre orgs. USING (true) esta OK desde que
-- restringido ao role 'authenticated' (nao vazar pra anon/publico nao logado).

DROP POLICY IF EXISTS "Anyone can view permissions" ON public.permissions_crmecoup;
CREATE POLICY permissions_select_authenticated
  ON public.permissions_crmecoup
  AS PERMISSIVE
  FOR SELECT
  TO authenticated
  USING (true);

COMMENT ON POLICY permissions_select_authenticated ON public.permissions_crmecoup IS
  'Phase 21-03: catalogo global de permissions; restrito a authenticated (antes era public).';

DROP POLICY IF EXISTS "Anyone can view role permissions" ON public.role_permissions_crmecoup;
CREATE POLICY role_permissions_select_authenticated
  ON public.role_permissions_crmecoup
  AS PERMISSIVE
  FOR SELECT
  TO authenticated
  USING (true);

COMMENT ON POLICY role_permissions_select_authenticated ON public.role_permissions_crmecoup IS
  'Phase 21-03: catalogo global de role->permissions; restrito a authenticated.';

-- ========================================================================
-- SECAO 3: Refatorar UNSAFE_OR_SUPER_ADMIN
-- ========================================================================
-- Padrao canonico (RESEARCH 3.3): 2 policies permissivas separadas.
--   <tabela>_<cmd>_tenant: filtro tenant + role check
--   <tabela>_<cmd>_super_admin: apenas is_super_admin_crmecoup()
-- NAO via OR.

-- --------------------------------------------------------------------
-- 3.1 activity_types_crmecoup (DELETE, UPDATE + INSERT with_check OR)
-- --------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_activity_types_org_id
  ON public.activity_types_crmecoup (org_id);

DROP POLICY IF EXISTS activity_types_delete ON public.activity_types_crmecoup;
CREATE POLICY activity_types_delete_tenant
  ON public.activity_types_crmecoup
  AS PERMISSIVE
  FOR DELETE
  TO authenticated
  USING (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  );

DROP POLICY IF EXISTS activity_types_delete_super_admin ON public.activity_types_crmecoup;
CREATE POLICY activity_types_delete_super_admin
  ON public.activity_types_crmecoup
  AS PERMISSIVE
  FOR DELETE
  TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()));

DROP POLICY IF EXISTS activity_types_update ON public.activity_types_crmecoup;
CREATE POLICY activity_types_update_tenant
  ON public.activity_types_crmecoup
  AS PERMISSIVE
  FOR UPDATE
  TO authenticated
  USING (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  )
  WITH CHECK (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  );

DROP POLICY IF EXISTS activity_types_update_super_admin ON public.activity_types_crmecoup;
CREATE POLICY activity_types_update_super_admin
  ON public.activity_types_crmecoup
  AS PERMISSIVE
  FOR UPDATE
  TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()))
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

DROP POLICY IF EXISTS activity_types_insert ON public.activity_types_crmecoup;
CREATE POLICY activity_types_insert_tenant
  ON public.activity_types_crmecoup
  AS PERMISSIVE
  FOR INSERT
  TO authenticated
  WITH CHECK (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  );

DROP POLICY IF EXISTS activity_types_insert_super_admin ON public.activity_types_crmecoup;
CREATE POLICY activity_types_insert_super_admin
  ON public.activity_types_crmecoup
  AS PERMISSIVE
  FOR INSERT
  TO authenticated
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

-- --------------------------------------------------------------------
-- 3.2 custom_fields_crmecoup
-- --------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_custom_fields_org_id
  ON public.custom_fields_crmecoup (org_id);

DROP POLICY IF EXISTS custom_fields_delete ON public.custom_fields_crmecoup;
CREATE POLICY custom_fields_delete_tenant
  ON public.custom_fields_crmecoup
  AS PERMISSIVE FOR DELETE TO authenticated
  USING (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  );

DROP POLICY IF EXISTS custom_fields_delete_super_admin ON public.custom_fields_crmecoup;
CREATE POLICY custom_fields_delete_super_admin
  ON public.custom_fields_crmecoup
  AS PERMISSIVE FOR DELETE TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()));

DROP POLICY IF EXISTS custom_fields_update ON public.custom_fields_crmecoup;
CREATE POLICY custom_fields_update_tenant
  ON public.custom_fields_crmecoup
  AS PERMISSIVE FOR UPDATE TO authenticated
  USING (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  )
  WITH CHECK (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  );

DROP POLICY IF EXISTS custom_fields_update_super_admin ON public.custom_fields_crmecoup;
CREATE POLICY custom_fields_update_super_admin
  ON public.custom_fields_crmecoup
  AS PERMISSIVE FOR UPDATE TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()))
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

DROP POLICY IF EXISTS custom_fields_insert ON public.custom_fields_crmecoup;
CREATE POLICY custom_fields_insert_tenant
  ON public.custom_fields_crmecoup
  AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  );

DROP POLICY IF EXISTS custom_fields_insert_super_admin ON public.custom_fields_crmecoup;
CREATE POLICY custom_fields_insert_super_admin
  ON public.custom_fields_crmecoup
  AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

-- --------------------------------------------------------------------
-- 3.3 departments_crmecoup
-- --------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_departments_org_id
  ON public.departments_crmecoup (org_id);

DROP POLICY IF EXISTS departments_delete ON public.departments_crmecoup;
CREATE POLICY departments_delete_tenant
  ON public.departments_crmecoup AS PERMISSIVE FOR DELETE TO authenticated
  USING (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  );
DROP POLICY IF EXISTS departments_delete_super_admin ON public.departments_crmecoup;
CREATE POLICY departments_delete_super_admin
  ON public.departments_crmecoup AS PERMISSIVE FOR DELETE TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()));

DROP POLICY IF EXISTS departments_update ON public.departments_crmecoup;
CREATE POLICY departments_update_tenant
  ON public.departments_crmecoup AS PERMISSIVE FOR UPDATE TO authenticated
  USING (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  )
  WITH CHECK (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  );
DROP POLICY IF EXISTS departments_update_super_admin ON public.departments_crmecoup;
CREATE POLICY departments_update_super_admin
  ON public.departments_crmecoup AS PERMISSIVE FOR UPDATE TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()))
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

DROP POLICY IF EXISTS departments_insert ON public.departments_crmecoup;
CREATE POLICY departments_insert_tenant
  ON public.departments_crmecoup AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  );
DROP POLICY IF EXISTS departments_insert_super_admin ON public.departments_crmecoup;
CREATE POLICY departments_insert_super_admin
  ON public.departments_crmecoup AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

-- --------------------------------------------------------------------
-- 3.4 lists_crmecoup
-- --------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_lists_org_id
  ON public.lists_crmecoup (org_id);

DROP POLICY IF EXISTS lists_delete ON public.lists_crmecoup;
CREATE POLICY lists_delete_tenant
  ON public.lists_crmecoup AS PERMISSIVE FOR DELETE TO authenticated
  USING (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  );
DROP POLICY IF EXISTS lists_delete_super_admin ON public.lists_crmecoup;
CREATE POLICY lists_delete_super_admin
  ON public.lists_crmecoup AS PERMISSIVE FOR DELETE TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()));

DROP POLICY IF EXISTS lists_update ON public.lists_crmecoup;
CREATE POLICY lists_update_tenant
  ON public.lists_crmecoup AS PERMISSIVE FOR UPDATE TO authenticated
  USING (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  )
  WITH CHECK (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  );
DROP POLICY IF EXISTS lists_update_super_admin ON public.lists_crmecoup;
CREATE POLICY lists_update_super_admin
  ON public.lists_crmecoup AS PERMISSIVE FOR UPDATE TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()))
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

DROP POLICY IF EXISTS lists_insert ON public.lists_crmecoup;
CREATE POLICY lists_insert_tenant
  ON public.lists_crmecoup AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  );
DROP POLICY IF EXISTS lists_insert_super_admin ON public.lists_crmecoup;
CREATE POLICY lists_insert_super_admin
  ON public.lists_crmecoup AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

-- --------------------------------------------------------------------
-- 3.5 loss_reasons_crmecoup
-- --------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_loss_reasons_org_id
  ON public.loss_reasons_crmecoup (org_id);

DROP POLICY IF EXISTS loss_reasons_delete ON public.loss_reasons_crmecoup;
CREATE POLICY loss_reasons_delete_tenant
  ON public.loss_reasons_crmecoup AS PERMISSIVE FOR DELETE TO authenticated
  USING (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  );
DROP POLICY IF EXISTS loss_reasons_delete_super_admin ON public.loss_reasons_crmecoup;
CREATE POLICY loss_reasons_delete_super_admin
  ON public.loss_reasons_crmecoup AS PERMISSIVE FOR DELETE TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()));

DROP POLICY IF EXISTS loss_reasons_update ON public.loss_reasons_crmecoup;
CREATE POLICY loss_reasons_update_tenant
  ON public.loss_reasons_crmecoup AS PERMISSIVE FOR UPDATE TO authenticated
  USING (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  )
  WITH CHECK (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  );
DROP POLICY IF EXISTS loss_reasons_update_super_admin ON public.loss_reasons_crmecoup;
CREATE POLICY loss_reasons_update_super_admin
  ON public.loss_reasons_crmecoup AS PERMISSIVE FOR UPDATE TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()))
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

DROP POLICY IF EXISTS loss_reasons_insert ON public.loss_reasons_crmecoup;
CREATE POLICY loss_reasons_insert_tenant
  ON public.loss_reasons_crmecoup AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  );
DROP POLICY IF EXISTS loss_reasons_insert_super_admin ON public.loss_reasons_crmecoup;
CREATE POLICY loss_reasons_insert_super_admin
  ON public.loss_reasons_crmecoup AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

-- --------------------------------------------------------------------
-- 3.6 memberships_crmecoup (DELETE, UPDATE, SELECT; 3 policies)
-- --------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_memberships_org_id
  ON public.memberships_crmecoup (org_id);
CREATE INDEX IF NOT EXISTS idx_memberships_user_id
  ON public.memberships_crmecoup (user_id);

DROP POLICY IF EXISTS "Only owners and admins can delete memberships" ON public.memberships_crmecoup;
CREATE POLICY memberships_delete_tenant
  ON public.memberships_crmecoup AS PERMISSIVE FOR DELETE TO authenticated
  USING (
    current_org_matches(org_id)
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  );
DROP POLICY IF EXISTS memberships_delete_super_admin ON public.memberships_crmecoup;
CREATE POLICY memberships_delete_super_admin
  ON public.memberships_crmecoup AS PERMISSIVE FOR DELETE TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()));

DROP POLICY IF EXISTS "Only owners and admins can update memberships" ON public.memberships_crmecoup;
CREATE POLICY memberships_update_tenant
  ON public.memberships_crmecoup AS PERMISSIVE FOR UPDATE TO authenticated
  USING (
    current_org_matches(org_id)
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  )
  WITH CHECK (
    current_org_matches(org_id)
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  );
DROP POLICY IF EXISTS memberships_update_super_admin ON public.memberships_crmecoup;
CREATE POLICY memberships_update_super_admin
  ON public.memberships_crmecoup AS PERMISSIVE FOR UPDATE TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()))
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

DROP POLICY IF EXISTS "Users can access their own memberships" ON public.memberships_crmecoup;
CREATE POLICY memberships_select_self
  ON public.memberships_crmecoup AS PERMISSIVE FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS memberships_select_super_admin ON public.memberships_crmecoup;
CREATE POLICY memberships_select_super_admin
  ON public.memberships_crmecoup AS PERMISSIVE FOR SELECT TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()));

-- INSERT policy (detectada com OR is_super_admin no with_check durante validacao)
DROP POLICY IF EXISTS "Only owners and admins can insert memberships" ON public.memberships_crmecoup;
CREATE POLICY memberships_insert_tenant
  ON public.memberships_crmecoup AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (
    current_org_matches(org_id)
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  );
DROP POLICY IF EXISTS memberships_insert_super_admin ON public.memberships_crmecoup;
CREATE POLICY memberships_insert_super_admin
  ON public.memberships_crmecoup AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

-- --------------------------------------------------------------------
-- 3.7 organizations_crmecoup (SELECT com OR; manter a policy de super admin existente)
-- --------------------------------------------------------------------
-- Ja existe "Super admins can manage organizations" (FOR ALL) separada --
-- nao precisa recriar. Apenas split da SELECT policy.
-- A tabela organizations filtra por `id` (que E o org_id nessa tabela),
-- nao por `org_id`. Nao precisa index adicional.

DROP POLICY IF EXISTS "Users can access their organizations" ON public.organizations_crmecoup;
CREATE POLICY organizations_select_members
  ON public.organizations_crmecoup AS PERMISSIVE FOR SELECT TO authenticated
  USING (user_has_org_access_crmecoup((SELECT auth.uid()), id));
DROP POLICY IF EXISTS organizations_select_super_admin ON public.organizations_crmecoup;
CREATE POLICY organizations_select_super_admin
  ON public.organizations_crmecoup AS PERMISSIVE FOR SELECT TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()));

-- --------------------------------------------------------------------
-- 3.8 products_crmecoup
-- --------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_products_org_id
  ON public.products_crmecoup (org_id);

DROP POLICY IF EXISTS products_delete ON public.products_crmecoup;
CREATE POLICY products_delete_tenant
  ON public.products_crmecoup AS PERMISSIVE FOR DELETE TO authenticated
  USING (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  );
DROP POLICY IF EXISTS products_delete_super_admin ON public.products_crmecoup;
CREATE POLICY products_delete_super_admin
  ON public.products_crmecoup AS PERMISSIVE FOR DELETE TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()));

DROP POLICY IF EXISTS products_update ON public.products_crmecoup;
CREATE POLICY products_update_tenant
  ON public.products_crmecoup AS PERMISSIVE FOR UPDATE TO authenticated
  USING (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  )
  WITH CHECK (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  );
DROP POLICY IF EXISTS products_update_super_admin ON public.products_crmecoup;
CREATE POLICY products_update_super_admin
  ON public.products_crmecoup AS PERMISSIVE FOR UPDATE TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()))
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

DROP POLICY IF EXISTS products_insert ON public.products_crmecoup;
CREATE POLICY products_insert_tenant
  ON public.products_crmecoup AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  );
DROP POLICY IF EXISTS products_insert_super_admin ON public.products_crmecoup;
CREATE POLICY products_insert_super_admin
  ON public.products_crmecoup AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

-- --------------------------------------------------------------------
-- 3.9 tags_crmecoup
-- --------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_tags_org_id
  ON public.tags_crmecoup (org_id);

DROP POLICY IF EXISTS tags_delete ON public.tags_crmecoup;
CREATE POLICY tags_delete_tenant
  ON public.tags_crmecoup AS PERMISSIVE FOR DELETE TO authenticated
  USING (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  );
DROP POLICY IF EXISTS tags_delete_super_admin ON public.tags_crmecoup;
CREATE POLICY tags_delete_super_admin
  ON public.tags_crmecoup AS PERMISSIVE FOR DELETE TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()));

DROP POLICY IF EXISTS tags_update ON public.tags_crmecoup;
CREATE POLICY tags_update_tenant
  ON public.tags_crmecoup AS PERMISSIVE FOR UPDATE TO authenticated
  USING (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  )
  WITH CHECK (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  );
DROP POLICY IF EXISTS tags_update_super_admin ON public.tags_crmecoup;
CREATE POLICY tags_update_super_admin
  ON public.tags_crmecoup AS PERMISSIVE FOR UPDATE TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()))
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

DROP POLICY IF EXISTS tags_insert ON public.tags_crmecoup;
CREATE POLICY tags_insert_tenant
  ON public.tags_crmecoup AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  );
DROP POLICY IF EXISTS tags_insert_super_admin ON public.tags_crmecoup;
CREATE POLICY tags_insert_super_admin
  ON public.tags_crmecoup AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

-- --------------------------------------------------------------------
-- 3.10 working_hours_crmecoup
-- --------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_working_hours_org_id
  ON public.working_hours_crmecoup (org_id);

DROP POLICY IF EXISTS working_hours_delete ON public.working_hours_crmecoup;
CREATE POLICY working_hours_delete_tenant
  ON public.working_hours_crmecoup AS PERMISSIVE FOR DELETE TO authenticated
  USING (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  );
DROP POLICY IF EXISTS working_hours_delete_super_admin ON public.working_hours_crmecoup;
CREATE POLICY working_hours_delete_super_admin
  ON public.working_hours_crmecoup AS PERMISSIVE FOR DELETE TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()));

DROP POLICY IF EXISTS working_hours_update ON public.working_hours_crmecoup;
CREATE POLICY working_hours_update_tenant
  ON public.working_hours_crmecoup AS PERMISSIVE FOR UPDATE TO authenticated
  USING (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  )
  WITH CHECK (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  );
DROP POLICY IF EXISTS working_hours_update_super_admin ON public.working_hours_crmecoup;
CREATE POLICY working_hours_update_super_admin
  ON public.working_hours_crmecoup AS PERMISSIVE FOR UPDATE TO authenticated
  USING (is_super_admin_crmecoup(auth.uid()))
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

DROP POLICY IF EXISTS working_hours_insert ON public.working_hours_crmecoup;
CREATE POLICY working_hours_insert_tenant
  ON public.working_hours_crmecoup AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (
    org_id = (SELECT get_current_org_id())
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
  );
DROP POLICY IF EXISTS working_hours_insert_super_admin ON public.working_hours_crmecoup;
CREATE POLICY working_hours_insert_super_admin
  ON public.working_hours_crmecoup AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (is_super_admin_crmecoup(auth.uid()));

-- ========================================================================
-- SECAO 4: Validacoes post-apply
-- ========================================================================
-- Estas verificacoes falham a transacao (via RAISE EXCEPTION) se algo
-- deu errado, garantindo rollback automatico.

DO $$
DECLARE
  v_handover_rls bool;
  v_unsafe_or_count int;
  v_bypass_anon_count int;
BEGIN
  -- 4.1 handover_logs_crmecoup precisa ter RLS on
  SELECT relrowsecurity INTO v_handover_rls
  FROM pg_class WHERE relname = 'handover_logs_crmecoup';
  IF NOT v_handover_rls THEN
    RAISE EXCEPTION 'POST-CHECK FAIL: handover_logs_crmecoup ainda sem RLS';
  END IF;

  -- 4.2 Nenhuma policy nas 10 tabelas alvo deve conter "OR is_super_admin"
  SELECT count(*) INTO v_unsafe_or_count
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename IN ('activity_types_crmecoup','custom_fields_crmecoup','departments_crmecoup',
                      'lists_crmecoup','loss_reasons_crmecoup','memberships_crmecoup',
                      'organizations_crmecoup','products_crmecoup','tags_crmecoup',
                      'working_hours_crmecoup')
    AND (qual ~ '\sOR\s+is_super_admin' OR with_check ~ '\sOR\s+is_super_admin');
  IF v_unsafe_or_count > 0 THEN
    RAISE EXCEPTION 'POST-CHECK FAIL: ainda existem % policies com "OR is_super_admin" nas tabelas alvo', v_unsafe_or_count;
  END IF;

  -- 4.3 permissions/role_permissions nao devem mais estar TO public
  SELECT count(*) INTO v_bypass_anon_count
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename IN ('permissions_crmecoup','role_permissions_crmecoup')
    AND qual = 'true'
    AND 'public' = ANY(roles);
  IF v_bypass_anon_count > 0 THEN
    RAISE EXCEPTION 'POST-CHECK FAIL: permissions/role_permissions ainda expostas a public com USING (true)';
  END IF;

  RAISE NOTICE 'POST-CHECK OK: handover_logs RLS=on, 0 unsafe OR, 0 bypass-to-public';
END $$;

COMMIT;

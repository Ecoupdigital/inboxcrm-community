-- Migration: Add super admin bypass to settings tables RLS policies
-- Date: 2026-04-16
-- Description:
--   The migration 20260413000002_security_rls_hardening.sql added role-based
--   RLS policies (owner/admin) to 8 settings tables but omitted the
--   is_super_admin_crmecoup() bypass that memberships policies already have.
--   This caused 403 errors for super admins on INSERT/UPDATE/DELETE operations.
--
--   This migration re-creates the INSERT/UPDATE/DELETE policies for these 8
--   tables adding OR is_super_admin_crmecoup(auth.uid()) to each.
--   SELECT policies are NOT modified.

-- =====================================================
-- PRE-CHECK: Verify is_super_admin_crmecoup exists
-- =====================================================
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc WHERE proname = 'is_super_admin_crmecoup'
  ) THEN
    RAISE EXCEPTION 'Function is_super_admin_crmecoup does not exist. Cannot proceed.';
  END IF;
END
$$;

-- =====================================================
-- tags_crmecoup
-- =====================================================

DROP POLICY IF EXISTS "tags_insert" ON tags_crmecoup;
DROP POLICY IF EXISTS "tags_update" ON tags_crmecoup;
DROP POLICY IF EXISTS "tags_delete" ON tags_crmecoup;

CREATE POLICY "tags_insert" ON tags_crmecoup FOR INSERT
  WITH CHECK (
    (
      org_id = current_setting('app.current_org_id', true)::uuid
      AND user_has_org_access_crmecoup(auth.uid(), org_id)
      AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
    )
    OR is_super_admin_crmecoup(auth.uid())
  );
CREATE POLICY "tags_update" ON tags_crmecoup FOR UPDATE
  USING (
    (
      org_id = current_setting('app.current_org_id', true)::uuid
      AND user_has_org_access_crmecoup(auth.uid(), org_id)
      AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
    )
    OR is_super_admin_crmecoup(auth.uid())
  );
CREATE POLICY "tags_delete" ON tags_crmecoup FOR DELETE
  USING (
    (
      org_id = current_setting('app.current_org_id', true)::uuid
      AND user_has_org_access_crmecoup(auth.uid(), org_id)
      AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
    )
    OR is_super_admin_crmecoup(auth.uid())
  );

-- =====================================================
-- products_crmecoup
-- =====================================================

DROP POLICY IF EXISTS "products_insert" ON products_crmecoup;
DROP POLICY IF EXISTS "products_update" ON products_crmecoup;
DROP POLICY IF EXISTS "products_delete" ON products_crmecoup;

CREATE POLICY "products_insert" ON products_crmecoup FOR INSERT
  WITH CHECK (
    (
      org_id = current_setting('app.current_org_id', true)::uuid
      AND user_has_org_access_crmecoup(auth.uid(), org_id)
      AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
    )
    OR is_super_admin_crmecoup(auth.uid())
  );
CREATE POLICY "products_update" ON products_crmecoup FOR UPDATE
  USING (
    (
      org_id = current_setting('app.current_org_id', true)::uuid
      AND user_has_org_access_crmecoup(auth.uid(), org_id)
      AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
    )
    OR is_super_admin_crmecoup(auth.uid())
  );
CREATE POLICY "products_delete" ON products_crmecoup FOR DELETE
  USING (
    (
      org_id = current_setting('app.current_org_id', true)::uuid
      AND user_has_org_access_crmecoup(auth.uid(), org_id)
      AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
    )
    OR is_super_admin_crmecoup(auth.uid())
  );

-- =====================================================
-- loss_reasons_crmecoup
-- =====================================================

DROP POLICY IF EXISTS "loss_reasons_insert" ON loss_reasons_crmecoup;
DROP POLICY IF EXISTS "loss_reasons_update" ON loss_reasons_crmecoup;
DROP POLICY IF EXISTS "loss_reasons_delete" ON loss_reasons_crmecoup;

CREATE POLICY "loss_reasons_insert" ON loss_reasons_crmecoup FOR INSERT
  WITH CHECK (
    (
      org_id = current_setting('app.current_org_id', true)::uuid
      AND user_has_org_access_crmecoup(auth.uid(), org_id)
      AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
    )
    OR is_super_admin_crmecoup(auth.uid())
  );
CREATE POLICY "loss_reasons_update" ON loss_reasons_crmecoup FOR UPDATE
  USING (
    (
      org_id = current_setting('app.current_org_id', true)::uuid
      AND user_has_org_access_crmecoup(auth.uid(), org_id)
      AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
    )
    OR is_super_admin_crmecoup(auth.uid())
  );
CREATE POLICY "loss_reasons_delete" ON loss_reasons_crmecoup FOR DELETE
  USING (
    (
      org_id = current_setting('app.current_org_id', true)::uuid
      AND user_has_org_access_crmecoup(auth.uid(), org_id)
      AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
    )
    OR is_super_admin_crmecoup(auth.uid())
  );

-- =====================================================
-- lists_crmecoup
-- =====================================================

DROP POLICY IF EXISTS "lists_insert" ON lists_crmecoup;
DROP POLICY IF EXISTS "lists_update" ON lists_crmecoup;
DROP POLICY IF EXISTS "lists_delete" ON lists_crmecoup;

CREATE POLICY "lists_insert" ON lists_crmecoup FOR INSERT
  WITH CHECK (
    (
      org_id = current_setting('app.current_org_id', true)::uuid
      AND user_has_org_access_crmecoup(auth.uid(), org_id)
      AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
    )
    OR is_super_admin_crmecoup(auth.uid())
  );
CREATE POLICY "lists_update" ON lists_crmecoup FOR UPDATE
  USING (
    (
      org_id = current_setting('app.current_org_id', true)::uuid
      AND user_has_org_access_crmecoup(auth.uid(), org_id)
      AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
    )
    OR is_super_admin_crmecoup(auth.uid())
  );
CREATE POLICY "lists_delete" ON lists_crmecoup FOR DELETE
  USING (
    (
      org_id = current_setting('app.current_org_id', true)::uuid
      AND user_has_org_access_crmecoup(auth.uid(), org_id)
      AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
    )
    OR is_super_admin_crmecoup(auth.uid())
  );

-- =====================================================
-- custom_fields_crmecoup
-- =====================================================

DROP POLICY IF EXISTS "custom_fields_insert" ON custom_fields_crmecoup;
DROP POLICY IF EXISTS "custom_fields_update" ON custom_fields_crmecoup;
DROP POLICY IF EXISTS "custom_fields_delete" ON custom_fields_crmecoup;

CREATE POLICY "custom_fields_insert" ON custom_fields_crmecoup FOR INSERT
  WITH CHECK (
    (
      org_id = current_setting('app.current_org_id', true)::uuid
      AND user_has_org_access_crmecoup(auth.uid(), org_id)
      AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
    )
    OR is_super_admin_crmecoup(auth.uid())
  );
CREATE POLICY "custom_fields_update" ON custom_fields_crmecoup FOR UPDATE
  USING (
    (
      org_id = current_setting('app.current_org_id', true)::uuid
      AND user_has_org_access_crmecoup(auth.uid(), org_id)
      AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
    )
    OR is_super_admin_crmecoup(auth.uid())
  );
CREATE POLICY "custom_fields_delete" ON custom_fields_crmecoup FOR DELETE
  USING (
    (
      org_id = current_setting('app.current_org_id', true)::uuid
      AND user_has_org_access_crmecoup(auth.uid(), org_id)
      AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
    )
    OR is_super_admin_crmecoup(auth.uid())
  );

-- =====================================================
-- departments_crmecoup
-- =====================================================

DROP POLICY IF EXISTS "departments_insert" ON departments_crmecoup;
DROP POLICY IF EXISTS "departments_update" ON departments_crmecoup;
DROP POLICY IF EXISTS "departments_delete" ON departments_crmecoup;

CREATE POLICY "departments_insert" ON departments_crmecoup FOR INSERT
  WITH CHECK (
    (
      org_id = current_setting('app.current_org_id', true)::uuid
      AND user_has_org_access_crmecoup(auth.uid(), org_id)
      AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
    )
    OR is_super_admin_crmecoup(auth.uid())
  );
CREATE POLICY "departments_update" ON departments_crmecoup FOR UPDATE
  USING (
    (
      org_id = current_setting('app.current_org_id', true)::uuid
      AND user_has_org_access_crmecoup(auth.uid(), org_id)
      AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
    )
    OR is_super_admin_crmecoup(auth.uid())
  );
CREATE POLICY "departments_delete" ON departments_crmecoup FOR DELETE
  USING (
    (
      org_id = current_setting('app.current_org_id', true)::uuid
      AND user_has_org_access_crmecoup(auth.uid(), org_id)
      AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
    )
    OR is_super_admin_crmecoup(auth.uid())
  );

-- =====================================================
-- working_hours_crmecoup
-- =====================================================

DROP POLICY IF EXISTS "working_hours_insert" ON working_hours_crmecoup;
DROP POLICY IF EXISTS "working_hours_update" ON working_hours_crmecoup;
DROP POLICY IF EXISTS "working_hours_delete" ON working_hours_crmecoup;

CREATE POLICY "working_hours_insert" ON working_hours_crmecoup FOR INSERT
  WITH CHECK (
    (
      org_id = current_setting('app.current_org_id', true)::uuid
      AND user_has_org_access_crmecoup(auth.uid(), org_id)
      AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
    )
    OR is_super_admin_crmecoup(auth.uid())
  );
CREATE POLICY "working_hours_update" ON working_hours_crmecoup FOR UPDATE
  USING (
    (
      org_id = current_setting('app.current_org_id', true)::uuid
      AND user_has_org_access_crmecoup(auth.uid(), org_id)
      AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
    )
    OR is_super_admin_crmecoup(auth.uid())
  );
CREATE POLICY "working_hours_delete" ON working_hours_crmecoup FOR DELETE
  USING (
    (
      org_id = current_setting('app.current_org_id', true)::uuid
      AND user_has_org_access_crmecoup(auth.uid(), org_id)
      AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
    )
    OR is_super_admin_crmecoup(auth.uid())
  );

-- =====================================================
-- activity_types_crmecoup
-- =====================================================

DROP POLICY IF EXISTS "activity_types_insert" ON activity_types_crmecoup;
DROP POLICY IF EXISTS "activity_types_update" ON activity_types_crmecoup;
DROP POLICY IF EXISTS "activity_types_delete" ON activity_types_crmecoup;

CREATE POLICY "activity_types_insert" ON activity_types_crmecoup FOR INSERT
  WITH CHECK (
    (
      org_id = current_setting('app.current_org_id', true)::uuid
      AND user_has_org_access_crmecoup(auth.uid(), org_id)
      AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
    )
    OR is_super_admin_crmecoup(auth.uid())
  );
CREATE POLICY "activity_types_update" ON activity_types_crmecoup FOR UPDATE
  USING (
    (
      org_id = current_setting('app.current_org_id', true)::uuid
      AND user_has_org_access_crmecoup(auth.uid(), org_id)
      AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
    )
    OR is_super_admin_crmecoup(auth.uid())
  );
CREATE POLICY "activity_types_delete" ON activity_types_crmecoup FOR DELETE
  USING (
    (
      org_id = current_setting('app.current_org_id', true)::uuid
      AND user_has_org_access_crmecoup(auth.uid(), org_id)
      AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
    )
    OR is_super_admin_crmecoup(auth.uid())
  );

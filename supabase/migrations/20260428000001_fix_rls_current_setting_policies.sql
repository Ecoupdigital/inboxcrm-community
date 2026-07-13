-- ============================================================
-- Fix RLS policies that depend on current_setting('app.current_org_id')
--
-- Problem: PostgREST connection pool doesn't carry session variables
-- between requests, so current_setting() returns empty/null and
-- the policy fails with 403.
--
-- Solution: Replace current_setting() checks with
-- user_has_org_access_crmecoup(auth.uid(), org_id) which verifies
-- membership directly.
-- ============================================================

-- tags_crmecoup
DROP POLICY IF EXISTS tags_select ON tags_crmecoup;
CREATE POLICY tags_select ON tags_crmecoup
  FOR SELECT USING (user_has_org_access_crmecoup(auth.uid(), org_id));

DROP POLICY IF EXISTS tags_insert_tenant ON tags_crmecoup;
CREATE POLICY tags_insert_tenant ON tags_crmecoup
  FOR INSERT TO authenticated
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));

DROP POLICY IF EXISTS tags_update_tenant ON tags_crmecoup;
CREATE POLICY tags_update_tenant ON tags_crmecoup
  FOR UPDATE TO authenticated
  USING (user_has_org_access_crmecoup(auth.uid(), org_id))
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));

DROP POLICY IF EXISTS tags_delete_tenant ON tags_crmecoup;
CREATE POLICY tags_delete_tenant ON tags_crmecoup
  FOR DELETE TO authenticated
  USING (user_has_org_access_crmecoup(auth.uid(), org_id));

-- products_crmecoup
DROP POLICY IF EXISTS products_select ON products_crmecoup;
CREATE POLICY products_select ON products_crmecoup
  FOR SELECT USING (user_has_org_access_crmecoup(auth.uid(), org_id));

-- loss_reasons_crmecoup
DROP POLICY IF EXISTS loss_reasons_select ON loss_reasons_crmecoup;
CREATE POLICY loss_reasons_select ON loss_reasons_crmecoup
  FOR SELECT USING (user_has_org_access_crmecoup(auth.uid(), org_id));

-- lists_crmecoup
DROP POLICY IF EXISTS lists_select ON lists_crmecoup;
CREATE POLICY lists_select ON lists_crmecoup
  FOR SELECT USING (user_has_org_access_crmecoup(auth.uid(), org_id));

-- custom_fields_crmecoup
DROP POLICY IF EXISTS custom_fields_select ON custom_fields_crmecoup;
CREATE POLICY custom_fields_select ON custom_fields_crmecoup
  FOR SELECT USING (user_has_org_access_crmecoup(auth.uid(), org_id));

-- departments_crmecoup
DROP POLICY IF EXISTS departments_select ON departments_crmecoup;
CREATE POLICY departments_select ON departments_crmecoup
  FOR SELECT USING (user_has_org_access_crmecoup(auth.uid(), org_id));

-- working_hours_crmecoup
DROP POLICY IF EXISTS working_hours_select ON working_hours_crmecoup;
CREATE POLICY working_hours_select ON working_hours_crmecoup
  FOR SELECT USING (user_has_org_access_crmecoup(auth.uid(), org_id));

-- activity_types_crmecoup
DROP POLICY IF EXISTS activity_types_select ON activity_types_crmecoup;
CREATE POLICY activity_types_select ON activity_types_crmecoup
  FOR SELECT USING (user_has_org_access_crmecoup(auth.uid(), org_id));

-- macros_crmecoup (all 4 operations)
DROP POLICY IF EXISTS macros_select ON macros_crmecoup;
CREATE POLICY macros_select ON macros_crmecoup
  FOR SELECT USING (user_has_org_access_crmecoup(auth.uid(), org_id));

DROP POLICY IF EXISTS macros_insert ON macros_crmecoup;
CREATE POLICY macros_insert ON macros_crmecoup
  FOR INSERT TO authenticated
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));

DROP POLICY IF EXISTS macros_update ON macros_crmecoup;
CREATE POLICY macros_update ON macros_crmecoup
  FOR UPDATE TO authenticated
  USING (user_has_org_access_crmecoup(auth.uid(), org_id))
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));

DROP POLICY IF EXISTS macros_delete ON macros_crmecoup;
CREATE POLICY macros_delete ON macros_crmecoup
  FOR DELETE TO authenticated
  USING (user_has_org_access_crmecoup(auth.uid(), org_id));

-- conversation_views_crmecoup (all 4 operations)
DROP POLICY IF EXISTS views_select ON conversation_views_crmecoup;
CREATE POLICY views_select ON conversation_views_crmecoup
  FOR SELECT USING (user_has_org_access_crmecoup(auth.uid(), org_id));

DROP POLICY IF EXISTS views_insert ON conversation_views_crmecoup;
CREATE POLICY views_insert ON conversation_views_crmecoup
  FOR INSERT TO authenticated
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));

DROP POLICY IF EXISTS views_update ON conversation_views_crmecoup;
CREATE POLICY views_update ON conversation_views_crmecoup
  FOR UPDATE TO authenticated
  USING (user_has_org_access_crmecoup(auth.uid(), org_id))
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));

DROP POLICY IF EXISTS views_delete ON conversation_views_crmecoup;
CREATE POLICY views_delete ON conversation_views_crmecoup
  FOR DELETE TO authenticated
  USING (user_has_org_access_crmecoup(auth.uid(), org_id));

-- conversation_sla_config_crmecoup (already fixed inline, persist in migration)
DROP POLICY IF EXISTS csc_org_access ON conversation_sla_config_crmecoup;
DROP POLICY IF EXISTS csc_select ON conversation_sla_config_crmecoup;
DROP POLICY IF EXISTS csc_insert ON conversation_sla_config_crmecoup;
DROP POLICY IF EXISTS csc_update ON conversation_sla_config_crmecoup;
DROP POLICY IF EXISTS csc_delete ON conversation_sla_config_crmecoup;

CREATE POLICY csc_select ON conversation_sla_config_crmecoup
  FOR SELECT USING (user_has_org_access_crmecoup(auth.uid(), org_id));
CREATE POLICY csc_insert ON conversation_sla_config_crmecoup
  FOR INSERT WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));
CREATE POLICY csc_update ON conversation_sla_config_crmecoup
  FOR UPDATE
  USING (user_has_org_access_crmecoup(auth.uid(), org_id))
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));
CREATE POLICY csc_delete ON conversation_sla_config_crmecoup
  FOR DELETE USING (user_has_org_access_crmecoup(auth.uid(), org_id));

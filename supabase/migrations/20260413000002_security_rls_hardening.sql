-- Migration: Security RLS Hardening - Phase 16
-- Date: 2026-04-13
-- Requirements: SEC-013, SEC-014, SEC-015, SEC-016
-- Description:
--   SEC-013: memberships UPDATE/INSERT/DELETE requer owner/admin
--   SEC-014: automations, channels role-aware (admin/owner para mutations)
--   SEC-015: user_permissions grants requer admin
--   SEC-016: 10 tabelas de 2026 com auth.uid() + role check
--
-- BREAKING CHANGE: Viewers e agents nao podem mais:
--   - Alterar memberships (escalar roles)
--   - Criar/editar/deletar automations, channels
--   - Grant permissions a outros usuarios
--   - Modificar settings tables (tags, products, etc.)

-- =====================================================
-- HELPER FUNCTION: user_has_org_role_crmecoup
-- =====================================================

CREATE OR REPLACE FUNCTION user_has_org_role_crmecoup(
  org_id_param UUID,
  allowed_roles TEXT[]
)
RETURNS BOOLEAN
LANGUAGE SQL
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM memberships_crmecoup
    WHERE org_id = org_id_param
    AND user_id = auth.uid()
    AND role = ANY(allowed_roles)
  );
$$;

-- =====================================================
-- SEC-013: memberships_crmecoup - role check owner/admin
-- =====================================================

-- DROP existing INSERT/UPDATE/DELETE policies (keep SELECT intact)
DROP POLICY IF EXISTS "Users can insert current org memberships" ON memberships_crmecoup;
DROP POLICY IF EXISTS "Users can update current org memberships" ON memberships_crmecoup;
DROP POLICY IF EXISTS "Users can delete current org memberships" ON memberships_crmecoup;

-- INSERT: only owners and admins can add members
CREATE POLICY "Only owners and admins can insert memberships" ON memberships_crmecoup
FOR INSERT
WITH CHECK (
  (
    current_org_matches(org_id)
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
  )
  OR is_super_admin_crmecoup(auth.uid())
);

-- UPDATE: only owners and admins can change roles/status
CREATE POLICY "Only owners and admins can update memberships" ON memberships_crmecoup
FOR UPDATE
USING (
  (
    current_org_matches(org_id)
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
  )
  OR is_super_admin_crmecoup(auth.uid())
);

-- DELETE: only owners and admins can remove members
CREATE POLICY "Only owners and admins can delete memberships" ON memberships_crmecoup
FOR DELETE
USING (
  (
    current_org_matches(org_id)
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
  )
  OR is_super_admin_crmecoup(auth.uid())
);

-- =====================================================
-- SEC-015: user_permissions_crmecoup - admin only grants
-- =====================================================

-- DROP the old FOR ALL policy that allowed any member to grant permissions
DROP POLICY IF EXISTS "Users can manage org permissions" ON user_permissions_crmecoup;

-- SELECT: any org member can view permissions
CREATE POLICY "Users can view org permissions" ON user_permissions_crmecoup
FOR SELECT
USING (
  user_has_org_access_crmecoup(auth.uid(), org_id)
);

-- INSERT: only owner/admin can grant permissions
CREATE POLICY "Only admins can grant permissions" ON user_permissions_crmecoup
FOR INSERT
WITH CHECK (
  user_has_org_access_crmecoup(auth.uid(), org_id)
  AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
);

-- UPDATE: only owner/admin can modify permissions
CREATE POLICY "Only admins can update permissions" ON user_permissions_crmecoup
FOR UPDATE
USING (
  user_has_org_access_crmecoup(auth.uid(), org_id)
  AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
);

-- DELETE: only owner/admin can revoke permissions
CREATE POLICY "Only admins can delete permissions" ON user_permissions_crmecoup
FOR DELETE
USING (
  user_has_org_access_crmecoup(auth.uid(), org_id)
  AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
);

-- =====================================================
-- SEC-014: automations_crmecoup - role-aware policies
-- =====================================================

DROP POLICY IF EXISTS "Users can view automations from their org" ON automations_crmecoup;
DROP POLICY IF EXISTS "Users can create automations in their org" ON automations_crmecoup;
DROP POLICY IF EXISTS "Users can update automations in their org" ON automations_crmecoup;
DROP POLICY IF EXISTS "Users can delete automations in their org" ON automations_crmecoup;

-- SELECT: all org members can view automations
CREATE POLICY "Members can view automations" ON automations_crmecoup
FOR SELECT
USING (user_has_org_access_crmecoup(auth.uid(), org_id));

-- INSERT: only owner/admin can create automations
CREATE POLICY "Admins can create automations" ON automations_crmecoup
FOR INSERT
WITH CHECK (
  user_has_org_access_crmecoup(auth.uid(), org_id)
  AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
);

-- UPDATE: only owner/admin can modify automations
CREATE POLICY "Admins can update automations" ON automations_crmecoup
FOR UPDATE
USING (
  user_has_org_access_crmecoup(auth.uid(), org_id)
  AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
);

-- DELETE: only owner/admin can remove automations
CREATE POLICY "Admins can delete automations" ON automations_crmecoup
FOR DELETE
USING (
  user_has_org_access_crmecoup(auth.uid(), org_id)
  AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
);

-- =====================================================
-- SEC-014: channels_crmecoup - role-aware policies
-- =====================================================

DROP POLICY IF EXISTS "channels_select_policy" ON channels_crmecoup;
DROP POLICY IF EXISTS "channels_insert_policy" ON channels_crmecoup;
DROP POLICY IF EXISTS "channels_update_policy" ON channels_crmecoup;
DROP POLICY IF EXISTS "channels_delete_policy" ON channels_crmecoup;
DROP POLICY IF EXISTS "Users can access current org channels" ON channels_crmecoup;

-- SELECT: all org members can view channels
CREATE POLICY "Members can view channels" ON channels_crmecoup
FOR SELECT
USING (
  current_org_matches(org_id)
  AND user_has_org_access_crmecoup(auth.uid(), org_id)
);

-- INSERT: only owner/admin can create channels
CREATE POLICY "Admins can create channels" ON channels_crmecoup
FOR INSERT
WITH CHECK (
  current_org_matches(org_id)
  AND user_has_org_access_crmecoup(auth.uid(), org_id)
  AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
);

-- UPDATE: only owner/admin can modify channels
CREATE POLICY "Admins can update channels" ON channels_crmecoup
FOR UPDATE
USING (
  current_org_matches(org_id)
  AND user_has_org_access_crmecoup(auth.uid(), org_id)
  AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
);

-- DELETE: only owner/admin can remove channels
CREATE POLICY "Admins can delete channels" ON channels_crmecoup
FOR DELETE
USING (
  current_org_matches(org_id)
  AND user_has_org_access_crmecoup(auth.uid(), org_id)
  AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
);

-- =====================================================
-- SEC-016: Settings tables (2026) - auth.uid() + role check
-- =====================================================
-- These 8 tables only used current_setting('app.current_org_id') without
-- verifying auth.uid(), allowing session variable spoofing.
-- Now: SELECT for all members, INSERT/UPDATE/DELETE for owner/admin only.

-- ----- tags_crmecoup -----
DROP POLICY IF EXISTS "tags_select" ON tags_crmecoup;
DROP POLICY IF EXISTS "tags_insert" ON tags_crmecoup;
DROP POLICY IF EXISTS "tags_update" ON tags_crmecoup;
DROP POLICY IF EXISTS "tags_delete" ON tags_crmecoup;

CREATE POLICY "tags_select" ON tags_crmecoup FOR SELECT
  USING (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
  );
CREATE POLICY "tags_insert" ON tags_crmecoup FOR INSERT
  WITH CHECK (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
  );
CREATE POLICY "tags_update" ON tags_crmecoup FOR UPDATE
  USING (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
  );
CREATE POLICY "tags_delete" ON tags_crmecoup FOR DELETE
  USING (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
  );

-- ----- products_crmecoup -----
DROP POLICY IF EXISTS "products_select" ON products_crmecoup;
DROP POLICY IF EXISTS "products_insert" ON products_crmecoup;
DROP POLICY IF EXISTS "products_update" ON products_crmecoup;
DROP POLICY IF EXISTS "products_delete" ON products_crmecoup;

CREATE POLICY "products_select" ON products_crmecoup FOR SELECT
  USING (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
  );
CREATE POLICY "products_insert" ON products_crmecoup FOR INSERT
  WITH CHECK (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
  );
CREATE POLICY "products_update" ON products_crmecoup FOR UPDATE
  USING (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
  );
CREATE POLICY "products_delete" ON products_crmecoup FOR DELETE
  USING (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
  );

-- ----- loss_reasons_crmecoup -----
DROP POLICY IF EXISTS "loss_reasons_select" ON loss_reasons_crmecoup;
DROP POLICY IF EXISTS "loss_reasons_insert" ON loss_reasons_crmecoup;
DROP POLICY IF EXISTS "loss_reasons_update" ON loss_reasons_crmecoup;
DROP POLICY IF EXISTS "loss_reasons_delete" ON loss_reasons_crmecoup;

CREATE POLICY "loss_reasons_select" ON loss_reasons_crmecoup FOR SELECT
  USING (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
  );
CREATE POLICY "loss_reasons_insert" ON loss_reasons_crmecoup FOR INSERT
  WITH CHECK (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
  );
CREATE POLICY "loss_reasons_update" ON loss_reasons_crmecoup FOR UPDATE
  USING (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
  );
CREATE POLICY "loss_reasons_delete" ON loss_reasons_crmecoup FOR DELETE
  USING (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
  );

-- ----- lists_crmecoup -----
DROP POLICY IF EXISTS "lists_select" ON lists_crmecoup;
DROP POLICY IF EXISTS "lists_insert" ON lists_crmecoup;
DROP POLICY IF EXISTS "lists_update" ON lists_crmecoup;
DROP POLICY IF EXISTS "lists_delete" ON lists_crmecoup;

CREATE POLICY "lists_select" ON lists_crmecoup FOR SELECT
  USING (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
  );
CREATE POLICY "lists_insert" ON lists_crmecoup FOR INSERT
  WITH CHECK (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
  );
CREATE POLICY "lists_update" ON lists_crmecoup FOR UPDATE
  USING (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
  );
CREATE POLICY "lists_delete" ON lists_crmecoup FOR DELETE
  USING (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
  );

-- ----- custom_fields_crmecoup -----
DROP POLICY IF EXISTS "custom_fields_select" ON custom_fields_crmecoup;
DROP POLICY IF EXISTS "custom_fields_insert" ON custom_fields_crmecoup;
DROP POLICY IF EXISTS "custom_fields_update" ON custom_fields_crmecoup;
DROP POLICY IF EXISTS "custom_fields_delete" ON custom_fields_crmecoup;

CREATE POLICY "custom_fields_select" ON custom_fields_crmecoup FOR SELECT
  USING (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
  );
CREATE POLICY "custom_fields_insert" ON custom_fields_crmecoup FOR INSERT
  WITH CHECK (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
  );
CREATE POLICY "custom_fields_update" ON custom_fields_crmecoup FOR UPDATE
  USING (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
  );
CREATE POLICY "custom_fields_delete" ON custom_fields_crmecoup FOR DELETE
  USING (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
  );

-- ----- departments_crmecoup -----
DROP POLICY IF EXISTS "departments_select" ON departments_crmecoup;
DROP POLICY IF EXISTS "departments_insert" ON departments_crmecoup;
DROP POLICY IF EXISTS "departments_update" ON departments_crmecoup;
DROP POLICY IF EXISTS "departments_delete" ON departments_crmecoup;

CREATE POLICY "departments_select" ON departments_crmecoup FOR SELECT
  USING (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
  );
CREATE POLICY "departments_insert" ON departments_crmecoup FOR INSERT
  WITH CHECK (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
  );
CREATE POLICY "departments_update" ON departments_crmecoup FOR UPDATE
  USING (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
  );
CREATE POLICY "departments_delete" ON departments_crmecoup FOR DELETE
  USING (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
  );

-- ----- working_hours_crmecoup -----
DROP POLICY IF EXISTS "working_hours_select" ON working_hours_crmecoup;
DROP POLICY IF EXISTS "working_hours_insert" ON working_hours_crmecoup;
DROP POLICY IF EXISTS "working_hours_update" ON working_hours_crmecoup;
DROP POLICY IF EXISTS "working_hours_delete" ON working_hours_crmecoup;

CREATE POLICY "working_hours_select" ON working_hours_crmecoup FOR SELECT
  USING (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
  );
CREATE POLICY "working_hours_insert" ON working_hours_crmecoup FOR INSERT
  WITH CHECK (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
  );
CREATE POLICY "working_hours_update" ON working_hours_crmecoup FOR UPDATE
  USING (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
  );
CREATE POLICY "working_hours_delete" ON working_hours_crmecoup FOR DELETE
  USING (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
  );

-- ----- activity_types_crmecoup -----
DROP POLICY IF EXISTS "activity_types_select" ON activity_types_crmecoup;
DROP POLICY IF EXISTS "activity_types_insert" ON activity_types_crmecoup;
DROP POLICY IF EXISTS "activity_types_update" ON activity_types_crmecoup;
DROP POLICY IF EXISTS "activity_types_delete" ON activity_types_crmecoup;

CREATE POLICY "activity_types_select" ON activity_types_crmecoup FOR SELECT
  USING (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
  );
CREATE POLICY "activity_types_insert" ON activity_types_crmecoup FOR INSERT
  WITH CHECK (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
  );
CREATE POLICY "activity_types_update" ON activity_types_crmecoup FOR UPDATE
  USING (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
  );
CREATE POLICY "activity_types_delete" ON activity_types_crmecoup FOR DELETE
  USING (
    org_id = current_setting('app.current_org_id', true)::uuid
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
    AND user_has_org_role_crmecoup(org_id, ARRAY['owner', 'admin'])
  );

-- =====================================================
-- SEC-016: Macros and Views (2026) - auth.uid() + role check
-- =====================================================
-- These 2 tables used FOR ALL with only session variable check.
-- Now: separate policies with auth.uid() verification.

-- ----- macros_crmecoup -----
DROP POLICY IF EXISTS "macros_org_isolation" ON macros_crmecoup;

CREATE POLICY "macros_select" ON macros_crmecoup FOR SELECT
  USING (
    org_id::text = current_setting('app.current_org_id', true)
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
  );
CREATE POLICY "macros_insert" ON macros_crmecoup FOR INSERT
  WITH CHECK (
    org_id::text = current_setting('app.current_org_id', true)
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
  );
CREATE POLICY "macros_update" ON macros_crmecoup FOR UPDATE
  USING (
    org_id::text = current_setting('app.current_org_id', true)
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
  );
CREATE POLICY "macros_delete" ON macros_crmecoup FOR DELETE
  USING (
    org_id::text = current_setting('app.current_org_id', true)
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
  );

-- ----- conversation_views_crmecoup -----
DROP POLICY IF EXISTS "views_org_isolation" ON conversation_views_crmecoup;

CREATE POLICY "views_select" ON conversation_views_crmecoup FOR SELECT
  USING (
    org_id::text = current_setting('app.current_org_id', true)
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
  );
CREATE POLICY "views_insert" ON conversation_views_crmecoup FOR INSERT
  WITH CHECK (
    org_id::text = current_setting('app.current_org_id', true)
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
  );
CREATE POLICY "views_update" ON conversation_views_crmecoup FOR UPDATE
  USING (
    org_id::text = current_setting('app.current_org_id', true)
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
  );
CREATE POLICY "views_delete" ON conversation_views_crmecoup FOR DELETE
  USING (
    org_id::text = current_setting('app.current_org_id', true)
    AND user_has_org_access_crmecoup(auth.uid(), org_id)
  );

-- =====================================================
-- FUNCTION COMMENT
-- =====================================================

COMMENT ON FUNCTION user_has_org_role_crmecoup(UUID, TEXT[]) IS
'Helper: verifica se auth.uid() tem uma das roles especificadas na org. Usado em RLS policies.';

-- =====================================================
-- VERIFICACAO: Listar todas as policies criadas
-- =====================================================
-- Para verificar apos aplicar, executar:
-- SELECT tablename, policyname, cmd, permissive
-- FROM pg_policies
-- WHERE tablename IN (
--   'memberships_crmecoup', 'user_permissions_crmecoup',
--   'automations_crmecoup', 'channels_crmecoup',
--   'tags_crmecoup', 'products_crmecoup', 'loss_reasons_crmecoup',
--   'lists_crmecoup', 'custom_fields_crmecoup', 'departments_crmecoup',
--   'working_hours_crmecoup', 'activity_types_crmecoup',
--   'macros_crmecoup', 'conversation_views_crmecoup'
-- )
-- ORDER BY tablename, cmd;

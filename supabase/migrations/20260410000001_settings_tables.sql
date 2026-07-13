-- Migration: Create Settings tables for Tags, Products, Loss Reasons, Lists,
-- Custom Fields, Departments, Working Hours, and Activity Types

-- 1. Tags
CREATE TABLE IF NOT EXISTS tags_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT 'blue',
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE tags_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "tags_select" ON tags_crmecoup FOR SELECT
  USING (org_id = current_setting('app.current_org_id')::uuid);
CREATE POLICY "tags_insert" ON tags_crmecoup FOR INSERT
  WITH CHECK (org_id = current_setting('app.current_org_id')::uuid);
CREATE POLICY "tags_update" ON tags_crmecoup FOR UPDATE
  USING (org_id = current_setting('app.current_org_id')::uuid);
CREATE POLICY "tags_delete" ON tags_crmecoup FOR DELETE
  USING (org_id = current_setting('app.current_org_id')::uuid);

CREATE INDEX idx_tags_org_id ON tags_crmecoup(org_id);

-- 2. Products
CREATE TABLE IF NOT EXISTS products_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sku TEXT,
  price DECIMAL(12,2) NOT NULL DEFAULT 0,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE products_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "products_select" ON products_crmecoup FOR SELECT
  USING (org_id = current_setting('app.current_org_id')::uuid);
CREATE POLICY "products_insert" ON products_crmecoup FOR INSERT
  WITH CHECK (org_id = current_setting('app.current_org_id')::uuid);
CREATE POLICY "products_update" ON products_crmecoup FOR UPDATE
  USING (org_id = current_setting('app.current_org_id')::uuid);
CREATE POLICY "products_delete" ON products_crmecoup FOR DELETE
  USING (org_id = current_setting('app.current_org_id')::uuid);

CREATE INDEX idx_products_org_id ON products_crmecoup(org_id);

-- 3. Loss Reasons
CREATE TABLE IF NOT EXISTS loss_reasons_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  is_required BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE loss_reasons_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "loss_reasons_select" ON loss_reasons_crmecoup FOR SELECT
  USING (org_id = current_setting('app.current_org_id')::uuid);
CREATE POLICY "loss_reasons_insert" ON loss_reasons_crmecoup FOR INSERT
  WITH CHECK (org_id = current_setting('app.current_org_id')::uuid);
CREATE POLICY "loss_reasons_update" ON loss_reasons_crmecoup FOR UPDATE
  USING (org_id = current_setting('app.current_org_id')::uuid);
CREATE POLICY "loss_reasons_delete" ON loss_reasons_crmecoup FOR DELETE
  USING (org_id = current_setting('app.current_org_id')::uuid);

CREATE INDEX idx_loss_reasons_org_id ON loss_reasons_crmecoup(org_id);

-- 4. Lists
CREATE TABLE IF NOT EXISTS lists_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE lists_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "lists_select" ON lists_crmecoup FOR SELECT
  USING (org_id = current_setting('app.current_org_id')::uuid);
CREATE POLICY "lists_insert" ON lists_crmecoup FOR INSERT
  WITH CHECK (org_id = current_setting('app.current_org_id')::uuid);
CREATE POLICY "lists_update" ON lists_crmecoup FOR UPDATE
  USING (org_id = current_setting('app.current_org_id')::uuid);
CREATE POLICY "lists_delete" ON lists_crmecoup FOR DELETE
  USING (org_id = current_setting('app.current_org_id')::uuid);

CREATE INDEX idx_lists_org_id ON lists_crmecoup(org_id);

-- 5. Custom Fields
CREATE TABLE IF NOT EXISTS custom_fields_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  field_type TEXT NOT NULL DEFAULT 'text',
  entity_type TEXT NOT NULL DEFAULT 'lead',
  description TEXT,
  is_private BOOLEAN NOT NULL DEFAULT false,
  is_always_visible BOOLEAN NOT NULL DEFAULT false,
  group_name TEXT,
  position INT NOT NULL DEFAULT 0,
  options JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT custom_fields_field_type_check CHECK (field_type IN ('text', 'number', 'date', 'select', 'multiselect', 'boolean', 'url', 'email', 'phone')),
  CONSTRAINT custom_fields_entity_type_check CHECK (entity_type IN ('lead', 'deal'))
);

ALTER TABLE custom_fields_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "custom_fields_select" ON custom_fields_crmecoup FOR SELECT
  USING (org_id = current_setting('app.current_org_id')::uuid);
CREATE POLICY "custom_fields_insert" ON custom_fields_crmecoup FOR INSERT
  WITH CHECK (org_id = current_setting('app.current_org_id')::uuid);
CREATE POLICY "custom_fields_update" ON custom_fields_crmecoup FOR UPDATE
  USING (org_id = current_setting('app.current_org_id')::uuid);
CREATE POLICY "custom_fields_delete" ON custom_fields_crmecoup FOR DELETE
  USING (org_id = current_setting('app.current_org_id')::uuid);

CREATE INDEX idx_custom_fields_org_id ON custom_fields_crmecoup(org_id);
CREATE INDEX idx_custom_fields_entity_type ON custom_fields_crmecoup(org_id, entity_type);

-- 6. Departments
CREATE TABLE IF NOT EXISTS departments_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE departments_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "departments_select" ON departments_crmecoup FOR SELECT
  USING (org_id = current_setting('app.current_org_id')::uuid);
CREATE POLICY "departments_insert" ON departments_crmecoup FOR INSERT
  WITH CHECK (org_id = current_setting('app.current_org_id')::uuid);
CREATE POLICY "departments_update" ON departments_crmecoup FOR UPDATE
  USING (org_id = current_setting('app.current_org_id')::uuid);
CREATE POLICY "departments_delete" ON departments_crmecoup FOR DELETE
  USING (org_id = current_setting('app.current_org_id')::uuid);

CREATE INDEX idx_departments_org_id ON departments_crmecoup(org_id);

-- 7. Working Hours
CREATE TABLE IF NOT EXISTS working_hours_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  schedule JSONB NOT NULL DEFAULT '{
    "monday": {"enabled": true, "start": "09:00", "end": "18:00"},
    "tuesday": {"enabled": true, "start": "09:00", "end": "18:00"},
    "wednesday": {"enabled": true, "start": "09:00", "end": "18:00"},
    "thursday": {"enabled": true, "start": "09:00", "end": "18:00"},
    "friday": {"enabled": true, "start": "09:00", "end": "18:00"},
    "saturday": {"enabled": false, "start": "09:00", "end": "13:00"},
    "sunday": {"enabled": false, "start": "09:00", "end": "13:00"}
  }'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE working_hours_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "working_hours_select" ON working_hours_crmecoup FOR SELECT
  USING (org_id = current_setting('app.current_org_id')::uuid);
CREATE POLICY "working_hours_insert" ON working_hours_crmecoup FOR INSERT
  WITH CHECK (org_id = current_setting('app.current_org_id')::uuid);
CREATE POLICY "working_hours_update" ON working_hours_crmecoup FOR UPDATE
  USING (org_id = current_setting('app.current_org_id')::uuid);
CREATE POLICY "working_hours_delete" ON working_hours_crmecoup FOR DELETE
  USING (org_id = current_setting('app.current_org_id')::uuid);

CREATE INDEX idx_working_hours_org_id ON working_hours_crmecoup(org_id);

-- 8. Activity Types
CREATE TABLE IF NOT EXISTS activity_types_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT 'CheckSquare',
  color TEXT NOT NULL DEFAULT 'blue',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE activity_types_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "activity_types_select" ON activity_types_crmecoup FOR SELECT
  USING (org_id = current_setting('app.current_org_id')::uuid);
CREATE POLICY "activity_types_insert" ON activity_types_crmecoup FOR INSERT
  WITH CHECK (org_id = current_setting('app.current_org_id')::uuid);
CREATE POLICY "activity_types_update" ON activity_types_crmecoup FOR UPDATE
  USING (org_id = current_setting('app.current_org_id')::uuid);
CREATE POLICY "activity_types_delete" ON activity_types_crmecoup FOR DELETE
  USING (org_id = current_setting('app.current_org_id')::uuid);

CREATE INDEX idx_activity_types_org_id ON activity_types_crmecoup(org_id);

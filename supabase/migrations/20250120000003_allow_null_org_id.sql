-- Allow null org_id in campaigns table
-- This migration makes org_id nullable to allow users without organization

-- First, drop the NOT NULL constraint
ALTER TABLE campaigns_crmecoup ALTER COLUMN org_id DROP NOT NULL;

-- Update the foreign key constraint to allow null
ALTER TABLE campaigns_crmecoup DROP CONSTRAINT IF EXISTS campaigns_crmecoup_org_id_fkey;
ALTER TABLE campaigns_crmecoup ADD CONSTRAINT campaigns_crmecoup_org_id_fkey 
    FOREIGN KEY (org_id) REFERENCES organizations_crmecoup(id) ON DELETE CASCADE;

-- Update RLS policies to handle null org_id
DROP POLICY IF EXISTS "Users can manage their campaigns" ON campaigns_crmecoup;
CREATE POLICY "Users can manage their campaigns" ON campaigns_crmecoup
FOR ALL USING (
    created_by = auth.uid() 
    OR (org_id IS NOT NULL AND public.user_has_org_access_crmecoup(auth.uid(), org_id))
);

-- Policy for INSERT with null org_id
DROP POLICY IF EXISTS "Users can create campaigns without org" ON campaigns_crmecoup;
CREATE POLICY "Users can create campaigns without org" ON campaigns_crmecoup
FOR INSERT WITH CHECK (
    created_by = auth.uid() 
    AND (org_id IS NULL OR public.user_has_org_access_crmecoup(auth.uid(), org_id))
);

-- Fix RLS policies for campaigns system
-- This migration fixes the RLS policies to allow proper access to campaigns

-- Drop existing policies
DROP POLICY IF EXISTS "Users can access org campaigns" ON campaigns_crmecoup;
DROP POLICY IF EXISTS "Users can access org campaign messages" ON campaign_messages_crmecoup;
DROP POLICY IF EXISTS "Users can access org campaign filters" ON campaign_filters_crmecoup;
DROP POLICY IF EXISTS "Users can access org campaign stats" ON campaign_stats_crmecoup;

-- Create more permissive policies for campaigns
-- Allow users to access campaigns they created or have org access to
CREATE POLICY "Users can manage their campaigns" ON campaigns_crmecoup
FOR ALL USING (
    created_by = auth.uid() 
    OR public.user_has_org_access_crmecoup(auth.uid(), org_id)
);

-- Allow access to campaign messages for campaigns the user can access
CREATE POLICY "Users can access campaign messages" ON campaign_messages_crmecoup
FOR ALL USING (
    campaign_id IN (
        SELECT id FROM campaigns_crmecoup 
        WHERE created_by = auth.uid() 
        OR public.user_has_org_access_crmecoup(auth.uid(), org_id)
    )
);

-- Allow access to campaign filters for campaigns the user can access
CREATE POLICY "Users can access campaign filters" ON campaign_filters_crmecoup
FOR ALL USING (
    campaign_id IN (
        SELECT id FROM campaigns_crmecoup 
        WHERE created_by = auth.uid() 
        OR public.user_has_org_access_crmecoup(auth.uid(), org_id)
    )
);

-- Allow access to campaign stats for campaigns the user can access
CREATE POLICY "Users can access campaign stats" ON campaign_stats_crmecoup
FOR ALL USING (
    campaign_id IN (
        SELECT id FROM campaigns_crmecoup 
        WHERE created_by = auth.uid() 
        OR public.user_has_org_access_crmecoup(auth.uid(), org_id)
    )
);

-- Add a fallback policy for users without org_id (for testing)
-- This allows users to create campaigns even if they don't have org_id set
CREATE POLICY "Users can create campaigns without org" ON campaigns_crmecoup
FOR INSERT WITH CHECK (
    created_by = auth.uid() 
    AND (org_id IS NULL OR public.user_has_org_access_crmecoup(auth.uid(), org_id))
);

-- Update the main policy to allow null org_id
DROP POLICY IF EXISTS "Users can manage their campaigns" ON campaigns_crmecoup;
CREATE POLICY "Users can manage their campaigns" ON campaigns_crmecoup
FOR ALL USING (
    created_by = auth.uid() 
    OR (org_id IS NOT NULL AND public.user_has_org_access_crmecoup(auth.uid(), org_id))
    OR (org_id IS NULL AND created_by = auth.uid())
);

-- Fix RLS policies for conversations to allow creation without contact_id
-- This is needed for campaign demo conversations

-- Drop existing policy
DROP POLICY IF EXISTS "Users can access org conversations" ON public.conversations_crmecoup;

-- Create new policy that allows conversations without contact_id
CREATE POLICY "Users can access org conversations" ON public.conversations_crmecoup
    FOR ALL USING (
        -- Allow if user has access to the organization
        public.user_has_org_access_crmecoup(auth.uid(), org_id)
        OR
        -- Allow if contact_id is null (for demo conversations)
        contact_id IS NULL
    );

-- Also allow INSERT for conversations without contact_id
CREATE POLICY "Users can create conversations" ON public.conversations_crmecoup
    FOR INSERT WITH CHECK (
        -- Allow if user has access to the organization
        public.user_has_org_access_crmecoup(auth.uid(), org_id)
        OR
        -- Allow if contact_id is null (for demo conversations)
        contact_id IS NULL
    );

-- Create organizations table
CREATE TABLE public.organizations_crmecoup (
    id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    name TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Create memberships table
CREATE TABLE public.memberships_crmecoup (
    id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    org_id UUID NOT NULL REFERENCES public.organizations_crmecoup(id) ON DELETE CASCADE,
    user_id UUID NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'agent', 'viewer')) DEFAULT 'agent',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    UNIQUE(org_id, user_id)
);

-- Create pipelines table
CREATE TABLE public.pipelines_crmecoup (
    id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    org_id UUID NOT NULL REFERENCES public.organizations_crmecoup(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    is_default BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Create stages table
CREATE TABLE public.stages_crmecoup (
    id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    org_id UUID NOT NULL REFERENCES public.organizations_crmecoup(id) ON DELETE CASCADE,
    pipeline_id UUID NOT NULL REFERENCES public.pipelines_crmecoup(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Create contacts table
CREATE TABLE public.contacts_crmecoup (
    id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    org_id UUID NOT NULL REFERENCES public.organizations_crmecoup(id) ON DELETE CASCADE,
    name TEXT,
    phone TEXT,
    email TEXT,
    external_id TEXT,
    attributes_json JSONB DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Create channels table
CREATE TABLE public.channels_crmecoup (
    id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    org_id UUID NOT NULL REFERENCES public.organizations_crmecoup(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('whatsapp', 'email', 'ig', 'webchat')),
    provider TEXT NOT NULL,
    config_json JSONB DEFAULT '{}',
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Create conversations table
CREATE TABLE public.conversations_crmecoup (
    id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    org_id UUID NOT NULL REFERENCES public.organizations_crmecoup(id) ON DELETE CASCADE,
    channel_id UUID NOT NULL REFERENCES public.channels_crmecoup(id) ON DELETE CASCADE,
    contact_id UUID NOT NULL REFERENCES public.contacts_crmecoup(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'assigned')),
    assignee_id UUID,
    last_message_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Create deals table
CREATE TABLE public.deals_crmecoup (
    id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    org_id UUID NOT NULL REFERENCES public.organizations_crmecoup(id) ON DELETE CASCADE,
    pipeline_id UUID NOT NULL REFERENCES public.pipelines_crmecoup(id) ON DELETE CASCADE,
    stage_id UUID NOT NULL REFERENCES public.stages_crmecoup(id) ON DELETE CASCADE,
    contact_id UUID NOT NULL REFERENCES public.contacts_crmecoup(id) ON DELETE CASCADE,
    conversation_id UUID REFERENCES public.conversations_crmecoup(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    value NUMERIC,
    intent TEXT,
    assignee_id UUID,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Create messages table
CREATE TABLE public.messages_crmecoup (
    id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    conversation_id UUID NOT NULL REFERENCES public.conversations_crmecoup(id) ON DELETE CASCADE,
    direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
    body TEXT NOT NULL,
    media_url TEXT,
    provider_message_id TEXT,
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'delivered', 'read', 'failed')),
    error_json JSONB,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Create tags table
CREATE TABLE public.tags_crmecoup (
    id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    org_id UUID NOT NULL REFERENCES public.organizations_crmecoup(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    color TEXT DEFAULT '#3b82f6',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Create conversation_tags table
CREATE TABLE public.conversation_tags_crmecoup (
    conversation_id UUID NOT NULL REFERENCES public.conversations_crmecoup(id) ON DELETE CASCADE,
    tag_id UUID NOT NULL REFERENCES public.tags_crmecoup(id) ON DELETE CASCADE,
    PRIMARY KEY (conversation_id, tag_id)
);

-- Create deal_tags table
CREATE TABLE public.deal_tags_crmecoup (
    deal_id UUID NOT NULL REFERENCES public.deals_crmecoup(id) ON DELETE CASCADE,
    tag_id UUID NOT NULL REFERENCES public.tags_crmecoup(id) ON DELETE CASCADE,
    PRIMARY KEY (deal_id, tag_id)
);

-- Create crm_rules table
CREATE TABLE public.crm_rules_crmecoup (
    id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    org_id UUID NOT NULL REFERENCES public.organizations_crmecoup(id) ON DELETE CASCADE,
    if_tag TEXT,
    if_intent TEXT,
    then_stage_id UUID NOT NULL REFERENCES public.stages_crmecoup(id) ON DELETE CASCADE,
    then_assign_user_id UUID,
    active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Create sla_policies table
CREATE TABLE public.sla_policies_crmecoup (
    id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    org_id UUID NOT NULL REFERENCES public.organizations_crmecoup(id) ON DELETE CASCADE,
    stage_id UUID NOT NULL REFERENCES public.stages_crmecoup(id) ON DELETE CASCADE,
    response_minutes INTEGER NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Create activities table
CREATE TABLE public.activities_crmecoup (
    id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    org_id UUID NOT NULL REFERENCES public.organizations_crmecoup(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    payload_json JSONB DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable Row Level Security on all tables
ALTER TABLE public.organizations_crmecoup ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.memberships_crmecoup ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pipelines_crmecoup ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stages_crmecoup ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contacts_crmecoup ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channels_crmecoup ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations_crmecoup ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deals_crmecoup ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages_crmecoup ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tags_crmecoup ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_tags_crmecoup ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deal_tags_crmecoup ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_rules_crmecoup ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sla_policies_crmecoup ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activities_crmecoup ENABLE ROW LEVEL SECURITY;

-- Create function to check if user has access to organization
CREATE OR REPLACE FUNCTION public.user_has_org_access_crmecoup(user_id UUID, org_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.memberships_crmecoup
    WHERE memberships_crmecoup.user_id = user_has_org_access_crmecoup.user_id
    AND memberships_crmecoup.org_id = user_has_org_access_crmecoup.org_id
  );
$$;

-- Create RLS policies
CREATE POLICY "Users can access their organizations" ON public.organizations_crmecoup
    FOR ALL USING (public.user_has_org_access_crmecoup(auth.uid(), id));

CREATE POLICY "Users can access their memberships" ON public.memberships_crmecoup
    FOR ALL USING (user_id = auth.uid() OR public.user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY "Users can access org pipelines" ON public.pipelines_crmecoup
    FOR ALL USING (public.user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY "Users can access org stages" ON public.stages_crmecoup
    FOR ALL USING (public.user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY "Users can access org contacts" ON public.contacts_crmecoup
    FOR ALL USING (public.user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY "Users can access org channels" ON public.channels_crmecoup
    FOR ALL USING (public.user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY "Users can access org conversations" ON public.conversations_crmecoup
    FOR ALL USING (public.user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY "Users can access org deals" ON public.deals_crmecoup
    FOR ALL USING (public.user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY "Users can access conversation messages" ON public.messages_crmecoup
    FOR ALL USING (
        EXISTS (
            SELECT 1 FROM public.conversations_crmecoup 
            WHERE id = conversation_id 
            AND public.user_has_org_access_crmecoup(auth.uid(), org_id)
        )
    );

CREATE POLICY "Users can access org tags" ON public.tags_crmecoup
    FOR ALL USING (public.user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY "Users can access conversation tags" ON public.conversation_tags_crmecoup
    FOR ALL USING (
        EXISTS (
            SELECT 1 FROM public.conversations_crmecoup 
            WHERE id = conversation_id 
            AND public.user_has_org_access_crmecoup(auth.uid(), org_id)
        )
    );

CREATE POLICY "Users can access deal tags" ON public.deal_tags_crmecoup
    FOR ALL USING (
        EXISTS (
            SELECT 1 FROM public.deals_crmecoup 
            WHERE id = deal_id 
            AND public.user_has_org_access_crmecoup(auth.uid(), org_id)
        )
    );

CREATE POLICY "Users can access org rules" ON public.crm_rules_crmecoup
    FOR ALL USING (public.user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY "Users can access org sla policies" ON public.sla_policies_crmecoup
    FOR ALL USING (public.user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY "Users can access org activities" ON public.activities_crmecoup
    FOR ALL USING (public.user_has_org_access_crmecoup(auth.uid(), org_id));

-- Create triggers for updated_at
CREATE OR REPLACE FUNCTION public.update_updated_at_column_crmecoup()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Apply triggers to tables with updated_at
CREATE TRIGGER update_organizations_updated_at_crmecoup
    BEFORE UPDATE ON public.organizations_crmecoup
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column_crmecoup();

CREATE TRIGGER update_pipelines_updated_at_crmecoup
    BEFORE UPDATE ON public.pipelines_crmecoup
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column_crmecoup();

CREATE TRIGGER update_stages_updated_at_crmecoup
    BEFORE UPDATE ON public.stages_crmecoup
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column_crmecoup();

CREATE TRIGGER update_contacts_updated_at_crmecoup
    BEFORE UPDATE ON public.contacts_crmecoup
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column_crmecoup();

CREATE TRIGGER update_channels_updated_at_crmecoup
    BEFORE UPDATE ON public.channels_crmecoup
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column_crmecoup();

CREATE TRIGGER update_conversations_updated_at_crmecoup
    BEFORE UPDATE ON public.conversations_crmecoup
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column_crmecoup();

CREATE TRIGGER update_deals_updated_at_crmecoup
    BEFORE UPDATE ON public.deals_crmecoup
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column_crmecoup();

CREATE TRIGGER update_crm_rules_updated_at_crmecoup
    BEFORE UPDATE ON public.crm_rules_crmecoup
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column_crmecoup();

CREATE TRIGGER update_sla_policies_updated_at_crmecoup
    BEFORE UPDATE ON public.sla_policies_crmecoup
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column_crmecoup();

-- Create indexes for better performance
CREATE INDEX idx_memberships_user_id_crmecoup ON public.memberships_crmecoup(user_id);
CREATE INDEX idx_memberships_org_id_crmecoup ON public.memberships_crmecoup(org_id);
CREATE INDEX idx_contacts_email_crmecoup ON public.contacts_crmecoup(email);
CREATE INDEX idx_contacts_phone_crmecoup ON public.contacts_crmecoup(phone);
CREATE INDEX idx_conversations_last_message_at_crmecoup ON public.conversations_crmecoup(last_message_at DESC);
CREATE INDEX idx_messages_conversation_id_crmecoup ON public.messages_crmecoup(conversation_id);
CREATE INDEX idx_deals_stage_id_crmecoup ON public.deals_crmecoup(stage_id);
CREATE INDEX idx_deals_assignee_id_crmecoup ON public.deals_crmecoup(assignee_id);

-- Enable realtime for key tables
ALTER PUBLICATION supabase_realtime ADD TABLE public.messages_crmecoup;
ALTER PUBLICATION supabase_realtime ADD TABLE public.conversations_crmecoup;
ALTER PUBLICATION supabase_realtime ADD TABLE public.deals_crmecoup;

-- Set replica identity for realtime
ALTER TABLE public.messages_crmecoup REPLICA IDENTITY FULL;
ALTER TABLE public.conversations_crmecoup REPLICA IDENTITY FULL;
ALTER TABLE public.deals_crmecoup REPLICA IDENTITY FULL;
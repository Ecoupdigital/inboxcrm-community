-- Pipeline Rules System Migration
-- Adds support for automatic pipeline assignment based on configurable rules

-- Create pipeline_rules table
CREATE TABLE public.pipeline_rules_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    is_active BOOLEAN DEFAULT true,
    priority INTEGER DEFAULT 0, -- Higher number = higher priority
    
    -- Flexible conditions system using JSONB
    conditions JSONB DEFAULT '{}',
    
    -- Actions to take when conditions match
    target_pipeline_id UUID NOT NULL REFERENCES pipelines_crmecoup(id) ON DELETE CASCADE,
    target_stage_id UUID REFERENCES stages_crmecoup(id) ON DELETE SET NULL, -- Optional specific stage
    assignee_id UUID, -- Optional auto-assignment to user
    
    -- Metadata
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- Add RLS policy for pipeline_rules
ALTER TABLE pipeline_rules_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can access org pipeline rules" ON pipeline_rules_crmecoup
FOR ALL USING (public.user_has_org_access_crmecoup(auth.uid(), org_id));

-- Add indexes for performance
CREATE INDEX idx_pipeline_rules_org_id_active ON pipeline_rules_crmecoup(org_id, is_active);
CREATE INDEX idx_pipeline_rules_priority ON pipeline_rules_crmecoup(priority DESC) WHERE is_active = true;

-- Add updated_at trigger
CREATE TRIGGER update_pipeline_rules_updated_at_crmecoup
    BEFORE UPDATE ON pipeline_rules_crmecoup
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column_crmecoup();

-- Create function to evaluate pipeline rules and return matching pipeline
CREATE OR REPLACE FUNCTION evaluate_pipeline_rules(
    org_id_param UUID,
    channel_type_param TEXT DEFAULT NULL,
    channel_provider_param TEXT DEFAULT NULL,
    message_body_param TEXT DEFAULT NULL,
    contact_attributes_param JSONB DEFAULT '{}',
    contact_phone_param TEXT DEFAULT NULL
)
RETURNS TABLE(
    pipeline_id UUID,
    stage_id UUID,
    assignee_id UUID,
    rule_name TEXT
) AS $$
DECLARE
    rule_record RECORD;
    conditions_json JSONB;
    keywords_array TEXT[];
    keyword TEXT;
    message_lower TEXT;
BEGIN
    -- Convert message to lowercase for case-insensitive matching
    message_lower := LOWER(COALESCE(message_body_param, ''));
    
    -- Get all active rules for this organization, ordered by priority
    FOR rule_record IN
        SELECT r.*, p.name as pipeline_name
        FROM pipeline_rules_crmecoup r
        JOIN pipelines_crmecoup p ON r.target_pipeline_id = p.id
        WHERE r.org_id = org_id_param 
        AND r.is_active = true
        ORDER BY r.priority DESC, r.created_at ASC
    LOOP
        conditions_json := rule_record.conditions;
        
        -- Check channel type condition
        IF conditions_json ? 'channel_type' THEN
            IF channel_type_param IS NULL OR 
               conditions_json->>'channel_type' != channel_type_param THEN
                CONTINUE;
            END IF;
        END IF;
        
        -- Check channel provider condition
        IF conditions_json ? 'channel_provider' THEN
            IF channel_provider_param IS NULL OR 
               conditions_json->>'channel_provider' != channel_provider_param THEN
                CONTINUE;
            END IF;
        END IF;
        
        -- Check keywords condition
        IF conditions_json ? 'keywords' THEN
            keywords_array := ARRAY(SELECT jsonb_array_elements_text(conditions_json->'keywords'));
            IF message_body_param IS NULL THEN
                CONTINUE;
            END IF;
            
            -- Check if any keyword matches
            DECLARE
                keyword_found BOOLEAN := false;
            BEGIN
                FOREACH keyword IN ARRAY keywords_array
                LOOP
                    IF message_lower LIKE '%' || LOWER(keyword) || '%' THEN
                        keyword_found := true;
                        EXIT;
                    END IF;
                END LOOP;
                
                IF NOT keyword_found THEN
                    CONTINUE;
                END IF;
            END;
        END IF;
        
        -- Check contact phone condition (for specific numbers)
        IF conditions_json ? 'contact_phone' THEN
            IF contact_phone_param IS NULL OR 
               conditions_json->>'contact_phone' != contact_phone_param THEN
                CONTINUE;
            END IF;
        END IF;
        
        -- Check contact attributes condition
        IF conditions_json ? 'contact_attributes' THEN
            DECLARE
                required_attrs JSONB := conditions_json->'contact_attributes';
                attr_key TEXT;
                attr_value TEXT;
                contact_value TEXT;
            BEGIN
                -- Check if all required attributes match
                FOR attr_key, attr_value IN SELECT * FROM jsonb_each_text(required_attrs)
                LOOP
                    contact_value := contact_attributes_param->>attr_key;
                    IF contact_value IS NULL OR contact_value != attr_value THEN
                        CONTINUE;
                    END IF;
                END LOOP;
            END;
        END IF;
        
        -- Check business hours condition
        IF conditions_json ? 'business_hours_only' AND 
           (conditions_json->>'business_hours_only')::boolean = true THEN
            -- Check if current time is within business hours (9-18 BRT)
            IF EXTRACT(hour FROM NOW() AT TIME ZONE 'America/Sao_Paulo') NOT BETWEEN 9 AND 17 THEN
                CONTINUE;
            END IF;
        END IF;
        
        -- If we reach here, all conditions matched!
        RETURN QUERY SELECT 
            rule_record.target_pipeline_id,
            rule_record.target_stage_id,
            rule_record.assignee_id,
            rule_record.name;
        RETURN;
    END LOOP;
    
    -- No rules matched, return default pipeline
    RETURN QUERY
    SELECT 
        p.id as pipeline_id,
        s.id as stage_id,
        NULL::UUID as assignee_id,
        'Default Pipeline'::TEXT as rule_name
    FROM pipelines_crmecoup p
    JOIN stages_crmecoup s ON s.pipeline_id = p.id
    WHERE p.org_id = org_id_param 
    AND p.is_default = true
    AND s.position = 0
    LIMIT 1;
END;
$$ LANGUAGE plpgsql;

-- Create function to automatically create deal when conversation is created
CREATE OR REPLACE FUNCTION auto_create_deal_from_conversation()
RETURNS TRIGGER AS $$
DECLARE
    contact_record RECORD;
    channel_record RECORD;
    pipeline_result RECORD;
    deal_title TEXT;
    message_body TEXT;
BEGIN
    -- Get contact information
    SELECT * INTO contact_record 
    FROM contacts_crmecoup 
    WHERE id = NEW.contact_id;
    
    -- Get channel information
    SELECT * INTO channel_record 
    FROM channels_crmecoup 
    WHERE id = NEW.channel_id;
    
    -- Get the most recent message from this conversation to analyze
    SELECT body INTO message_body
    FROM messages_crmecoup 
    WHERE conversation_id = NEW.id 
    ORDER BY created_at DESC 
    LIMIT 1;
    
    -- Evaluate pipeline rules to determine where to place the deal
    SELECT * INTO pipeline_result
    FROM evaluate_pipeline_rules(
        NEW.org_id,
        channel_record.type,
        channel_record.provider,
        message_body,
        contact_record.attributes_json,
        contact_record.phone
    ) LIMIT 1;
    
    -- Generate deal title
    deal_title := COALESCE(contact_record.name, 'Contato') || ' - ' || 
                  CASE channel_record.type
                      WHEN 'whatsapp' THEN 'WhatsApp'
                      WHEN 'email' THEN 'Email'
                      WHEN 'ig' THEN 'Instagram'
                      ELSE 'Conversa'
                  END;
    
    -- Create the deal
    IF pipeline_result.pipeline_id IS NOT NULL THEN
        INSERT INTO deals_crmecoup (
            org_id,
            pipeline_id,
            stage_id,
            contact_id,
            conversation_id,
            title,
            value,
            intent,
            assignee_id
        ) VALUES (
            NEW.org_id,
            pipeline_result.pipeline_id,
            COALESCE(pipeline_result.stage_id, (
                SELECT id FROM stages_crmecoup 
                WHERE pipeline_id = pipeline_result.pipeline_id 
                AND org_id = NEW.org_id
                ORDER BY position ASC 
                LIMIT 1
            )),
            NEW.contact_id,
            NEW.id,
            deal_title,
            0, -- Default value, can be updated later
            COALESCE(message_body, 'Novo contato via ' || channel_record.type),
            pipeline_result.assignee_id
        );
        
        -- Log the automatic deal creation
        INSERT INTO activities_crmecoup (
            org_id,
            type,
            payload_json
        ) VALUES (
            NEW.org_id,
            'deal_auto_created',
            jsonb_build_object(
                'conversation_id', NEW.id,
                'contact_name', contact_record.name,
                'channel_type', channel_record.type,
                'rule_used', pipeline_result.rule_name,
                'pipeline_id', pipeline_result.pipeline_id
            )
        );
    END IF;
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Create trigger to auto-create deals when conversations are created
DROP TRIGGER IF EXISTS auto_create_deal_trigger ON conversations_crmecoup;
CREATE TRIGGER auto_create_deal_trigger
    AFTER INSERT ON conversations_crmecoup
    FOR EACH ROW
    EXECUTE FUNCTION auto_create_deal_from_conversation();

-- Create some example rules for demonstration
INSERT INTO pipeline_rules_crmecoup (org_id, name, description, priority, conditions, target_pipeline_id)
SELECT 
    o.id,
    'Regra WhatsApp Urgente',
    'Leads que mencionam palavras de urgência no WhatsApp',
    100,
    '{"channel_type": "whatsapp", "keywords": ["urgente", "emergência", "imediato", "hoje"]}'::jsonb,
    p.id
FROM organizations_crmecoup o
JOIN pipelines_crmecoup p ON p.org_id = o.id AND p.is_default = true
ON CONFLICT DO NOTHING;

INSERT INTO pipeline_rules_crmecoup (org_id, name, description, priority, conditions, target_pipeline_id)
SELECT 
    o.id,
    'Regra Horário Comercial',
    'Leads que entram em contato durante horário comercial',
    50,
    '{"business_hours_only": true}'::jsonb,
    p.id
FROM organizations_crmecoup o
JOIN pipelines_crmecoup p ON p.org_id = o.id AND p.is_default = true
ON CONFLICT DO NOTHING;

-- Add comment to document the system
COMMENT ON TABLE pipeline_rules_crmecoup IS 'Sistema de regras para atribuição automática de deals a pipelines específicos baseado em condições configuráveis';
COMMENT ON FUNCTION evaluate_pipeline_rules IS 'Avalia regras de pipeline e retorna o pipeline/stage apropriado para um novo lead';
COMMENT ON FUNCTION auto_create_deal_from_conversation IS 'Cria automaticamente um deal quando uma nova conversa é iniciada, usando as regras de pipeline configuradas';

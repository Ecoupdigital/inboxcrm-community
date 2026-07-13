-- Fix Pipeline Rules to trigger on new messages
-- This ensures rules are re-evaluated when new messages arrive, not just when conversations are created

-- Update the evaluate_pipeline_rules function to add more debugging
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
    rule_count INTEGER := 0;
BEGIN
    -- Debug logging
    RAISE LOG 'evaluate_pipeline_rules called with: org_id=%, channel_type=%, message_body=%, contact_phone=%', 
        org_id_param, channel_type_param, COALESCE(LEFT(message_body_param, 50), 'NULL'), contact_phone_param;
    
    -- Convert message to lowercase for case-insensitive matching
    message_lower := LOWER(COALESCE(message_body_param, ''));
    RAISE LOG 'Message converted to lowercase: %', LEFT(message_lower, 100);
    
    -- Count active rules for this organization
    SELECT COUNT(*) INTO rule_count
    FROM pipeline_rules_crmecoup r
    WHERE r.org_id = org_id_param AND r.is_active = true;
    
    RAISE LOG 'Found % active rules for organization %', rule_count, org_id_param;
    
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
        RAISE LOG 'Evaluating rule: % (priority: %) with conditions: %', 
            rule_record.name, rule_record.priority, conditions_json;
        
        -- Check channel type condition
        IF conditions_json ? 'channel_type' THEN
            RAISE LOG 'Checking channel_type: expected=%, actual=%', 
                conditions_json->>'channel_type', channel_type_param;
            IF channel_type_param IS NULL OR 
               conditions_json->>'channel_type' != channel_type_param THEN
                RAISE LOG 'Rule % failed channel_type check', rule_record.name;
                CONTINUE;
            END IF;
            RAISE LOG 'Rule % passed channel_type check', rule_record.name;
        END IF;
        
        -- Check channel provider condition
        IF conditions_json ? 'channel_provider' THEN
            RAISE LOG 'Checking channel_provider: expected=%, actual=%', 
                conditions_json->>'channel_provider', channel_provider_param;
            IF channel_provider_param IS NULL OR 
               conditions_json->>'channel_provider' != channel_provider_param THEN
                RAISE LOG 'Rule % failed channel_provider check', rule_record.name;
                CONTINUE;
            END IF;
            RAISE LOG 'Rule % passed channel_provider check', rule_record.name;
        END IF;
        
        -- Check keywords condition
        IF conditions_json ? 'keywords' THEN
            keywords_array := ARRAY(SELECT jsonb_array_elements_text(conditions_json->'keywords'));
            RAISE LOG 'Checking keywords: % against message: %', 
                keywords_array, LEFT(message_lower, 100);
                
            IF message_body_param IS NULL THEN
                RAISE LOG 'Rule % failed - no message body', rule_record.name;
                CONTINUE;
            END IF;
            
            -- Check if any keyword matches
            DECLARE
                keyword_found BOOLEAN := false;
            BEGIN
                FOREACH keyword IN ARRAY keywords_array
                LOOP
                    RAISE LOG 'Testing keyword "%" in message "%"', LOWER(keyword), LEFT(message_lower, 100);
                    IF message_lower LIKE '%' || LOWER(keyword) || '%' THEN
                        keyword_found := true;
                        RAISE LOG 'KEYWORD MATCH! Found "%" in message', keyword;
                        EXIT;
                    END IF;
                END LOOP;
                
                IF NOT keyword_found THEN
                    RAISE LOG 'Rule % failed keyword check - no keywords matched', rule_record.name;
                    CONTINUE;
                END IF;
                RAISE LOG 'Rule % passed keyword check', rule_record.name;
            END;
        END IF;
        
        -- Check contact phone condition (for specific numbers)
        IF conditions_json ? 'contact_phone' THEN
            RAISE LOG 'Checking contact_phone: expected=%, actual=%', 
                conditions_json->>'contact_phone', contact_phone_param;
            IF contact_phone_param IS NULL OR 
               conditions_json->>'contact_phone' != contact_phone_param THEN
                RAISE LOG 'Rule % failed contact_phone check', rule_record.name;
                CONTINUE;
            END IF;
            RAISE LOG 'Rule % passed contact_phone check', rule_record.name;
        END IF;
        
        -- Check contact attributes condition
        IF conditions_json ? 'contact_attributes' THEN
            DECLARE
                required_attrs JSONB := conditions_json->'contact_attributes';
                attr_key TEXT;
                attr_value TEXT;
                contact_value TEXT;
                attrs_match BOOLEAN := true;
            BEGIN
                RAISE LOG 'Checking contact_attributes: required=%, actual=%', 
                    required_attrs, contact_attributes_param;
                    
                -- Check if all required attributes match
                FOR attr_key, attr_value IN SELECT * FROM jsonb_each_text(required_attrs)
                LOOP
                    contact_value := contact_attributes_param->>attr_key;
                    RAISE LOG 'Checking attribute %: expected=%, actual=%', 
                        attr_key, attr_value, COALESCE(contact_value, 'NULL');
                    IF contact_value IS NULL OR contact_value != attr_value THEN
                        attrs_match := false;
                        EXIT;
                    END IF;
                END LOOP;
                
                IF NOT attrs_match THEN
                    RAISE LOG 'Rule % failed contact_attributes check', rule_record.name;
                    CONTINUE;
                END IF;
                RAISE LOG 'Rule % passed contact_attributes check', rule_record.name;
            END;
        END IF;
        
        -- Check business hours condition
        IF conditions_json ? 'business_hours_only' AND 
           (conditions_json->>'business_hours_only')::boolean = true THEN
            DECLARE
                current_hour INTEGER := EXTRACT(hour FROM NOW() AT TIME ZONE 'America/Sao_Paulo');
            BEGIN
                RAISE LOG 'Checking business_hours: current_hour=% (must be between 9-17)', current_hour;
                -- Check if current time is within business hours (9-18 BRT)
                IF current_hour NOT BETWEEN 9 AND 17 THEN
                    RAISE LOG 'Rule % failed business_hours check', rule_record.name;
                    CONTINUE;
                END IF;
                RAISE LOG 'Rule % passed business_hours check', rule_record.name;
            END;
        END IF;
        
        -- If we reach here, all conditions matched!
        RAISE LOG 'RULE MATCHED! Rule: %, Pipeline: %, Stage: %', 
            rule_record.name, rule_record.target_pipeline_id, rule_record.target_stage_id;
            
        RETURN QUERY SELECT 
            rule_record.target_pipeline_id,
            rule_record.target_stage_id,
            rule_record.assignee_id,
            rule_record.name;
        RETURN;
    END LOOP;
    
    -- No rules matched, return default pipeline
    RAISE LOG 'No rules matched, returning default pipeline';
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

-- Create function to re-evaluate pipeline rules when new messages arrive
CREATE OR REPLACE FUNCTION reevaluate_pipeline_rules_on_message()
RETURNS TRIGGER AS $$
DECLARE
    conversation_record RECORD;
    contact_record RECORD;
    channel_record RECORD;
    pipeline_result RECORD;
    existing_deal RECORD;
    deal_title TEXT;
BEGIN
    -- Only process incoming messages (direction = 'in')
    IF NEW.direction != 'in' THEN
        RETURN NEW;
    END IF;
    
    RAISE LOG 'Re-evaluating pipeline rules for new message: % in conversation: %', 
        NEW.id, NEW.conversation_id;
    
    -- Get conversation information
    SELECT * INTO conversation_record 
    FROM conversations_crmecoup 
    WHERE id = NEW.conversation_id;
    
    IF NOT FOUND THEN
        RAISE LOG 'Conversation not found: %', NEW.conversation_id;
        RETURN NEW;
    END IF;
    
    -- Get contact information
    SELECT * INTO contact_record 
    FROM contacts_crmecoup 
    WHERE id = conversation_record.contact_id;
    
    -- Get channel information
    SELECT * INTO channel_record 
    FROM channels_crmecoup 
    WHERE id = conversation_record.channel_id;
    
    -- Check if there's already a deal for this conversation
    SELECT * INTO existing_deal
    FROM deals_crmecoup 
    WHERE conversation_id = NEW.conversation_id 
    LIMIT 1;
    
    -- If there's already a deal, check if we should move it to a different stage/pipeline
    IF FOUND THEN
        RAISE LOG 'Found existing deal: %, checking if rules suggest a move', existing_deal.id;
        
        -- Evaluate pipeline rules with the new message
        SELECT * INTO pipeline_result
        FROM evaluate_pipeline_rules(
            conversation_record.org_id,
            channel_record.type,
            channel_record.provider,
            NEW.body,
            contact_record.attributes_json,
            contact_record.phone
        ) LIMIT 1;
        
        -- If rules suggest a different pipeline or stage, update the deal
        IF pipeline_result.pipeline_id IS NOT NULL AND 
           (pipeline_result.pipeline_id != existing_deal.pipeline_id OR 
            (pipeline_result.stage_id IS NOT NULL AND pipeline_result.stage_id != existing_deal.stage_id)) THEN
            
            RAISE LOG 'Moving deal % to new pipeline/stage: pipeline=%, stage=%', 
                existing_deal.id, pipeline_result.pipeline_id, pipeline_result.stage_id;
            
            -- Update the deal
            UPDATE deals_crmecoup 
            SET 
                pipeline_id = pipeline_result.pipeline_id,
                stage_id = COALESCE(pipeline_result.stage_id, (
                    SELECT id FROM stages_crmecoup 
                    WHERE pipeline_id = pipeline_result.pipeline_id 
                    AND org_id = conversation_record.org_id
                    ORDER BY position ASC 
                    LIMIT 1
                )),
                assignee_id = COALESCE(pipeline_result.assignee_id, existing_deal.assignee_id),
                updated_at = NOW()
            WHERE id = existing_deal.id;
            
            -- Log the move
            INSERT INTO activities_crmecoup (
                org_id,
                type,
                payload_json
            ) VALUES (
                conversation_record.org_id,
                'deal_moved_by_rule',
                jsonb_build_object(
                    'deal_id', existing_deal.id,
                    'conversation_id', NEW.conversation_id,
                    'message_id', NEW.id,
                    'message_body', LEFT(NEW.body, 100),
                    'rule_used', pipeline_result.rule_name,
                    'old_pipeline_id', existing_deal.pipeline_id,
                    'new_pipeline_id', pipeline_result.pipeline_id,
                    'old_stage_id', existing_deal.stage_id,
                    'new_stage_id', pipeline_result.stage_id
                )
            );
        END IF;
    ELSE
        -- No existing deal, create one based on the new message
        RAISE LOG 'No existing deal found, creating new deal based on message';
        
        -- Evaluate pipeline rules with the new message
        SELECT * INTO pipeline_result
        FROM evaluate_pipeline_rules(
            conversation_record.org_id,
            channel_record.type,
            channel_record.provider,
            NEW.body,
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
                conversation_record.org_id,
                pipeline_result.pipeline_id,
                COALESCE(pipeline_result.stage_id, (
                    SELECT id FROM stages_crmecoup 
                    WHERE pipeline_id = pipeline_result.pipeline_id 
                    AND org_id = conversation_record.org_id
                    ORDER BY position ASC 
                    LIMIT 1
                )),
                conversation_record.contact_id,
                NEW.conversation_id,
                deal_title,
                0, -- Default value, can be updated later
                COALESCE(NEW.body, 'Novo contato via ' || channel_record.type),
                pipeline_result.assignee_id
            );
            
            -- Log the automatic deal creation
            INSERT INTO activities_crmecoup (
                org_id,
                type,
                payload_json
            ) VALUES (
                conversation_record.org_id,
                'deal_created_by_message_rule',
                jsonb_build_object(
                    'conversation_id', NEW.conversation_id,
                    'message_id', NEW.id,
                    'message_body', LEFT(NEW.body, 100),
                    'contact_name', contact_record.name,
                    'channel_type', channel_record.type,
                    'rule_used', pipeline_result.rule_name,
                    'pipeline_id', pipeline_result.pipeline_id
                )
            );
        END IF;
    END IF;
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Create trigger to re-evaluate rules when new messages arrive
DROP TRIGGER IF EXISTS reevaluate_pipeline_rules_trigger ON messages_crmecoup;
CREATE TRIGGER reevaluate_pipeline_rules_trigger
    AFTER INSERT ON messages_crmecoup
    FOR EACH ROW
    EXECUTE FUNCTION reevaluate_pipeline_rules_on_message();

-- Enable logging for debugging (can be disabled in production)
SET log_min_messages = 'log';

-- Test the function with some sample data
DO $$
DECLARE
    test_org_id UUID;
    test_result RECORD;
BEGIN
    -- Get first organization for testing
    SELECT id INTO test_org_id FROM organizations_crmecoup LIMIT 1;
    
    IF test_org_id IS NOT NULL THEN
        RAISE LOG 'Testing pipeline rules with org_id: %', test_org_id;
        
        -- Test with "urgente" keyword
        SELECT * INTO test_result
        FROM evaluate_pipeline_rules(
            test_org_id,
            'whatsapp',
            'UazAPI', 
            'Esta mensagem é urgente!',
            '{}',
            NULL
        ) LIMIT 1;
        
        IF test_result.rule_name IS NOT NULL THEN
            RAISE LOG 'Test result: rule=%, pipeline=%, stage=%', 
                test_result.rule_name, test_result.pipeline_id, test_result.stage_id;
        ELSE
            RAISE LOG 'No rules matched in test';
        END IF;
    END IF;
END $$;

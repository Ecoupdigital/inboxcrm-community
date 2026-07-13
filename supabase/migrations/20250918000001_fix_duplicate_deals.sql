-- Fix duplicate deals issue caused by two triggers running simultaneously
-- This migration resolves the conflict between conversation and message triggers

-- First, let's clean up any existing duplicates
DO $$
DECLARE
    duplicate_record RECORD;
    keep_deal_id UUID;
BEGIN
    -- Find and remove duplicate deals for the same conversation
    FOR duplicate_record IN 
        SELECT conversation_id, COUNT(*) as deal_count
        FROM deals_crmecoup 
        WHERE conversation_id IS NOT NULL
        GROUP BY conversation_id 
        HAVING COUNT(*) > 1
    LOOP
        RAISE LOG 'Found % duplicate deals for conversation %', duplicate_record.deal_count, duplicate_record.conversation_id;
        
        -- Keep the most recent deal, delete the others
        SELECT id INTO keep_deal_id
        FROM deals_crmecoup 
        WHERE conversation_id = duplicate_record.conversation_id
        ORDER BY created_at DESC
        LIMIT 1;
        
        -- Delete older duplicates
        DELETE FROM deals_crmecoup 
        WHERE conversation_id = duplicate_record.conversation_id 
        AND id != keep_deal_id;
        
        RAISE LOG 'Kept deal % and removed duplicates for conversation %', keep_deal_id, duplicate_record.conversation_id;
    END LOOP;
END $$;

-- Update the auto_create_deal_from_conversation function to check for existing deals
CREATE OR REPLACE FUNCTION auto_create_deal_from_conversation()
RETURNS TRIGGER AS $$
DECLARE
    contact_record RECORD;
    channel_record RECORD;
    pipeline_result RECORD;
    deal_title TEXT;
    message_body TEXT;
    existing_deal_count INTEGER;
BEGIN
    -- Check if a deal already exists for this conversation
    SELECT COUNT(*) INTO existing_deal_count
    FROM deals_crmecoup 
    WHERE conversation_id = NEW.id;
    
    IF existing_deal_count > 0 THEN
        RAISE LOG 'Deal already exists for conversation %, skipping auto-creation', NEW.id;
        RETURN NEW;
    END IF;
    
    RAISE LOG 'Auto-creating deal for new conversation: %', NEW.id;
    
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
            'deal_auto_created_conversation',
            jsonb_build_object(
                'conversation_id', NEW.id,
                'contact_name', contact_record.name,
                'channel_type', channel_record.type,
                'rule_used', pipeline_result.rule_name,
                'pipeline_id', pipeline_result.pipeline_id
            )
        );
        
        RAISE LOG 'Deal created for conversation % using rule %', NEW.id, pipeline_result.rule_name;
    END IF;
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Update the message trigger to only move existing deals, not create new ones
CREATE OR REPLACE FUNCTION reevaluate_pipeline_rules_on_message()
RETURNS TRIGGER AS $$
DECLARE
    conversation_record RECORD;
    contact_record RECORD;
    channel_record RECORD;
    pipeline_result RECORD;
    existing_deal RECORD;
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
    ORDER BY created_at DESC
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
                'deal_moved_by_message_rule',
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
        ELSE
            RAISE LOG 'No rule changes needed for existing deal %', existing_deal.id;
        END IF;
    ELSE
        -- No existing deal - this shouldn't happen if conversation trigger worked,
        -- but let's log it without creating a duplicate
        RAISE LOG 'No existing deal found for conversation % - this may indicate a timing issue', NEW.conversation_id;
        
        -- Don't create a deal here - let the conversation trigger handle it
        -- This prevents race conditions between the two triggers
    END IF;
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Add a unique constraint to prevent duplicate deals per conversation
ALTER TABLE deals_crmecoup 
ADD CONSTRAINT unique_deal_per_conversation 
UNIQUE (conversation_id) 
DEFERRABLE INITIALLY DEFERRED;

-- Add comment explaining the constraint
COMMENT ON CONSTRAINT unique_deal_per_conversation ON deals_crmecoup IS 
'Prevents duplicate deals for the same conversation. Each conversation can have at most one deal.';

-- Create index for performance on conversation_id lookups
CREATE INDEX IF NOT EXISTS idx_deals_conversation_id_unique 
ON deals_crmecoup(conversation_id) 
WHERE conversation_id IS NOT NULL;

-- Log the fix
DO $$
BEGIN
    RAISE LOG 'Duplicate deals fix applied successfully';
    RAISE LOG 'Conversation trigger: Creates deals only if none exist';
    RAISE LOG 'Message trigger: Only moves existing deals, never creates new ones';
    RAISE LOG 'Unique constraint: Prevents future duplicates';
END $$;

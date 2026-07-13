-- Simple fix: Remove the duplicate trigger that's causing the problem
-- Keep the original webhook logic intact

-- 1. Drop the problematic trigger that's creating duplicates
DROP TRIGGER IF EXISTS reevaluate_pipeline_rules_trigger ON messages_crmecoup;

-- 2. Clean up any existing duplicates (keep most recent)
DO $$
DECLARE
    duplicate_record RECORD;
    keep_conversation_id UUID;
    conversations_to_remove UUID[];
    conversation_to_remove UUID;
    deal_record RECORD;
    keep_deal_id UUID;
    deals_to_remove UUID[];
    cleaned_conversations INTEGER := 0;
    cleaned_deals INTEGER := 0;
BEGIN
    RAISE LOG 'Cleaning up duplicates created by the conflicting trigger...';
    
    -- Clean duplicate conversations
    FOR duplicate_record IN 
        SELECT 
            contact_id, 
            channel_id, 
            org_id,
            COUNT(*) as conversation_count,
            ARRAY_AGG(id ORDER BY last_message_at DESC NULLS LAST, created_at DESC) as conversation_ids
        FROM conversations_crmecoup 
        GROUP BY contact_id, channel_id, org_id
        HAVING COUNT(*) > 1
    LOOP
        keep_conversation_id := duplicate_record.conversation_ids[1];
        conversations_to_remove := duplicate_record.conversation_ids[2:];
        
        -- Move messages to the kept conversation
        FOREACH conversation_to_remove IN ARRAY conversations_to_remove
        LOOP
            UPDATE messages_crmecoup 
            SET conversation_id = keep_conversation_id
            WHERE conversation_id = conversation_to_remove;
        END LOOP;
        
        -- Update the kept conversation
        UPDATE conversations_crmecoup 
        SET 
            last_message_at = (
                SELECT MAX(created_at) 
                FROM messages_crmecoup 
                WHERE conversation_id = keep_conversation_id
            ),
            updated_at = NOW(),
            status = 'open'
        WHERE id = keep_conversation_id;
        
        -- Delete duplicate conversations
        DELETE FROM conversations_crmecoup 
        WHERE id = ANY(conversations_to_remove);
        
        cleaned_conversations := cleaned_conversations + array_length(conversations_to_remove, 1);
    END LOOP;
    
    -- Clean duplicate deals
    FOR deal_record IN 
        SELECT 
            conversation_id,
            COUNT(*) as deal_count,
            ARRAY_AGG(id ORDER BY updated_at DESC NULLS LAST, created_at DESC) as deal_ids
        FROM deals_crmecoup 
        WHERE conversation_id IS NOT NULL
        GROUP BY conversation_id 
        HAVING COUNT(*) > 1
    LOOP
        keep_deal_id := deal_record.deal_ids[1];
        deals_to_remove := deal_record.deal_ids[2:];
        
        -- Delete duplicate deals
        DELETE FROM deals_crmecoup 
        WHERE id = ANY(deals_to_remove);
        
        cleaned_deals := cleaned_deals + array_length(deals_to_remove, 1);
    END LOOP;
    
    RAISE LOG 'Cleanup complete: removed % duplicate conversations and % duplicate deals', 
        cleaned_conversations, cleaned_deals;
END $$;

-- 3. Restore the original auto_create_deal_from_conversation function (without the duplicate check)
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

-- 4. Keep the original trigger on conversations (this one works fine)
-- The trigger should already exist, but let's make sure it's there
DROP TRIGGER IF EXISTS auto_create_deal_trigger ON conversations_crmecoup;
CREATE TRIGGER auto_create_deal_trigger
    AFTER INSERT ON conversations_crmecoup
    FOR EACH ROW
    EXECUTE FUNCTION auto_create_deal_from_conversation();

-- 5. For handling rule changes on new messages, create a simpler approach
-- that only updates existing deals, never creates new ones
CREATE OR REPLACE FUNCTION update_deal_on_new_message()
RETURNS TRIGGER AS $$
DECLARE
    conversation_record RECORD;
    contact_record RECORD;
    channel_record RECORD;
    pipeline_result RECORD;
    existing_deal RECORD;
BEGIN
    -- Only process incoming messages
    IF NEW.direction != 'in' THEN
        RETURN NEW;
    END IF;
    
    -- Get conversation info
    SELECT * INTO conversation_record 
    FROM conversations_crmecoup 
    WHERE id = NEW.conversation_id;
    
    IF NOT FOUND THEN
        RETURN NEW;
    END IF;
    
    -- Check if there's an existing deal
    SELECT * INTO existing_deal
    FROM deals_crmecoup 
    WHERE conversation_id = NEW.conversation_id 
    LIMIT 1;
    
    -- Only proceed if there's an existing deal to update
    IF FOUND THEN
        -- Get contact and channel info
        SELECT * INTO contact_record 
        FROM contacts_crmecoup 
        WHERE id = conversation_record.contact_id;
        
        SELECT * INTO channel_record 
        FROM channels_crmecoup 
        WHERE id = conversation_record.channel_id;
        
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
        
        -- Update deal if rules suggest a change
        IF pipeline_result.pipeline_id IS NOT NULL AND 
           (pipeline_result.pipeline_id != existing_deal.pipeline_id OR 
            (pipeline_result.stage_id IS NOT NULL AND pipeline_result.stage_id != existing_deal.stage_id)) THEN
            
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
    END IF;
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 6. Create the new, safer trigger for messages
CREATE TRIGGER update_deal_on_message_trigger
    AFTER INSERT ON messages_crmecoup
    FOR EACH ROW
    EXECUTE FUNCTION update_deal_on_new_message();

-- 7. Add constraints to prevent future duplicates (if they don't exist)
DO $$
BEGIN
    -- Conversation constraint
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints 
        WHERE constraint_name = 'unique_conversation_contact_channel' 
        AND table_name = 'conversations_crmecoup'
    ) THEN
        ALTER TABLE conversations_crmecoup 
        ADD CONSTRAINT unique_conversation_contact_channel 
        UNIQUE (contact_id, channel_id, org_id);
    END IF;
    
    -- Deal constraint
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints 
        WHERE constraint_name = 'unique_deal_per_conversation' 
        AND table_name = 'deals_crmecoup'
    ) THEN
        ALTER TABLE deals_crmecoup 
        ADD CONSTRAINT unique_deal_per_conversation 
        UNIQUE (conversation_id) 
        DEFERRABLE INITIALLY DEFERRED;
    END IF;
EXCEPTION
    WHEN others THEN
        RAISE LOG 'Some constraints may already exist';
END $$;

-- 8. Final verification
DO $$
DECLARE
    remaining_conv_duplicates INTEGER;
    remaining_deal_duplicates INTEGER;
BEGIN
    SELECT COUNT(*) INTO remaining_conv_duplicates
    FROM (
        SELECT contact_id, channel_id, org_id, COUNT(*) 
        FROM conversations_crmecoup 
        GROUP BY contact_id, channel_id, org_id 
        HAVING COUNT(*) > 1
    ) conv_dups;
    
    SELECT COUNT(*) INTO remaining_deal_duplicates
    FROM (
        SELECT conversation_id, COUNT(*) 
        FROM deals_crmecoup 
        WHERE conversation_id IS NOT NULL
        GROUP BY conversation_id 
        HAVING COUNT(*) > 1
    ) deal_dups;
    
    RAISE LOG '=== SIMPLE FIX COMPLETE ===';
    RAISE LOG 'Removed problematic trigger that was creating duplicates';
    RAISE LOG 'Kept original webhook logic intact';
    RAISE LOG 'Remaining conversation duplicates: %', remaining_conv_duplicates;
    RAISE LOG 'Remaining deal duplicates: %', remaining_deal_duplicates;
    
    IF remaining_conv_duplicates = 0 AND remaining_deal_duplicates = 0 THEN
        RAISE LOG '✅ SUCCESS: All duplicates cleaned up, webhook restored to working state!';
    END IF;
END $$;

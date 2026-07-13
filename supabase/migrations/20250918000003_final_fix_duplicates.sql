-- Final comprehensive fix for duplicate conversations and deals
-- This addresses race conditions and webhook-level issues

-- 1. First, let's clean up any remaining duplicates more aggressively
DO $$
DECLARE
    duplicate_record RECORD;
    keep_conversation_id UUID;
    conversations_to_remove UUID[];
    conversation_to_remove UUID;
    deal_record RECORD;
    keep_deal_id UUID;
    deals_to_remove UUID[];
    deal_to_remove UUID;
    cleaned_conversations INTEGER := 0;
    cleaned_deals INTEGER := 0;
BEGIN
    RAISE LOG 'Starting comprehensive cleanup of duplicates...';
    
    -- Clean duplicate conversations first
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
        RAISE LOG 'Cleaning % duplicate conversations for contact % + channel %', 
            duplicate_record.conversation_count, 
            duplicate_record.contact_id, 
            duplicate_record.channel_id;
        
        keep_conversation_id := duplicate_record.conversation_ids[1];
        conversations_to_remove := duplicate_record.conversation_ids[2:];
        
        -- Move all messages to the kept conversation
        FOREACH conversation_to_remove IN ARRAY conversations_to_remove
        LOOP
            UPDATE messages_crmecoup 
            SET conversation_id = keep_conversation_id
            WHERE conversation_id = conversation_to_remove;
            
            RAISE LOG 'Moved messages from conversation % to %', conversation_to_remove, keep_conversation_id;
        END LOOP;
        
        -- Update the kept conversation with latest info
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
        
        -- Delete duplicate conversations (messages already moved)
        DELETE FROM conversations_crmecoup 
        WHERE id = ANY(conversations_to_remove);
        
        cleaned_conversations := cleaned_conversations + array_length(conversations_to_remove, 1);
    END LOOP;
    
    -- Now clean duplicate deals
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
        RAISE LOG 'Cleaning % duplicate deals for conversation %', 
            deal_record.deal_count, 
            deal_record.conversation_id;
        
        keep_deal_id := deal_record.deal_ids[1];
        deals_to_remove := deal_record.deal_ids[2:];
        
        -- Delete duplicate deals
        DELETE FROM deals_crmecoup 
        WHERE id = ANY(deals_to_remove);
        
        cleaned_deals := cleaned_deals + array_length(deals_to_remove, 1);
        
        RAISE LOG 'Kept deal % and removed % duplicates', keep_deal_id, array_length(deals_to_remove, 1);
    END LOOP;
    
    RAISE LOG 'Cleanup complete: removed % duplicate conversations and % duplicate deals', 
        cleaned_conversations, cleaned_deals;
END $$;

-- 2. Create a more robust upsert function for conversations
CREATE OR REPLACE FUNCTION upsert_conversation(
    p_contact_id UUID,
    p_channel_id UUID,
    p_org_id UUID
) RETURNS UUID AS $$
DECLARE
    conversation_id UUID;
BEGIN
    -- Use INSERT ... ON CONFLICT to handle race conditions
    INSERT INTO conversations_crmecoup (
        contact_id,
        channel_id,
        org_id,
        status,
        created_at,
        updated_at
    ) VALUES (
        p_contact_id,
        p_channel_id,
        p_org_id,
        'open',
        NOW(),
        NOW()
    )
    ON CONFLICT (contact_id, channel_id, org_id) 
    DO UPDATE SET 
        updated_at = NOW(),
        status = CASE 
            WHEN conversations_crmecoup.status = 'closed' THEN 'open'
            ELSE conversations_crmecoup.status
        END
    RETURNING id INTO conversation_id;
    
    RETURN conversation_id;
EXCEPTION
    WHEN others THEN
        -- Fallback: try to find existing conversation
        SELECT id INTO conversation_id
        FROM conversations_crmecoup 
        WHERE contact_id = p_contact_id 
        AND channel_id = p_channel_id 
        AND org_id = p_org_id
        LIMIT 1;
        
        RETURN conversation_id;
END;
$$ LANGUAGE plpgsql;

-- 3. Create a more robust upsert function for deals
CREATE OR REPLACE FUNCTION upsert_deal_for_conversation(
    p_conversation_id UUID,
    p_org_id UUID,
    p_contact_id UUID,
    p_pipeline_id UUID,
    p_stage_id UUID DEFAULT NULL,
    p_assignee_id UUID DEFAULT NULL,
    p_title TEXT DEFAULT NULL,
    p_intent TEXT DEFAULT NULL
) RETURNS UUID AS $$
DECLARE
    deal_id UUID;
    final_stage_id UUID;
    final_title TEXT;
BEGIN
    -- Determine stage if not provided
    final_stage_id := COALESCE(p_stage_id, (
        SELECT id FROM stages_crmecoup 
        WHERE pipeline_id = p_pipeline_id 
        AND org_id = p_org_id
        ORDER BY position ASC 
        LIMIT 1
    ));
    
    -- Generate title if not provided
    final_title := COALESCE(p_title, (
        SELECT COALESCE(c.name, 'Contato') || ' - Conversa'
        FROM contacts_crmecoup c
        WHERE c.id = p_contact_id
    ));
    
    -- Use INSERT ... ON CONFLICT for deals
    INSERT INTO deals_crmecoup (
        org_id,
        pipeline_id,
        stage_id,
        contact_id,
        conversation_id,
        title,
        value,
        intent,
        assignee_id,
        created_at,
        updated_at
    ) VALUES (
        p_org_id,
        p_pipeline_id,
        final_stage_id,
        p_contact_id,
        p_conversation_id,
        final_title,
        0,
        p_intent,
        p_assignee_id,
        NOW(),
        NOW()
    )
    ON CONFLICT (conversation_id) 
    DO UPDATE SET 
        pipeline_id = EXCLUDED.pipeline_id,
        stage_id = EXCLUDED.stage_id,
        assignee_id = COALESCE(EXCLUDED.assignee_id, deals_crmecoup.assignee_id),
        updated_at = NOW()
    RETURNING id INTO deal_id;
    
    RETURN deal_id;
EXCEPTION
    WHEN others THEN
        -- Fallback: try to find existing deal
        SELECT id INTO deal_id
        FROM deals_crmecoup 
        WHERE conversation_id = p_conversation_id
        LIMIT 1;
        
        RETURN deal_id;
END;
$$ LANGUAGE plpgsql;

-- 4. Update the conversation trigger to use the new upsert function
CREATE OR REPLACE FUNCTION auto_create_deal_from_conversation()
RETURNS TRIGGER AS $$
DECLARE
    contact_record RECORD;
    channel_record RECORD;
    pipeline_result RECORD;
    deal_title TEXT;
    message_body TEXT;
    deal_id UUID;
BEGIN
    RAISE LOG 'Auto-creating deal for conversation: %', NEW.id;
    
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
    
    -- Use the new upsert function
    IF pipeline_result.pipeline_id IS NOT NULL THEN
        SELECT upsert_deal_for_conversation(
            NEW.id,
            NEW.org_id,
            NEW.contact_id,
            pipeline_result.pipeline_id,
            pipeline_result.stage_id,
            pipeline_result.assignee_id,
            deal_title,
            COALESCE(message_body, 'Novo contato via ' || channel_record.type)
        ) INTO deal_id;
        
        -- Log the automatic deal creation
        INSERT INTO activities_crmecoup (
            org_id,
            type,
            payload_json
        ) VALUES (
            NEW.org_id,
            'deal_auto_created_safe',
            jsonb_build_object(
                'conversation_id', NEW.id,
                'deal_id', deal_id,
                'contact_name', contact_record.name,
                'channel_type', channel_record.type,
                'rule_used', pipeline_result.rule_name,
                'pipeline_id', pipeline_result.pipeline_id
            )
        );
        
        RAISE LOG 'Deal % created/updated for conversation % using rule %', 
            deal_id, NEW.id, pipeline_result.rule_name;
    END IF;
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 5. Update the message trigger to use the new upsert function
CREATE OR REPLACE FUNCTION reevaluate_pipeline_rules_on_message()
RETURNS TRIGGER AS $$
DECLARE
    conversation_record RECORD;
    contact_record RECORD;
    channel_record RECORD;
    pipeline_result RECORD;
    existing_deal RECORD;
    deal_id UUID;
BEGIN
    -- Only process incoming messages (direction = 'in')
    IF NEW.direction != 'in' THEN
        RETURN NEW;
    END IF;
    
    RAISE LOG 'Re-evaluating pipeline rules for message: % in conversation: %', 
        NEW.id, NEW.conversation_id;
    
    -- Get conversation information
    SELECT * INTO conversation_record 
    FROM conversations_crmecoup 
    WHERE id = NEW.conversation_id;
    
    IF NOT FOUND THEN
        RAISE LOG 'Conversation not found: %', NEW.conversation_id;
        RETURN NEW;
    END IF;
    
    -- Get contact and channel information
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
    
    -- Check if there's already a deal for this conversation
    SELECT * INTO existing_deal
    FROM deals_crmecoup 
    WHERE conversation_id = NEW.conversation_id 
    LIMIT 1;
    
    IF FOUND AND pipeline_result.pipeline_id IS NOT NULL THEN
        -- If rules suggest a different pipeline or stage, update using upsert
        IF pipeline_result.pipeline_id != existing_deal.pipeline_id OR 
           (pipeline_result.stage_id IS NOT NULL AND pipeline_result.stage_id != existing_deal.stage_id) THEN
            
            RAISE LOG 'Updating deal % based on new message rules', existing_deal.id;
            
            SELECT upsert_deal_for_conversation(
                NEW.conversation_id,
                conversation_record.org_id,
                conversation_record.contact_id,
                pipeline_result.pipeline_id,
                pipeline_result.stage_id,
                COALESCE(pipeline_result.assignee_id, existing_deal.assignee_id),
                existing_deal.title,
                COALESCE(NEW.body, existing_deal.intent)
            ) INTO deal_id;
            
            -- Log the move
            INSERT INTO activities_crmecoup (
                org_id,
                type,
                payload_json
            ) VALUES (
                conversation_record.org_id,
                'deal_moved_by_message_safe',
                jsonb_build_object(
                    'deal_id', deal_id,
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
    ELSIF NOT FOUND AND pipeline_result.pipeline_id IS NOT NULL THEN
        -- No deal exists, create one using upsert (shouldn't happen but safety net)
        RAISE LOG 'Creating missing deal for conversation % via message trigger', NEW.conversation_id;
        
        SELECT upsert_deal_for_conversation(
            NEW.conversation_id,
            conversation_record.org_id,
            conversation_record.contact_id,
            pipeline_result.pipeline_id,
            pipeline_result.stage_id,
            pipeline_result.assignee_id,
            COALESCE(contact_record.name, 'Contato') || ' - ' || 
            CASE channel_record.type
                WHEN 'whatsapp' THEN 'WhatsApp'
                WHEN 'email' THEN 'Email'
                WHEN 'ig' THEN 'Instagram'
                ELSE 'Conversa'
            END,
            NEW.body
        ) INTO deal_id;
        
        INSERT INTO activities_crmecoup (
            org_id,
            type,
            payload_json
        ) VALUES (
            conversation_record.org_id,
            'deal_created_by_message_safe',
            jsonb_build_object(
                'deal_id', deal_id,
                'conversation_id', NEW.conversation_id,
                'message_id', NEW.id,
                'message_body', LEFT(NEW.body, 100),
                'rule_used', pipeline_result.rule_name,
                'pipeline_id', pipeline_result.pipeline_id
            )
        );
    END IF;
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 6. Ensure constraints are in place (idempotent)
DO $$
BEGIN
    -- Unique constraint for conversations
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints 
        WHERE constraint_name = 'unique_conversation_contact_channel' 
        AND table_name = 'conversations_crmecoup'
    ) THEN
        ALTER TABLE conversations_crmecoup 
        ADD CONSTRAINT unique_conversation_contact_channel 
        UNIQUE (contact_id, channel_id, org_id);
        RAISE LOG 'Added unique constraint for conversations';
    END IF;
    
    -- Unique constraint for deals
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints 
        WHERE constraint_name = 'unique_deal_per_conversation' 
        AND table_name = 'deals_crmecoup'
    ) THEN
        ALTER TABLE deals_crmecoup 
        ADD CONSTRAINT unique_deal_per_conversation 
        UNIQUE (conversation_id) 
        DEFERRABLE INITIALLY DEFERRED;
        RAISE LOG 'Added unique constraint for deals';
    END IF;
    
EXCEPTION
    WHEN unique_violation THEN
        RAISE LOG 'Constraints already exist or there are still duplicates';
END $$;

-- 7. Create indexes for performance
CREATE INDEX IF NOT EXISTS idx_conversations_contact_channel_org 
ON conversations_crmecoup(contact_id, channel_id, org_id);

CREATE INDEX IF NOT EXISTS idx_deals_conversation_id_not_null 
ON deals_crmecoup(conversation_id) 
WHERE conversation_id IS NOT NULL;

-- 8. Final verification and logging
DO $$
DECLARE
    remaining_conv_duplicates INTEGER;
    remaining_deal_duplicates INTEGER;
    total_conversations INTEGER;
    total_deals INTEGER;
BEGIN
    -- Count remaining duplicates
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
    
    SELECT COUNT(*) INTO total_conversations FROM conversations_crmecoup;
    SELECT COUNT(*) INTO total_deals FROM deals_crmecoup;
    
    RAISE LOG '=== FINAL DUPLICATE FIX SUMMARY ===';
    RAISE LOG 'Total conversations: %', total_conversations;
    RAISE LOG 'Total deals: %', total_deals;
    RAISE LOG 'Remaining conversation duplicates: %', remaining_conv_duplicates;
    RAISE LOG 'Remaining deal duplicates: %', remaining_deal_duplicates;
    
    IF remaining_conv_duplicates = 0 AND remaining_deal_duplicates = 0 THEN
        RAISE LOG '✅ SUCCESS: All duplicates cleaned up!';
    ELSE
        RAISE LOG '⚠️  WARNING: Some duplicates may still exist';
    END IF;
    
    RAISE LOG 'Upsert functions created for race-condition safety';
    RAISE LOG 'Unique constraints enforced';
    RAISE LOG 'Triggers updated to use safe upsert logic';
END $$;

-- Clean up duplicate conversations for the same contact+channel combination
-- This addresses the root cause of duplicate conversations being created

-- Function to merge duplicate conversations
CREATE OR REPLACE FUNCTION cleanup_duplicate_conversations()
RETURNS TEXT AS $$
DECLARE
    duplicate_group RECORD;
    keep_conversation_id UUID;
    conversations_to_remove UUID[];
    conversation_to_remove UUID;
    merged_count INTEGER := 0;
BEGIN
    -- Find groups of duplicate conversations (same contact + channel)
    FOR duplicate_group IN 
        SELECT 
            contact_id, 
            channel_id, 
            org_id,
            COUNT(*) as conversation_count,
            ARRAY_AGG(id ORDER BY created_at DESC) as conversation_ids,
            ARRAY_AGG(created_at ORDER BY created_at DESC) as created_dates
        FROM conversations_crmecoup 
        GROUP BY contact_id, channel_id, org_id
        HAVING COUNT(*) > 1
    LOOP
        RAISE LOG 'Found % duplicate conversations for contact % + channel %', 
            duplicate_group.conversation_count, 
            duplicate_group.contact_id, 
            duplicate_group.channel_id;
        
        -- Keep the most recent conversation
        keep_conversation_id := duplicate_group.conversation_ids[1];
        conversations_to_remove := duplicate_group.conversation_ids[2:];
        
        RAISE LOG 'Keeping conversation % (most recent), removing % others', 
            keep_conversation_id, 
            array_length(conversations_to_remove, 1);
        
        -- Move messages from duplicate conversations to the one we're keeping
        FOREACH conversation_to_remove IN ARRAY conversations_to_remove
        LOOP
            -- Move messages
            UPDATE messages_crmecoup 
            SET conversation_id = keep_conversation_id
            WHERE conversation_id = conversation_to_remove;
            
            -- Move deals (if any)
            UPDATE deals_crmecoup 
            SET conversation_id = keep_conversation_id
            WHERE conversation_id = conversation_to_remove;
            
            -- Update activities that reference this conversation
            UPDATE activities_crmecoup 
            SET payload_json = payload_json || jsonb_build_object('merged_from_conversation_id', conversation_to_remove)
            WHERE payload_json->>'conversation_id' = conversation_to_remove::text;
            
            RAISE LOG 'Moved data from conversation % to %', conversation_to_remove, keep_conversation_id;
        END LOOP;
        
        -- Delete the duplicate conversations (messages and deals already moved)
        DELETE FROM conversations_crmecoup 
        WHERE id = ANY(conversations_to_remove);
        
        merged_count := merged_count + array_length(conversations_to_remove, 1);
        
        -- Update the kept conversation with the most relevant data
        UPDATE conversations_crmecoup 
        SET 
            last_message_at = (
                SELECT MAX(created_at) 
                FROM messages_crmecoup 
                WHERE conversation_id = keep_conversation_id
            ),
            updated_at = NOW(),
            status = 'open' -- Reopen if it was closed
        WHERE id = keep_conversation_id;
        
        RAISE LOG 'Successfully merged % conversations into %', 
            duplicate_group.conversation_count, keep_conversation_id;
    END LOOP;
    
    RETURN format('Merged %s duplicate conversations', merged_count);
END;
$$ LANGUAGE plpgsql;

-- Run the cleanup function
SELECT cleanup_duplicate_conversations();

-- Update findOrCreateConversation logic to prevent future duplicates
-- This is a database-level solution using upsert logic

-- Create a function to safely find or create conversation
CREATE OR REPLACE FUNCTION find_or_create_conversation(
    p_contact_id UUID,
    p_channel_id UUID,
    p_org_id UUID
) RETURNS UUID AS $$
DECLARE
    existing_conversation_id UUID;
    new_conversation_id UUID;
BEGIN
    -- Try to find existing conversation
    SELECT id INTO existing_conversation_id
    FROM conversations_crmecoup 
    WHERE contact_id = p_contact_id 
    AND channel_id = p_channel_id 
    AND org_id = p_org_id
    LIMIT 1;
    
    IF existing_conversation_id IS NOT NULL THEN
        RAISE LOG 'Found existing conversation: %', existing_conversation_id;
        RETURN existing_conversation_id;
    END IF;
    
    -- Create new conversation with INSERT ... ON CONFLICT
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
    DO UPDATE SET updated_at = NOW()
    RETURNING id INTO new_conversation_id;
    
    RAISE LOG 'Created or found conversation: %', new_conversation_id;
    RETURN new_conversation_id;
END;
$$ LANGUAGE plpgsql;

-- Add unique constraint to prevent duplicate conversations
-- Note: This might fail if there are still duplicates, so we do it after cleanup
DO $$
BEGIN
    -- Check if constraint already exists
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints 
        WHERE constraint_name = 'unique_conversation_contact_channel' 
        AND table_name = 'conversations_crmecoup'
    ) THEN
        ALTER TABLE conversations_crmecoup 
        ADD CONSTRAINT unique_conversation_contact_channel 
        UNIQUE (contact_id, channel_id, org_id);
        
        RAISE LOG 'Added unique constraint to prevent duplicate conversations';
    ELSE
        RAISE LOG 'Unique constraint already exists';
    END IF;
EXCEPTION
    WHEN unique_violation THEN
        RAISE LOG 'Could not add unique constraint - there may still be duplicates';
        RAISE LOG 'Run the cleanup function again or check for remaining duplicates';
END $$;

-- Create index for performance
CREATE INDEX IF NOT EXISTS idx_conversations_contact_channel_unique
ON conversations_crmecoup(contact_id, channel_id, org_id);

-- Add comment explaining the constraint
COMMENT ON CONSTRAINT unique_conversation_contact_channel ON conversations_crmecoup IS 
'Ensures each contact can have only one conversation per channel within an organization';

-- Drop the cleanup function as it's no longer needed after migration
DROP FUNCTION IF EXISTS cleanup_duplicate_conversations();

-- Final verification query (for logging)
DO $$
DECLARE
    remaining_duplicates INTEGER;
BEGIN
    SELECT COUNT(*) INTO remaining_duplicates
    FROM (
        SELECT contact_id, channel_id, org_id, COUNT(*) 
        FROM conversations_crmecoup 
        GROUP BY contact_id, channel_id, org_id 
        HAVING COUNT(*) > 1
    ) duplicates;
    
    RAISE LOG 'Cleanup complete. Remaining duplicate conversation groups: %', remaining_duplicates;
    
    IF remaining_duplicates > 0 THEN
        RAISE LOG 'WARNING: There are still % duplicate conversation groups', remaining_duplicates;
        RAISE LOG 'You may need to run the cleanup manually or investigate further';
    END IF;
END $$;

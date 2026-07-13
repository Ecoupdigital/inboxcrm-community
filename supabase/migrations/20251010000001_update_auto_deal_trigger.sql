-- Migration: Update Auto Deal Trigger to Respect Lead Creation Mode
-- Description: Modifies the auto_create_deal_from_conversation function to check organization's lead_creation_mode
-- Date: 2025-10-10

-- Drop existing trigger first
DROP TRIGGER IF EXISTS auto_create_deal_trigger ON conversations_crmecoup;

-- Replace the function to check lead_creation_mode
CREATE OR REPLACE FUNCTION auto_create_deal_from_conversation()
RETURNS TRIGGER AS $$
DECLARE
    contact_record RECORD;
    channel_record RECORD;
    pipeline_result RECORD;
    org_record RECORD;
    deal_title TEXT;
    message_body TEXT;
BEGIN
    -- Get organization configuration
    SELECT * INTO org_record
    FROM organizations_crmecoup
    WHERE id = NEW.org_id;

    -- Check if automatic lead creation is enabled
    IF org_record.lead_creation_mode = 'manual' THEN
        -- Skip automatic deal creation
        RETURN NEW;
    END IF;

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

-- Recreate the trigger
CREATE TRIGGER auto_create_deal_trigger
    AFTER INSERT ON conversations_crmecoup
    FOR EACH ROW
    EXECUTE FUNCTION auto_create_deal_from_conversation();

-- Add comment
COMMENT ON FUNCTION auto_create_deal_from_conversation IS
'Cria automaticamente um deal quando uma nova conversa é iniciada,
mas apenas se a organização estiver configurada para criação automática (lead_creation_mode = automatic).
Se lead_creation_mode = manual, o trigger é ignorado e o usuário deve criar o lead manualmente.';

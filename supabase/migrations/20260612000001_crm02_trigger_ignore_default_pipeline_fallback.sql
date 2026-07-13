-- ONDA 0 / CRM-02: trigger update_deal_on_new_message nao deve mover deal
-- quando evaluate_pipeline_rules retorna o fallback 'Default Pipeline'
-- (nenhuma regra real casou). Sem este guard, qualquer mensagem inbound
-- resetava o deal pro 1o estagio do pipeline padrao, destruindo o funil
-- movido manualmente pelo vendedor.
--
-- Corpo identico ao live (20250918000004, linhas 198-293) exceto o guard
-- inserido apos SELECT INTO pipeline_result.
-- NAO recriar o trigger (CREATE OR REPLACE FUNCTION preserva o binding).
-- NAO tocar em auto_create_deal_from_conversation (criacao legitima usa fallback).
-- NAO tocar em evaluate_pipeline_rules (fallback e correto para criacao).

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

        -- ONDA0 CRM-02: rule_name='Default Pipeline' e o FALLBACK de
        -- "nenhuma regra casou" (evaluate_pipeline_rules, 20250918000000:191).
        -- Sem este guard, QUALQUER mensagem inbound resetava o deal pro 1o
        -- estagio do pipeline padrao, destruindo o funil movido manualmente.
        IF pipeline_result.rule_name IS NULL
           OR pipeline_result.rule_name = 'Default Pipeline' THEN
            RETURN NEW;
        END IF;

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

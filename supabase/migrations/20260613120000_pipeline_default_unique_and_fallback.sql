-- CRM-16 + CRM-20: unique default per org + resilient fallback in evaluate_pipeline_rules
-- Fase 68-04

-- 1) Fix existing duplicate defaults: keep only the oldest per org
UPDATE pipelines_crmecoup p SET is_default = false
WHERE is_default = true AND EXISTS (
  SELECT 1 FROM pipelines_crmecoup p2
  WHERE p2.org_id = p.org_id AND p2.is_default = true AND p2.created_at < p.created_at
);

-- 2) Unique partial index: only one default per org
CREATE UNIQUE INDEX IF NOT EXISTS pipelines_one_default_per_org
  ON pipelines_crmecoup (org_id) WHERE is_default;

-- 3) Trigger: setting a new default automatically unsets the previous one
CREATE OR REPLACE FUNCTION fn_pipeline_single_default() RETURNS trigger AS $$
BEGIN
  IF NEW.is_default THEN
    UPDATE pipelines_crmecoup SET is_default = false
    WHERE org_id = NEW.org_id AND id <> NEW.id AND is_default = true;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_pipeline_single_default ON pipelines_crmecoup;
CREATE TRIGGER trg_pipeline_single_default
  BEFORE INSERT OR UPDATE OF is_default ON pipelines_crmecoup
  FOR EACH ROW EXECUTE FUNCTION fn_pipeline_single_default();

-- 4) CRM-20: fix evaluate_pipeline_rules fallback to use ORDER BY position ASC LIMIT 1
-- instead of AND s.position = 0 (which breaks when UI creates stages with positions 1..5)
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

    -- No rules matched, return default pipeline's first stage by position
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
    ORDER BY s.position ASC
    LIMIT 1;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION evaluate_pipeline_rules IS 'Avalia regras de pipeline e retorna o pipeline/stage para um novo lead. Fallback usa ORDER BY position ASC (Fase 68-04).';

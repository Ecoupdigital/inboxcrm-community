-- =====================================================
-- UPDATE resolve_agent_tools TO INCLUDE CUSTOM TOOLS
-- Migration: 20250128000001_resolve_agent_tools_custom.sql
-- =====================================================

CREATE OR REPLACE FUNCTION resolve_agent_tools(
  p_org_id UUID,
  p_agent_name TEXT,
  p_enabled_tools TEXT[] DEFAULT NULL
)
RETURNS TABLE (
  tool_name TEXT,
  tool_description TEXT,
  tool_parameters_schema JSONB,
  tool_category TEXT,
  source_agent TEXT,
  is_custom BOOLEAN
)
LANGUAGE plpgsql
AS $$
DECLARE
  v_agent_tools TEXT[];
  v_inherited_agent_name TEXT;
BEGIN
  -- 1. Buscar tools do próprio agent
  SELECT enabled_tools INTO v_agent_tools
  FROM ai_agent_nodes_crmecoup
  WHERE org_id = p_org_id
    AND agent_name = p_agent_name;

  -- Se agent não existe, retornar vazio
  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Determinar quais tools usar
  IF p_enabled_tools IS NOT NULL THEN
    v_agent_tools := p_enabled_tools;
  END IF;

  -- 2. Retornar SYSTEM TOOLS do próprio agent
  RETURN QUERY
  SELECT
    t.name,
    t.description,
    t.parameters_schema,
    t.category,
    'self'::TEXT as source_agent,
    false as is_custom
  FROM ai_tools_crmecoup t
  WHERE t.org_id = p_org_id
    AND t.is_active = true
    AND (
      v_agent_tools = '{}' OR v_agent_tools IS NULL
      OR t.name = ANY(v_agent_tools)
    );

  -- 3. Retornar CUSTOM TOOLS do próprio agent
  RETURN QUERY
  SELECT
    ct.name,
    ct.description::TEXT,
    ct.input_schema as tool_parameters_schema,
    ct.category,
    'self'::TEXT as source_agent,
    true as is_custom
  FROM custom_ai_tools_crmecoup ct
  WHERE ct.org_id = p_org_id
    AND ct.is_active = true
    AND (
      v_agent_tools = '{}' OR v_agent_tools IS NULL
      OR ct.name = ANY(v_agent_tools)
    );

  -- 4. Buscar tools herdadas de secondary agents
  FOR v_inherited_agent_name IN
    SELECT secondary_agent_name
    FROM ai_agent_inheritance_crmecoup
    WHERE org_id = p_org_id
      AND primary_agent_name = p_agent_name
      AND is_active = true
  LOOP
    -- Retornar SYSTEM tools do secondary agent
    RETURN QUERY
    SELECT
      t.name,
      t.description,
      t.parameters_schema,
      t.category,
      v_inherited_agent_name::TEXT as source_agent,
      false as is_custom
    FROM ai_tools_crmecoup t
    WHERE t.org_id = p_org_id
      AND t.is_active = true
      AND t.name = ANY(
        SELECT unnest(enabled_tools)
        FROM ai_agent_nodes_crmecoup
        WHERE org_id = p_org_id
          AND agent_name = v_inherited_agent_name
      );

    -- Retornar CUSTOM tools do secondary agent
    RETURN QUERY
    SELECT
      ct.name,
      ct.description::TEXT,
      ct.input_schema as tool_parameters_schema,
      ct.category,
      v_inherited_agent_name::TEXT as source_agent,
      true as is_custom
    FROM custom_ai_tools_crmecoup ct
    WHERE ct.org_id = p_org_id
      AND ct.is_active = true
      AND ct.name = ANY(
        SELECT unnest(enabled_tools)
        FROM ai_agent_nodes_crmecoup
        WHERE org_id = p_org_id
          AND agent_name = v_inherited_agent_name
      );
  END LOOP;

  RETURN;
END;
$$;

COMMENT ON FUNCTION resolve_agent_tools IS 'Resolve todas as tools disponíveis para um agent, incluindo system tools, custom tools e tools herdadas de secondary agents';

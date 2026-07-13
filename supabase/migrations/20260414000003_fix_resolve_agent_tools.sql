-- =====================================================
-- FIX: resolve_agent_tools queries WRONG table
-- Bug 1: Uses ai_agent_nodes_crmecoup (0 rows) instead of ai_agents_crmecoup
-- Bug 2: References is_active column that doesn't exist on ai_agent_inheritance_crmecoup
-- Also fixes list_agents which had the same wrong table reference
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
  -- 1. Buscar tools do proprio agent (FIX: ai_agents_crmecoup instead of ai_agent_nodes_crmecoup)
  SELECT a.enabled_tools INTO v_agent_tools
  FROM ai_agents_crmecoup a
  WHERE a.org_id = p_org_id
    AND a.agent_name = p_agent_name;

  -- Se agent nao existe, retornar vazio
  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Determinar quais tools usar
  IF p_enabled_tools IS NOT NULL THEN
    v_agent_tools := p_enabled_tools;
  END IF;

  -- 2. Retornar SYSTEM TOOLS do proprio agent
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

  -- 3. Retornar CUSTOM TOOLS do proprio agent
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
  -- FIX: removed is_active filter (column doesn't exist on ai_agent_inheritance_crmecoup)
  FOR v_inherited_agent_name IN
    SELECT secondary_agent_name
    FROM ai_agent_inheritance_crmecoup
    WHERE org_id = p_org_id
      AND primary_agent_name = p_agent_name
  LOOP
    -- Retornar SYSTEM tools do secondary agent
    -- FIX: query ai_agents_crmecoup instead of ai_agent_nodes_crmecoup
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
        SELECT unnest(sa.enabled_tools)
        FROM ai_agents_crmecoup sa
        WHERE sa.org_id = p_org_id
          AND sa.agent_name = v_inherited_agent_name
      );

    -- Retornar CUSTOM tools do secondary agent
    -- FIX: query ai_agents_crmecoup instead of ai_agent_nodes_crmecoup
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
        SELECT unnest(sa.enabled_tools)
        FROM ai_agents_crmecoup sa
        WHERE sa.org_id = p_org_id
          AND sa.agent_name = v_inherited_agent_name
      );
  END LOOP;

  RETURN;
END;
$$;

COMMENT ON FUNCTION resolve_agent_tools IS 'Resolve todas as tools disponiveis para um agent, incluindo system tools, custom tools e tools herdadas de secondary agents';

-- =====================================================
-- FIX: list_agents also referenced ai_agent_nodes_crmecoup
-- =====================================================

CREATE OR REPLACE FUNCTION list_agents(p_org_id UUID)
RETURNS TABLE (
  agent_name TEXT,
  agent_type TEXT,
  enabled_tools TEXT[],
  inherits_from TEXT[],
  total_tools INTEGER
)
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN QUERY
  SELECT
    a.agent_name,
    a.agent_type,
    a.enabled_tools,
    COALESCE(
      ARRAY_AGG(i.secondary_agent_name ORDER BY i.inheritance_order)
      FILTER (WHERE i.secondary_agent_name IS NOT NULL),
      '{}'::TEXT[]
    ) as inherits_from,
    (
      SELECT COUNT(DISTINCT rt.tool_name)::INTEGER
      FROM resolve_agent_tools(p_org_id, a.agent_name, a.enabled_tools) rt
    ) as total_tools
  FROM ai_agents_crmecoup a
  LEFT JOIN ai_agent_inheritance_crmecoup i
    ON i.org_id = a.org_id AND i.primary_agent_name = a.agent_name
  WHERE a.org_id = p_org_id
  GROUP BY a.agent_name, a.agent_type, a.enabled_tools, a.created_at
  ORDER BY a.created_at DESC;
END;
$$;

COMMENT ON FUNCTION list_agents IS 'Lista todos os agents de uma organizacao com suas tools e heranca';

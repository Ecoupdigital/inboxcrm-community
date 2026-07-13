-- =============================================================================
-- Fase 68-05 Task 1: Zero-tools semantics for resolve_agent_tools
-- IA-24 + IA-25: array vazio = ZERO tools; NULL = todas (compat legada)
-- =============================================================================

BEGIN;

-- Recriar resolve_agent_tools com semântica correta:
--   enabled_tools = []  → early return, zero tools (agente sem ferramentas)
--   enabled_tools IS NULL → todas as tools disponíveis (compat legada)
CREATE OR REPLACE FUNCTION public.resolve_agent_tools(
  p_org_id        uuid,
  p_agent_name    text,
  p_enabled_tools text[] DEFAULT NULL::text[]
)
RETURNS TABLE(
  tool_name              text,
  tool_description       text,
  tool_parameters_schema jsonb,
  tool_category          text,
  source_agent           text,
  is_custom              boolean
)
LANGUAGE plpgsql
AS $function$
DECLARE
  v_agent_tools          TEXT[];
  v_inherited_agent_name TEXT;
BEGIN
  -- 1. Carregar enabled_tools do agente (ou usar override de parametro)
  SELECT a.enabled_tools INTO v_agent_tools
  FROM ai_agents_crmecoup a
  WHERE a.org_id = p_org_id AND a.agent_name = p_agent_name;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF p_enabled_tools IS NOT NULL THEN
    v_agent_tools := p_enabled_tools;
  END IF;

  -- Early return: array VAZIO = agente explicitamente sem tools (zero prompt-injection)
  -- NULL = sem restrição (todas as tools disponíveis — compat com agentes antigos)
  IF v_agent_tools = '{}' THEN
    RETURN;
  END IF;

  -- 2. SYSTEM TOOLS (per-org + globais) com override aplicado
  --    LEFT JOIN em ai_tool_org_overrides_crmecoup:
  --    - COALESCE(override.description, global.description)
  --    - COALESCE(override.parameters_schema, global.parameters_schema)
  --    - Filtra is_disabled=true (tool desativada para essa org)
  RETURN QUERY
  SELECT
    t.name,
    COALESCE(o.description_override, t.description)           AS tool_description,
    COALESCE(o.parameters_schema_override, t.parameters_schema) AS tool_parameters_schema,
    t.category,
    'self'::TEXT,
    false
  FROM ai_tools_crmecoup t
  LEFT JOIN ai_tool_org_overrides_crmecoup o
    ON o.org_id = p_org_id AND o.tool_name = t.name
  WHERE (t.org_id = p_org_id OR t.org_id IS NULL)
    AND t.is_active = true
    AND COALESCE(o.is_disabled, false) = false
    AND (v_agent_tools IS NULL OR t.name = ANY(v_agent_tools));

  -- 3. CUSTOM TOOLS (so per-org, sem override — customizacao ja e per-org)
  RETURN QUERY
  SELECT
    ct.name,
    ct.description::TEXT,
    ct.input_schema,
    ct.category,
    'self'::TEXT,
    true
  FROM custom_ai_tools_crmecoup ct
  WHERE ct.org_id = p_org_id
    AND ct.is_active = true
    AND (v_agent_tools IS NULL OR ct.name = ANY(v_agent_tools));

  -- 4. TOOLS HERDADAS de secondary agents
  FOR v_inherited_agent_name IN
    SELECT secondary_agent_name
    FROM ai_agent_inheritance_crmecoup
    WHERE org_id = p_org_id AND primary_agent_name = p_agent_name
  LOOP
    -- System tools herdadas (com override)
    RETURN QUERY
    SELECT
      t.name,
      COALESCE(o.description_override, t.description)            AS tool_description,
      COALESCE(o.parameters_schema_override, t.parameters_schema) AS tool_parameters_schema,
      t.category,
      v_inherited_agent_name::TEXT,
      false
    FROM ai_tools_crmecoup t
    LEFT JOIN ai_tool_org_overrides_crmecoup o
      ON o.org_id = p_org_id AND o.tool_name = t.name
    WHERE (t.org_id = p_org_id OR t.org_id IS NULL)
      AND t.is_active = true
      AND COALESCE(o.is_disabled, false) = false
      AND t.name = ANY(
        SELECT unnest(sa.enabled_tools)
        FROM ai_agents_crmecoup sa
        WHERE sa.org_id = p_org_id AND sa.agent_name = v_inherited_agent_name
      );

    -- Custom tools herdadas
    RETURN QUERY
    SELECT
      ct.name,
      ct.description::TEXT,
      ct.input_schema,
      ct.category,
      v_inherited_agent_name::TEXT,
      true
    FROM custom_ai_tools_crmecoup ct
    WHERE ct.org_id = p_org_id
      AND ct.is_active = true
      AND ct.name = ANY(
        SELECT unnest(sa.enabled_tools)
        FROM ai_agents_crmecoup sa
        WHERE sa.org_id = p_org_id AND sa.agent_name = v_inherited_agent_name
      );
  END LOOP;
END;
$function$;

COMMENT ON FUNCTION public.resolve_agent_tools IS
  'Resolve tools disponíveis para um agente, aplicando overrides per-org.
   Semântica: enabled_tools={} → ZERO tools (early return seguro);
              enabled_tools IS NULL → todas as tools disponíveis (compat legada).
   Introduzido em fase 46-02, semântica zero-tools corrigida em fase 68-05.';

COMMIT;

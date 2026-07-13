-- =====================================================
-- AI AGENT INHERITANCE SYSTEM (Uchat-style)
-- Permite que agents herdem functions de outros agents
-- =====================================================

-- =====================================================
-- 1. TABELA DE AGENTS
-- =====================================================
-- Armazena metadata de agents AI configurados
CREATE TABLE IF NOT EXISTS ai_agent_nodes_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  node_id UUID NOT NULL, -- ID do nó de automation (automation_nodes_crmecoup)
  automation_id UUID NOT NULL REFERENCES automations_crmecoup(id) ON DELETE CASCADE,

  -- Agent Identity
  agent_name TEXT NOT NULL, -- Nome único do agent (ex: "sales_agent", "support_agent")
  agent_type TEXT NOT NULL CHECK (agent_type IN ('primary', 'secondary')), -- Primary herda de secondary

  -- Configuration
  enabled_tools TEXT[] DEFAULT '{}', -- Lista de tool names habilitadas neste agent

  -- Metadata
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),

  -- Garantir nome único por organização
  UNIQUE(org_id, agent_name)
);

-- Índices para performance
CREATE INDEX IF NOT EXISTS idx_ai_agent_nodes_org_id ON ai_agent_nodes_crmecoup(org_id);
CREATE INDEX IF NOT EXISTS idx_ai_agent_nodes_node_id ON ai_agent_nodes_crmecoup(node_id);
CREATE INDEX IF NOT EXISTS idx_ai_agent_nodes_automation_id ON ai_agent_nodes_crmecoup(automation_id);
CREATE INDEX IF NOT EXISTS idx_ai_agent_nodes_name ON ai_agent_nodes_crmecoup(agent_name);

-- RLS Policies
ALTER TABLE ai_agent_nodes_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their org agents"
  ON ai_agent_nodes_crmecoup FOR SELECT
  USING (
    org_id IN (
      SELECT org_id FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

CREATE POLICY "Users can manage their org agents"
  ON ai_agent_nodes_crmecoup FOR ALL
  USING (
    org_id IN (
      SELECT org_id FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

-- =====================================================
-- 2. TABELA DE HERANÇA (Relacionamento Many-to-Many)
-- =====================================================
-- Define quais agents herdam de quais (Primary -> Secondary)
CREATE TABLE IF NOT EXISTS ai_agent_inheritance_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,

  primary_agent_name TEXT NOT NULL, -- Agent que herda
  secondary_agent_name TEXT NOT NULL, -- Agent de onde herda

  inheritance_order INTEGER DEFAULT 0, -- Ordem de prioridade (menor = maior prioridade)

  created_at TIMESTAMPTZ DEFAULT now(),

  -- Prevenir duplicatas
  UNIQUE(org_id, primary_agent_name, secondary_agent_name)
);

-- Índices
CREATE INDEX IF NOT EXISTS idx_ai_agent_inheritance_org_id ON ai_agent_inheritance_crmecoup(org_id);
CREATE INDEX IF NOT EXISTS idx_ai_agent_inheritance_primary ON ai_agent_inheritance_crmecoup(primary_agent_name);

-- RLS Policies
ALTER TABLE ai_agent_inheritance_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their org agent inheritance"
  ON ai_agent_inheritance_crmecoup FOR SELECT
  USING (
    org_id IN (
      SELECT org_id FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

CREATE POLICY "Users can manage their org agent inheritance"
  ON ai_agent_inheritance_crmecoup FOR ALL
  USING (
    org_id IN (
      SELECT org_id FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

-- =====================================================
-- 3. FUNÇÃO: RESOLVER TOOLS DE UM AGENT (COM HERANÇA)
-- =====================================================
-- Retorna lista de tools disponíveis para um agent,
-- incluindo tools herdadas de secondary agents
CREATE OR REPLACE FUNCTION resolve_agent_tools(
  p_org_id UUID,
  p_agent_name TEXT,
  p_enabled_tools TEXT[] DEFAULT NULL -- Se NULL, usar config do agent; se array vazio, todas as tools
)
RETURNS TABLE (
  tool_name TEXT,
  tool_description TEXT,
  tool_parameters_schema JSONB,
  tool_category TEXT,
  source_agent TEXT -- De onde veio a tool ("self" ou nome do secondary agent)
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
  -- Se p_enabled_tools foi passado explicitamente, usar isso
  -- Senão, usar v_agent_tools do banco
  IF p_enabled_tools IS NOT NULL THEN
    v_agent_tools := p_enabled_tools;
  END IF;

  -- 2. Retornar tools do próprio agent
  RETURN QUERY
  SELECT
    t.name,
    t.description,
    t.parameters_schema,
    t.category,
    'self'::TEXT as source_agent
  FROM ai_tools_crmecoup t
  WHERE t.org_id = p_org_id
    AND t.is_active = true
    AND (
      -- Se array vazio, retornar todas as tools
      v_agent_tools = '{}' OR v_agent_tools IS NULL
      -- Senão, filtrar pelas habilitadas
      OR t.name = ANY(v_agent_tools)
    );

  -- 3. Buscar tools herdadas de secondary agents
  FOR v_inherited_agent_name IN
    SELECT secondary_agent_name
    FROM ai_agent_inheritance_crmecoup
    WHERE org_id = p_org_id
      AND primary_agent_name = p_agent_name
    ORDER BY inheritance_order ASC
  LOOP
    -- Para cada secondary agent, buscar suas tools
    RETURN QUERY
    SELECT
      t.name,
      t.description,
      t.parameters_schema,
      t.category,
      v_inherited_agent_name::TEXT as source_agent
    FROM ai_agent_nodes_crmecoup a
    JOIN ai_tools_crmecoup t ON t.org_id = a.org_id
    WHERE a.org_id = p_org_id
      AND a.agent_name = v_inherited_agent_name
      AND t.is_active = true
      AND (
        -- Se o secondary agent tem array vazio, todas as suas tools
        a.enabled_tools = '{}' OR a.enabled_tools IS NULL
        -- Senão, apenas as habilitadas
        OR t.name = ANY(a.enabled_tools)
      );
  END LOOP;

  RETURN;
END;
$$;

-- =====================================================
-- 4. FUNÇÃO: LISTAR TODOS OS AGENTS DE UMA ORG
-- =====================================================
CREATE OR REPLACE FUNCTION list_agents(p_org_id UUID)
RETURNS TABLE (
  agent_name TEXT,
  agent_type TEXT,
  enabled_tools TEXT[],
  inherits_from TEXT[], -- Lista de secondary agents dos quais herda
  total_tools INTEGER -- Total de tools (próprias + herdadas)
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
      SELECT COUNT(DISTINCT tool_name)::INTEGER
      FROM resolve_agent_tools(p_org_id, a.agent_name, a.enabled_tools)
    ) as total_tools
  FROM ai_agent_nodes_crmecoup a
  LEFT JOIN ai_agent_inheritance_crmecoup i
    ON i.org_id = a.org_id AND i.primary_agent_name = a.agent_name
  WHERE a.org_id = p_org_id
  GROUP BY a.agent_name, a.agent_type, a.enabled_tools, a.created_at
  ORDER BY a.created_at DESC;
END;
$$;

-- =====================================================
-- 5. TRIGGER: ATUALIZAR updated_at
-- =====================================================
CREATE OR REPLACE FUNCTION update_ai_agent_nodes_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trigger_update_ai_agent_nodes_updated_at
  BEFORE UPDATE ON ai_agent_nodes_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION update_ai_agent_nodes_updated_at();

-- =====================================================
-- 6. COMENTÁRIOS
-- =====================================================
COMMENT ON TABLE ai_agent_nodes_crmecoup IS 'Agents AI configurados com identidade e tools habilitadas';
COMMENT ON TABLE ai_agent_inheritance_crmecoup IS 'Relacionamento de herança entre agents (Primary -> Secondary)';
COMMENT ON FUNCTION resolve_agent_tools IS 'Resolve todas as tools disponíveis para um agent, incluindo herança';
COMMENT ON FUNCTION list_agents IS 'Lista todos os agents de uma organização com suas tools e herança';

COMMENT ON COLUMN ai_agent_nodes_crmecoup.agent_name IS 'Nome único do agent (ex: sales_agent, support_agent)';
COMMENT ON COLUMN ai_agent_nodes_crmecoup.agent_type IS 'primary: herda de outros; secondary: prove tools para outros';
COMMENT ON COLUMN ai_agent_nodes_crmecoup.enabled_tools IS 'Array de tool names. Vazio = todas as tools';
COMMENT ON COLUMN ai_agent_inheritance_crmecoup.inheritance_order IS 'Ordem de prioridade. Menor valor = maior prioridade';

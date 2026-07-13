-- =====================================================
-- AI AGENTS CENTRAL TABLE (Uchat-style)
-- Agents criados centralmente no AI Hub e reutilizados no Flow Builder
-- =====================================================

-- =====================================================
-- 1. TABELA CENTRAL DE AGENTS
-- =====================================================
CREATE TABLE IF NOT EXISTS ai_agents_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,

  -- Identity
  agent_name TEXT NOT NULL, -- Nome único interno (ex: "sales_agent")
  display_name TEXT NOT NULL, -- Nome exibido na UI (ex: "Agente de Vendas")
  description TEXT, -- Descrição do que o agent faz
  agent_type TEXT NOT NULL CHECK (agent_type IN ('primary', 'secondary')),

  -- AI Configuration
  system_prompt TEXT NOT NULL, -- Prompt principal do agent
  model TEXT NOT NULL DEFAULT 'gpt-4o-mini', -- Modelo AI a usar
  temperature DECIMAL(3,2) DEFAULT 0.7 CHECK (temperature >= 0 AND temperature <= 2),
  max_tokens INTEGER DEFAULT 1000 CHECK (max_tokens > 0),

  -- Tools & Inheritance
  enabled_tools TEXT[] DEFAULT '{}', -- Tools habilitadas para este agent
  inherits_from TEXT[] DEFAULT '{}', -- Nomes de agents secundários dos quais herda

  -- Advanced Features
  advanced_mode BOOLEAN DEFAULT false, -- Se true, não envia resposta automaticamente
  auto_summarize BOOLEAN DEFAULT false, -- Condensar histórico após N mensagens
  summarize_after_messages INTEGER DEFAULT 10, -- Quantas mensagens antes de sumarizar

  -- Metadata
  is_template BOOLEAN DEFAULT false, -- Se é um template reutilizável
  template_category TEXT, -- Categoria do template (sales, support, technical, etc)
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),

  -- Garantir nome único por organização
  UNIQUE(org_id, agent_name)
);

-- Índices para performance
CREATE INDEX IF NOT EXISTS idx_ai_agents_org_id ON ai_agents_crmecoup(org_id);
CREATE INDEX IF NOT EXISTS idx_ai_agents_agent_name ON ai_agents_crmecoup(agent_name);
CREATE INDEX IF NOT EXISTS idx_ai_agents_agent_type ON ai_agents_crmecoup(agent_type);
CREATE INDEX IF NOT EXISTS idx_ai_agents_is_template ON ai_agents_crmecoup(is_template) WHERE is_template = true;

-- RLS Policies
ALTER TABLE ai_agents_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their org agents"
  ON ai_agents_crmecoup FOR SELECT
  USING (
    org_id IN (
      SELECT org_id FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

CREATE POLICY "Users can manage their org agents"
  ON ai_agents_crmecoup FOR ALL
  USING (
    org_id IN (
      SELECT org_id FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

-- Trigger para updated_at
CREATE TRIGGER update_ai_agents_updated_at
  BEFORE UPDATE ON ai_agents_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- =====================================================
-- 2. FUNÇÃO PARA RESOLVER AGENT COM HERANÇA
-- =====================================================
-- Retorna configuração completa do agent incluindo tools herdadas
CREATE OR REPLACE FUNCTION resolve_agent_config(
  p_org_id UUID,
  p_agent_name TEXT
)
RETURNS TABLE (
  agent_id UUID,
  agent_name TEXT,
  display_name TEXT,
  system_prompt TEXT,
  model TEXT,
  temperature DECIMAL,
  max_tokens INTEGER,
  all_tools TEXT[], -- Tools próprias + herdadas
  inherited_from_agents TEXT[]
)
LANGUAGE plpgsql
AS $$
DECLARE
  v_agent RECORD;
  v_all_tools TEXT[] := '{}';
  v_inherited_tools TEXT[];
  v_secondary_agent TEXT;
BEGIN
  -- Buscar agent principal
  SELECT * INTO v_agent
  FROM ai_agents_crmecoup
  WHERE org_id = p_org_id AND agent_name = p_agent_name;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Agent % not found for org %', p_agent_name, p_org_id;
  END IF;

  -- Adicionar tools próprias
  v_all_tools := v_agent.enabled_tools;

  -- Resolver herança (se for primary)
  IF v_agent.agent_type = 'primary' AND array_length(v_agent.inherits_from, 1) > 0 THEN
    FOREACH v_secondary_agent IN ARRAY v_agent.inherits_from
    LOOP
      -- Buscar tools do agent secundário
      SELECT enabled_tools INTO v_inherited_tools
      FROM ai_agents_crmecoup
      WHERE org_id = p_org_id AND agent_name = v_secondary_agent;

      IF FOUND THEN
        -- Mesclar tools (sem duplicatas)
        v_all_tools := ARRAY(
          SELECT DISTINCT unnest(v_all_tools || v_inherited_tools)
        );
      END IF;
    END LOOP;
  END IF;

  -- Retornar resultado
  RETURN QUERY
  SELECT
    v_agent.id,
    v_agent.agent_name,
    v_agent.display_name,
    v_agent.system_prompt,
    v_agent.model,
    v_agent.temperature,
    v_agent.max_tokens,
    v_all_tools,
    v_agent.inherits_from;
END;
$$;

-- =====================================================
-- 3. COMENTÁRIOS
-- =====================================================
COMMENT ON TABLE ai_agents_crmecoup IS 'Agents AI criados centralmente e reutilizados em múltiplas automações';
COMMENT ON COLUMN ai_agents_crmecoup.agent_name IS 'Nome interno único (snake_case)';
COMMENT ON COLUMN ai_agents_crmecoup.display_name IS 'Nome amigável exibido na UI';
COMMENT ON COLUMN ai_agents_crmecoup.system_prompt IS 'Prompt que define comportamento e personalidade do agent';
COMMENT ON COLUMN ai_agents_crmecoup.inherits_from IS 'Array de agent_names de secondary agents dos quais herda tools';
COMMENT ON COLUMN ai_agents_crmecoup.is_template IS 'Se true, é um template gallery disponível para todas as orgs';
COMMENT ON COLUMN ai_agents_crmecoup.advanced_mode IS 'Se true, resposta vai para variável em vez de enviar automaticamente';

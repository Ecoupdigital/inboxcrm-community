-- =====================================================
-- AI TOOLS INFRASTRUCTURE
-- Suporte para Function Calling / Tool Use
-- =====================================================

-- Tabela para registrar execuções de tools
CREATE TABLE IF NOT EXISTS ai_tool_executions_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  conversation_id UUID,
  tool_name TEXT NOT NULL,
  input_params JSONB NOT NULL,
  output_result JSONB,
  execution_status TEXT NOT NULL CHECK (execution_status IN ('success', 'error', 'pending')),
  error_message TEXT,
  execution_time_ms INTEGER,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  created_by UUID REFERENCES auth.users(id),

  CONSTRAINT fk_org_id FOREIGN KEY (org_id) REFERENCES organizations_crmecoup(id) ON DELETE CASCADE
);

-- Índices para performance
CREATE INDEX idx_tool_executions_org ON ai_tool_executions_crmecoup(org_id);
CREATE INDEX idx_tool_executions_tool_name ON ai_tool_executions_crmecoup(tool_name);
CREATE INDEX idx_tool_executions_status ON ai_tool_executions_crmecoup(execution_status);
CREATE INDEX idx_tool_executions_created ON ai_tool_executions_crmecoup(created_at DESC);
CREATE INDEX idx_tool_executions_conversation ON ai_tool_executions_crmecoup(conversation_id) WHERE conversation_id IS NOT NULL;

-- RLS Policies
ALTER TABLE ai_tool_executions_crmecoup ENABLE ROW LEVEL SECURITY;

-- Policy: Usuários podem ver execuções da sua org
CREATE POLICY "Users can view tool executions from their org"
  ON ai_tool_executions_crmecoup
  FOR SELECT
  USING (
    org_id IN (
      SELECT org_id
      FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

-- Policy: Usuários podem inserir execuções na sua org
CREATE POLICY "Users can insert tool executions in their org"
  ON ai_tool_executions_crmecoup
  FOR INSERT
  WITH CHECK (
    org_id IN (
      SELECT org_id
      FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

-- Adicionar coluna 'enabled_tools' na tabela ai_configurations
ALTER TABLE ai_configurations_crmecoup
ADD COLUMN IF NOT EXISTS enabled_tools JSONB DEFAULT '[]'::jsonb;

COMMENT ON COLUMN ai_configurations_crmecoup.enabled_tools IS 'Lista de tools habilitados para esta configuração AI (e.g., ["get_contact_info", "send_message"])';

-- Adicionar coluna 'tool_config' para configurações avançadas
ALTER TABLE ai_configurations_crmecoup
ADD COLUMN IF NOT EXISTS tool_config JSONB DEFAULT '{}'::jsonb;

COMMENT ON COLUMN ai_configurations_crmecoup.tool_config IS 'Configurações adicionais para tools (e.g., {"max_tool_calls": 5, "auto_execute": true})';

-- Tabela para definições de tools customizados (opcional - para futuro)
CREATE TABLE IF NOT EXISTS ai_custom_tools_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  tool_name TEXT NOT NULL,
  tool_description TEXT NOT NULL,
  parameters_schema JSONB NOT NULL,
  execution_config JSONB NOT NULL, -- Configuração de como executar (HTTP endpoint, SQL query, etc.)
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  created_by UUID REFERENCES auth.users(id),

  UNIQUE(org_id, tool_name)
);

CREATE INDEX idx_custom_tools_org ON ai_custom_tools_crmecoup(org_id);
CREATE INDEX idx_custom_tools_active ON ai_custom_tools_crmecoup(is_active) WHERE is_active = true;

ALTER TABLE ai_custom_tools_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage custom tools in their org"
  ON ai_custom_tools_crmecoup
  FOR ALL
  USING (
    org_id IN (
      SELECT org_id
      FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

-- Comments
COMMENT ON TABLE ai_tool_executions_crmecoup IS 'Registra todas as execuções de tools/funções pelos agentes AI';
COMMENT ON TABLE ai_custom_tools_crmecoup IS 'Tools customizados definidos por cada organização';

-- Trigger para atualizar updated_at
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_ai_custom_tools_updated_at
  BEFORE UPDATE ON ai_custom_tools_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- =====================================================
-- CUSTOM AI TOOLS SYSTEM
-- Migration: 20250128000000_custom_ai_tools.sql
-- Description: Sistema de criação visual de tools customizadas
-- =====================================================

-- =====================================================
-- 1. TABELA: custom_ai_tools_crmecoup
-- =====================================================
CREATE TABLE IF NOT EXISTS custom_ai_tools_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,

  -- Identity
  name TEXT NOT NULL, -- Nome da tool (snake_case) - único por org
  display_name TEXT NOT NULL, -- Nome exibido na UI
  description TEXT,
  category TEXT DEFAULT 'custom' CHECK (category IN ('custom', 'integration', 'data', 'utility')),

  -- Input/Output Schema (JSON Schema format)
  input_schema JSONB NOT NULL DEFAULT '{"type": "object", "properties": {}}',
  output_schema JSONB DEFAULT '{"type": "object"}',

  -- Workflow Visual (steps e conexões)
  steps JSONB NOT NULL DEFAULT '[]', -- Array de steps: [{id, type, config, position}]
  connections JSONB NOT NULL DEFAULT '[]', -- Array de conexões: [{source, target}]

  -- Metadata
  icon TEXT DEFAULT 'Wrench', -- Nome do ícone lucide
  color TEXT DEFAULT '#6366f1', -- Cor hexadecimal
  is_active BOOLEAN DEFAULT true,
  is_system_tool BOOLEAN DEFAULT false, -- Se é tool do sistema (não pode deletar)

  -- Stats
  execution_count INTEGER DEFAULT 0,
  last_executed_at TIMESTAMPTZ,

  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),

  -- Garantir nome único por organização
  UNIQUE(org_id, name)
);

-- Índices para performance
CREATE INDEX idx_custom_ai_tools_org_id ON custom_ai_tools_crmecoup(org_id);
CREATE INDEX idx_custom_ai_tools_name ON custom_ai_tools_crmecoup(name);
CREATE INDEX idx_custom_ai_tools_category ON custom_ai_tools_crmecoup(category);
CREATE INDEX idx_custom_ai_tools_is_active ON custom_ai_tools_crmecoup(is_active) WHERE is_active = true;

-- RLS Policies
ALTER TABLE custom_ai_tools_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their org custom tools"
  ON custom_ai_tools_crmecoup FOR SELECT
  USING (
    org_id IN (
      SELECT org_id FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

CREATE POLICY "Users can manage their org custom tools"
  ON custom_ai_tools_crmecoup FOR ALL
  USING (
    org_id IN (
      SELECT org_id FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

-- Trigger para updated_at
CREATE TRIGGER update_custom_ai_tools_updated_at
  BEFORE UPDATE ON custom_ai_tools_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- =====================================================
-- 2. TABELA: custom_tool_executions_crmecoup
-- =====================================================
CREATE TABLE IF NOT EXISTS custom_tool_executions_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tool_id UUID NOT NULL REFERENCES custom_ai_tools_crmecoup(id) ON DELETE CASCADE,
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,

  -- Execution Data
  input_data JSONB, -- Argumentos recebidos
  output_data JSONB, -- Resultado final
  steps_executed JSONB DEFAULT '[]', -- Log de cada step: [{step_id, status, duration, result}]

  -- Status
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'success', 'failed', 'timeout')),
  error_message TEXT,
  error_details JSONB,

  -- Performance
  duration_ms INTEGER,
  started_at TIMESTAMPTZ DEFAULT now(),
  completed_at TIMESTAMPTZ,

  created_at TIMESTAMPTZ DEFAULT now()
);

-- Índices para performance
CREATE INDEX idx_custom_tool_executions_tool_id ON custom_tool_executions_crmecoup(tool_id);
CREATE INDEX idx_custom_tool_executions_org_id ON custom_tool_executions_crmecoup(org_id);
CREATE INDEX idx_custom_tool_executions_status ON custom_tool_executions_crmecoup(status);
CREATE INDEX idx_custom_tool_executions_created_at ON custom_tool_executions_crmecoup(created_at DESC);

-- RLS Policies
ALTER TABLE custom_tool_executions_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their org custom tool executions"
  ON custom_tool_executions_crmecoup FOR SELECT
  USING (
    org_id IN (
      SELECT org_id FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

CREATE POLICY "System can insert custom tool executions"
  ON custom_tool_executions_crmecoup FOR INSERT
  WITH CHECK (
    org_id IN (
      SELECT org_id FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

-- =====================================================
-- 3. FUNÇÃO: Incrementar contador de execução
-- =====================================================
CREATE OR REPLACE FUNCTION increment_custom_tool_execution(
  p_org_id UUID,
  p_tool_name TEXT
)
RETURNS VOID AS $$
BEGIN
  UPDATE custom_ai_tools_crmecoup
  SET
    execution_count = execution_count + 1,
    last_executed_at = now()
  WHERE org_id = p_org_id AND name = p_tool_name;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- =====================================================
-- 4. COMENTÁRIOS
-- =====================================================
COMMENT ON TABLE custom_ai_tools_crmecoup IS 'Tools customizadas criadas visualmente pelos usuários';
COMMENT ON TABLE custom_tool_executions_crmecoup IS 'Histórico de execuções de custom tools';

COMMENT ON COLUMN custom_ai_tools_crmecoup.name IS 'Nome único da tool (snake_case) usado pela IA';
COMMENT ON COLUMN custom_ai_tools_crmecoup.input_schema IS 'JSON Schema dos parâmetros de entrada';
COMMENT ON COLUMN custom_ai_tools_crmecoup.steps IS 'Array de steps do workflow visual';
COMMENT ON COLUMN custom_ai_tools_crmecoup.connections IS 'Array de conexões entre steps';
COMMENT ON COLUMN custom_tool_executions_crmecoup.steps_executed IS 'Log detalhado de cada step executado';

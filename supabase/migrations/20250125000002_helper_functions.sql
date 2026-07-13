-- =====================================================
-- HELPER FUNCTIONS FOR AI TOOLS
-- Migration: 20250125000002_helper_functions.sql
-- =====================================================

-- Função para incrementar contador de execuções da tool
CREATE OR REPLACE FUNCTION increment_tool_execution(
  p_org_id UUID,
  p_tool_name TEXT
) RETURNS VOID AS $$
BEGIN
  UPDATE ai_tools_crmecoup
  SET
    execution_count = execution_count + 1,
    last_executed_at = now()
  WHERE org_id = p_org_id
    AND name = p_tool_name;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

COMMENT ON FUNCTION increment_tool_execution IS 'Incrementa o contador de execuções de uma tool';

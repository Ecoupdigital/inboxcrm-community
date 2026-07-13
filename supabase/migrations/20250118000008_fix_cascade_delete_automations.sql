-- =====================================================
-- FIX: Adicionar CASCADE em automation_node_executions.node_id
-- =====================================================
-- Problema: Ao deletar uma automação, falha porque automation_node_executions
-- referencia automation_nodes sem ON DELETE CASCADE
-- =====================================================

-- 1. Remover a constraint antiga
ALTER TABLE automation_node_executions_crmecoup
DROP CONSTRAINT IF EXISTS automation_node_executions_crmecoup_node_id_fkey;

-- 2. Adicionar a constraint com ON DELETE CASCADE
ALTER TABLE automation_node_executions_crmecoup
ADD CONSTRAINT automation_node_executions_crmecoup_node_id_fkey
FOREIGN KEY (node_id)
REFERENCES automation_nodes_crmecoup(id)
ON DELETE CASCADE;

-- =====================================================
-- COMENTÁRIOS
-- =====================================================
COMMENT ON CONSTRAINT automation_node_executions_crmecoup_node_id_fkey
ON automation_node_executions_crmecoup IS
'Foreign key para automation_nodes com CASCADE - quando um node é deletado, suas execuções também são removidas';

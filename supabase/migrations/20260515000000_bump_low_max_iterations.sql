-- Fase 44: bump max_tool_iterations em nodes ai_chat antigos
-- Nodes com valor <= 3 ou NULL recebem o novo default = 5.
-- Sem breaking change: nodes com valor >= 4 nao sao alterados.

UPDATE automation_nodes_crmecoup
SET config = jsonb_set(config, '{max_tool_iterations}', '5'::jsonb)
WHERE node_type = 'action'
  AND config->>'agent_name' IS NOT NULL
  AND (
    config->>'max_tool_iterations' IS NULL
    OR (config->>'max_tool_iterations')::int <= 3
  );

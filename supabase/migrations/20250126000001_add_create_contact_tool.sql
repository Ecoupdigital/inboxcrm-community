-- =====================================================
-- ADD create_contact TOOL
-- =====================================================

-- Adicionar ferramenta create_contact para todas as organizações
INSERT INTO ai_tools_crmecoup (
  org_id,
  name,
  description,
  parameters_schema,
  is_system_tool,
  category,
  is_active
)
SELECT
  o.id,
  'create_contact',
  'Cria um novo contato no CRM com nome, telefone e/ou email',
  '{
    "type": "object",
    "properties": {
      "name": {
        "type": "string",
        "description": "Nome completo do contato"
      },
      "phone": {
        "type": "string",
        "description": "Telefone do contato (com código do país, ex: 5511999999999)"
      },
      "email": {
        "type": "string",
        "description": "Email do contato (opcional)"
      },
      "notes": {
        "type": "string",
        "description": "Notas ou observações sobre o contato (opcional)"
      }
    },
    "required": ["name"]
  }'::jsonb,
  true,
  'crm',
  true
FROM organizations_crmecoup o
WHERE NOT EXISTS (
  SELECT 1 FROM ai_tools_crmecoup
  WHERE org_id = o.id AND name = 'create_contact'
);

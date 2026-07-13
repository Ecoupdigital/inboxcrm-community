-- =====================================================
-- UPDATE create_deal TOOL - Add stage_name parameter
-- =====================================================

-- Atualizar o schema da ferramenta create_deal para aceitar stage_name
UPDATE ai_tools_crmecoup
SET parameters_schema = '{
  "type": "object",
  "properties": {
    "contact_id": {
      "type": "string",
      "description": "ID do contato associado (UUID)"
    },
    "title": {
      "type": "string",
      "description": "Título do deal"
    },
    "value": {
      "type": "number",
      "description": "Valor do deal em reais"
    },
    "pipeline_id": {
      "type": "string",
      "description": "ID do pipeline (opcional, usa o padrão se não fornecido)"
    },
    "stage_id": {
      "type": "string",
      "description": "ID do estágio inicial (opcional, use stage_id OU stage_name)"
    },
    "stage_name": {
      "type": "string",
      "description": "Nome do estágio inicial (opcional, use stage_id OU stage_name). Exemplos: negociação, qualificação, proposta"
    },
    "description": {
      "type": "string",
      "description": "Descrição ou notas sobre o deal"
    }
  },
  "required": ["contact_id", "title"]
}'::jsonb,
description = 'Cria um novo deal/negócio no CRM. Pode especificar o estágio inicial por ID (stage_id) ou por nome (stage_name)'
WHERE name = 'create_deal';

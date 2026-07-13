-- =====================================================
-- AI FUNCTION CALLING SYSTEM
-- Migration: 20250125000000_ai_function_calling.sql
-- =====================================================

-- =====================================================
-- 1. TABELA: ai_tools_crmecoup (CRIAR DO ZERO)
-- =====================================================
CREATE TABLE IF NOT EXISTS ai_tools_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  parameters_schema JSONB NOT NULL DEFAULT '{}',
  is_system_tool BOOLEAN DEFAULT false,
  is_active BOOLEAN DEFAULT true,
  category TEXT CHECK (category IN ('crm', 'communication', 'task', 'automation')),
  execution_count INTEGER DEFAULT 0,
  last_executed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),

  -- Garante nomes únicos por organização
  UNIQUE(org_id, name)
);

-- Índices
CREATE INDEX idx_ai_tools_org_id ON ai_tools_crmecoup(org_id);
CREATE INDEX idx_ai_tools_name ON ai_tools_crmecoup(name);
CREATE INDEX idx_ai_tools_category ON ai_tools_crmecoup(category);
CREATE INDEX idx_ai_tools_is_active ON ai_tools_crmecoup(is_active) WHERE is_active = true;

-- RLS
ALTER TABLE ai_tools_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their org tools"
  ON ai_tools_crmecoup FOR SELECT
  USING (
    org_id IN (
      SELECT org_id FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

CREATE POLICY "Admins can manage tools"
  ON ai_tools_crmecoup FOR ALL
  USING (
    org_id IN (
      SELECT m.org_id FROM memberships_crmecoup m
      JOIN user_roles_crmecoup r ON m.role = r.name OR m.custom_role_id = r.id
      WHERE m.user_id = auth.uid()
      AND r.name IN ('Owner', 'Administrator')
    )
  );

-- Trigger updated_at
CREATE TRIGGER update_ai_tools_updated_at
  BEFORE UPDATE ON ai_tools_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- =====================================================
-- 2. TABELA: ai_tool_executions_crmecoup (REMOVER - NÃO É NECESSÁRIA)
-- =====================================================
-- Esta tabela não é necessária, os logs já estão em ai_function_calls_crmecoup

-- =====================================================
-- 3. TABELA: ai_function_calls_crmecoup
-- Registra todas as chamadas de função feitas pela IA
-- =====================================================
CREATE TABLE IF NOT EXISTS ai_function_calls_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  execution_id UUID REFERENCES automation_executions_crmecoup(id) ON DELETE CASCADE,
  node_execution_id UUID REFERENCES automation_node_executions_crmecoup(id) ON DELETE SET NULL,
  tool_id UUID REFERENCES ai_tools_crmecoup(id) ON DELETE SET NULL,
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  function_name TEXT NOT NULL,
  arguments JSONB NOT NULL DEFAULT '{}',
  result JSONB,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'success', 'failed')),
  error_message TEXT,
  error_details JSONB,
  started_at TIMESTAMPTZ DEFAULT now(),
  completed_at TIMESTAMPTZ,
  duration_ms INTEGER,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Índices
CREATE INDEX idx_ai_function_calls_execution_id ON ai_function_calls_crmecoup(execution_id);
CREATE INDEX idx_ai_function_calls_tool_id ON ai_function_calls_crmecoup(tool_id);
CREATE INDEX idx_ai_function_calls_org_id ON ai_function_calls_crmecoup(org_id);
CREATE INDEX idx_ai_function_calls_status ON ai_function_calls_crmecoup(status);
CREATE INDEX idx_ai_function_calls_created_at ON ai_function_calls_crmecoup(created_at DESC);

-- RLS
ALTER TABLE ai_function_calls_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their org function calls"
  ON ai_function_calls_crmecoup FOR SELECT
  USING (
    org_id IN (
      SELECT org_id FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

CREATE POLICY "System can manage function calls"
  ON ai_function_calls_crmecoup FOR ALL
  USING (
    org_id IN (
      SELECT org_id FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

-- =====================================================
-- 4. ATUALIZAR ai_configurations para incluir tools disponíveis
-- =====================================================
ALTER TABLE ai_configurations_crmecoup ADD COLUMN IF NOT EXISTS
  available_tools TEXT[] DEFAULT '{}';

ALTER TABLE ai_configurations_crmecoup ADD COLUMN IF NOT EXISTS
  max_function_calls_per_execution INTEGER DEFAULT 10;

COMMENT ON COLUMN ai_configurations_crmecoup.available_tools IS 'Array de nomes de tools que este config pode usar';
COMMENT ON COLUMN ai_configurations_crmecoup.max_function_calls_per_execution IS 'Limite de tool calls por execução (segurança)';

-- =====================================================
-- 5. INSERIR TOOLS PADRÃO DO SISTEMA
-- =====================================================

-- Função auxiliar para inserir tool se não existir
CREATE OR REPLACE FUNCTION insert_system_tool(
  p_name TEXT,
  p_description TEXT,
  p_parameters_schema JSONB,
  p_category TEXT
) RETURNS VOID AS $$
BEGIN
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
    p_name,
    p_description,
    p_parameters_schema,
    true,
    p_category,
    true
  FROM organizations_crmecoup o
  WHERE NOT EXISTS (
    SELECT 1 FROM ai_tools_crmecoup
    WHERE org_id = o.id AND name = p_name
  );
END;
$$ LANGUAGE plpgsql;

-- =====================================================
-- CRM TOOLS (8 tools)
-- =====================================================

SELECT insert_system_tool(
  'get_contact_info',
  'Busca informações completas de um contato pelo ID, nome, telefone ou email',
  '{
    "type": "object",
    "properties": {
      "contact_id": {"type": "string", "description": "ID do contato (UUID)"},
      "phone": {"type": "string", "description": "Telefone do contato"},
      "email": {"type": "string", "description": "Email do contato"},
      "name": {"type": "string", "description": "Nome do contato"}
    }
  }'::jsonb,
  'crm'
);

SELECT insert_system_tool(
  'update_contact',
  'Atualiza dados de um contato existente',
  '{
    "type": "object",
    "properties": {
      "contact_id": {"type": "string", "description": "ID do contato a atualizar"},
      "updates": {
        "type": "object",
        "description": "Campos a atualizar",
        "properties": {
          "name": {"type": "string"},
          "email": {"type": "string"},
          "phone": {"type": "string"},
          "notes": {"type": "string"}
        }
      }
    },
    "required": ["contact_id", "updates"]
  }'::jsonb,
  'crm'
);

SELECT insert_system_tool(
  'create_deal',
  'Cria um novo deal/negócio no CRM',
  '{
    "type": "object",
    "properties": {
      "contact_id": {"type": "string", "description": "ID do contato associado"},
      "title": {"type": "string", "description": "Título do deal"},
      "value": {"type": "number", "description": "Valor do deal em reais"},
      "pipeline_id": {"type": "string", "description": "ID do pipeline (opcional)"},
      "stage_id": {"type": "string", "description": "ID do estágio inicial (opcional)"},
      "description": {"type": "string", "description": "Descrição do deal"}
    },
    "required": ["contact_id", "title"]
  }'::jsonb,
  'crm'
);

SELECT insert_system_tool(
  'update_deal_stage',
  'Move um deal para outro estágio do pipeline',
  '{
    "type": "object",
    "properties": {
      "deal_id": {"type": "string", "description": "ID do deal"},
      "stage_id": {"type": "string", "description": "ID do novo estágio"},
      "reason": {"type": "string", "description": "Motivo da movimentação (opcional)"}
    },
    "required": ["deal_id", "stage_id"]
  }'::jsonb,
  'crm'
);

SELECT insert_system_tool(
  'get_deal_info',
  'Busca informações completas de um deal',
  '{
    "type": "object",
    "properties": {
      "deal_id": {"type": "string", "description": "ID do deal"}
    },
    "required": ["deal_id"]
  }'::jsonb,
  'crm'
);

SELECT insert_system_tool(
  'add_tag',
  'Adiciona uma tag a um contato',
  '{
    "type": "object",
    "properties": {
      "contact_id": {"type": "string", "description": "ID do contato"},
      "tag_name": {"type": "string", "description": "Nome da tag"}
    },
    "required": ["contact_id", "tag_name"]
  }'::jsonb,
  'crm'
);

SELECT insert_system_tool(
  'remove_tag',
  'Remove uma tag de um contato',
  '{
    "type": "object",
    "properties": {
      "contact_id": {"type": "string", "description": "ID do contato"},
      "tag_name": {"type": "string", "description": "Nome da tag"}
    },
    "required": ["contact_id", "tag_name"]
  }'::jsonb,
  'crm'
);

SELECT insert_system_tool(
  'get_pipeline_stages',
  'Lista todos os estágios de um pipeline',
  '{
    "type": "object",
    "properties": {
      "pipeline_id": {"type": "string", "description": "ID do pipeline (opcional - retorna todos se omitido)"}
    }
  }'::jsonb,
  'crm'
);

-- =====================================================
-- COMMUNICATION TOOLS (3 tools)
-- =====================================================

SELECT insert_system_tool(
  'send_message',
  'Envia uma mensagem para um contato via WhatsApp ou Instagram',
  '{
    "type": "object",
    "properties": {
      "contact_id": {"type": "string", "description": "ID do contato"},
      "body": {"type": "string", "description": "Texto da mensagem"},
      "channel_type": {"type": "string", "enum": ["whatsapp", "instagram"], "description": "Canal de envio"},
      "media_url": {"type": "string", "description": "URL da mídia (opcional)"}
    },
    "required": ["contact_id", "body"]
  }'::jsonb,
  'communication'
);

SELECT insert_system_tool(
  'schedule_message',
  'Agenda uma mensagem para ser enviada no futuro',
  '{
    "type": "object",
    "properties": {
      "contact_id": {"type": "string", "description": "ID do contato"},
      "body": {"type": "string", "description": "Texto da mensagem"},
      "scheduled_for": {"type": "string", "format": "date-time", "description": "Data/hora para envio"}
    },
    "required": ["contact_id", "body", "scheduled_for"]
  }'::jsonb,
  'communication'
);

SELECT insert_system_tool(
  'send_template',
  'Envia um template de mensagem pré-configurado',
  '{
    "type": "object",
    "properties": {
      "contact_id": {"type": "string", "description": "ID do contato"},
      "template_name": {"type": "string", "description": "Nome do template"},
      "variables": {"type": "object", "description": "Variáveis do template"}
    },
    "required": ["contact_id", "template_name"]
  }'::jsonb,
  'communication'
);

-- =====================================================
-- TASK & CALENDAR TOOLS (5 tools)
-- =====================================================

SELECT insert_system_tool(
  'create_task',
  'Cria uma tarefa para um usuário ou para o próprio contato',
  '{
    "type": "object",
    "properties": {
      "title": {"type": "string", "description": "Título da tarefa"},
      "description": {"type": "string", "description": "Descrição detalhada"},
      "due_date": {"type": "string", "format": "date-time", "description": "Data de vencimento"},
      "assigned_to": {"type": "string", "description": "ID do usuário responsável (opcional)"},
      "contact_id": {"type": "string", "description": "ID do contato relacionado"},
      "priority": {"type": "string", "enum": ["low", "medium", "high"], "description": "Prioridade"}
    },
    "required": ["title", "contact_id"]
  }'::jsonb,
  'task'
);

SELECT insert_system_tool(
  'list_tasks',
  'Lista tarefas pendentes de um contato ou usuário',
  '{
    "type": "object",
    "properties": {
      "contact_id": {"type": "string", "description": "ID do contato (opcional)"},
      "assigned_to": {"type": "string", "description": "ID do usuário (opcional)"},
      "status": {"type": "string", "enum": ["pending", "completed"], "description": "Filtrar por status"}
    }
  }'::jsonb,
  'task'
);

SELECT insert_system_tool(
  'check_availability',
  'Verifica disponibilidade na agenda para agendamentos',
  '{
    "type": "object",
    "properties": {
      "date": {"type": "string", "format": "date", "description": "Data desejada (YYYY-MM-DD)"},
      "duration_minutes": {"type": "integer", "description": "Duração desejada em minutos", "default": 30},
      "user_id": {"type": "string", "description": "ID do usuário (opcional)"}
    },
    "required": ["date"]
  }'::jsonb,
  'task'
);

SELECT insert_system_tool(
  'schedule_meeting',
  'Agenda uma reunião ou compromisso',
  '{
    "type": "object",
    "properties": {
      "contact_id": {"type": "string", "description": "ID do contato"},
      "title": {"type": "string", "description": "Título do compromisso"},
      "date": {"type": "string", "format": "date-time", "description": "Data/hora do compromisso"},
      "duration_minutes": {"type": "integer", "description": "Duração em minutos"},
      "description": {"type": "string", "description": "Descrição ou notas"}
    },
    "required": ["contact_id", "title", "date"]
  }'::jsonb,
  'task'
);

SELECT insert_system_tool(
  'cancel_meeting',
  'Cancela uma reunião agendada',
  '{
    "type": "object",
    "properties": {
      "meeting_id": {"type": "string", "description": "ID da reunião"},
      "reason": {"type": "string", "description": "Motivo do cancelamento"}
    },
    "required": ["meeting_id"]
  }'::jsonb,
  'task'
);

-- =====================================================
-- AUTOMATION TOOLS (3 tools)
-- =====================================================

SELECT insert_system_tool(
  'trigger_automation',
  'Dispara uma automação específica',
  '{
    "type": "object",
    "properties": {
      "automation_id": {"type": "string", "description": "ID da automação"},
      "trigger_data": {"type": "object", "description": "Dados de contexto para a automação"}
    },
    "required": ["automation_id"]
  }'::jsonb,
  'automation'
);

SELECT insert_system_tool(
  'search_knowledge_base',
  'Busca informações na base de conhecimento',
  '{
    "type": "object",
    "properties": {
      "query": {"type": "string", "description": "Pergunta ou termo de busca"},
      "max_results": {"type": "integer", "description": "Número máximo de resultados", "default": 5}
    },
    "required": ["query"]
  }'::jsonb,
  'automation'
);

SELECT insert_system_tool(
  'log_interaction',
  'Registra uma interação importante com o contato',
  '{
    "type": "object",
    "properties": {
      "contact_id": {"type": "string", "description": "ID do contato"},
      "interaction_type": {"type": "string", "enum": ["call", "meeting", "note"], "description": "Tipo de interação"},
      "notes": {"type": "string", "description": "Notas sobre a interação"},
      "metadata": {"type": "object", "description": "Dados adicionais"}
    },
    "required": ["contact_id", "interaction_type", "notes"]
  }'::jsonb,
  'automation'
);

-- Remover função auxiliar
DROP FUNCTION IF EXISTS insert_system_tool(TEXT, TEXT, JSONB, TEXT);

-- =====================================================
-- 6. COMENTÁRIOS
-- =====================================================
COMMENT ON TABLE ai_tools_crmecoup IS 'Ferramentas/funções que a IA pode executar';
COMMENT ON TABLE ai_function_calls_crmecoup IS 'Registra todas as chamadas de função executadas pela IA';
COMMENT ON COLUMN ai_function_calls_crmecoup.status IS 'Status: pending (aguardando), success (executada com sucesso), failed (falhou)';
COMMENT ON COLUMN ai_function_calls_crmecoup.duration_ms IS 'Tempo de execução em milissegundos';

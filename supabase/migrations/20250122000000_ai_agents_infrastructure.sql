-- =====================================================
-- AI AGENTS INFRASTRUCTURE
-- Migration: 20250122000000_ai_agents_infrastructure.sql
-- Description: Criação das tabelas para sistema de AI Agents
-- =====================================================

-- =====================================================
-- 1. TABELA: ai_configurations_crmecoup
-- Configurações de AI por organização
-- =====================================================
CREATE TABLE IF NOT EXISTS ai_configurations_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('openai', 'claude', 'gemini')),
  api_key_encrypted TEXT NOT NULL, -- Será criptografada no backend
  model_name TEXT NOT NULL,
  default_temperature DECIMAL(3,2) DEFAULT 0.7 CHECK (default_temperature >= 0 AND default_temperature <= 2),
  default_max_tokens INTEGER DEFAULT 1000 CHECK (default_max_tokens > 0),
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),

  -- Garante apenas uma configuração ativa por provider por organização
  UNIQUE(org_id, provider)
);

-- Índices para performance
CREATE INDEX idx_ai_configurations_org_id ON ai_configurations_crmecoup(org_id);
CREATE INDEX idx_ai_configurations_provider ON ai_configurations_crmecoup(provider);
CREATE INDEX idx_ai_configurations_active ON ai_configurations_crmecoup(is_active) WHERE is_active = true;

-- RLS Policies
ALTER TABLE ai_configurations_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their org AI configurations"
  ON ai_configurations_crmecoup FOR SELECT
  USING (
    org_id IN (
      SELECT org_id FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

CREATE POLICY "Admins can manage AI configurations"
  ON ai_configurations_crmecoup FOR ALL
  USING (
    org_id IN (
      SELECT m.org_id FROM memberships_crmecoup m
      JOIN user_roles_crmecoup r ON m.role = r.name OR m.custom_role_id = r.id
      WHERE m.user_id = auth.uid()
      AND r.name IN ('Owner', 'Administrator')
    )
  );

-- =====================================================
-- 2. TABELA: knowledge_base_crmecoup
-- Base de conhecimento para embeddings
-- =====================================================
CREATE TABLE IF NOT EXISTS knowledge_base_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  embedding vector(1536), -- OpenAI embeddings dimension
  metadata_json JSONB DEFAULT '{}',
  source_type TEXT NOT NULL CHECK (source_type IN ('manual', 'file', 'url')),
  source_reference TEXT, -- URL ou nome do arquivo original
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Índices para performance e busca vetorial
CREATE INDEX idx_knowledge_base_org_id ON knowledge_base_crmecoup(org_id);
CREATE INDEX idx_knowledge_base_source_type ON knowledge_base_crmecoup(source_type);
CREATE INDEX idx_knowledge_base_embedding ON knowledge_base_crmecoup USING ivfflat (embedding vector_cosine_ops);

-- RLS Policies
ALTER TABLE knowledge_base_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their org knowledge base"
  ON knowledge_base_crmecoup FOR SELECT
  USING (
    org_id IN (
      SELECT org_id FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

CREATE POLICY "Users with permissions can manage knowledge base"
  ON knowledge_base_crmecoup FOR ALL
  USING (
    org_id IN (
      SELECT m.org_id FROM memberships_crmecoup m
      JOIN user_roles_crmecoup r ON m.role = r.name OR m.custom_role_id = r.id
      WHERE m.user_id = auth.uid()
      AND r.name IN ('Owner', 'Administrator')
    )
  );

-- =====================================================
-- 3. TABELA: ai_conversation_history_crmecoup
-- Histórico de conversas AI para manter contexto
-- =====================================================
CREATE TABLE IF NOT EXISTS ai_conversation_history_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID REFERENCES conversations_crmecoup(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES contacts_crmecoup(id) ON DELETE CASCADE,
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  messages_json JSONB NOT NULL DEFAULT '[]', -- Array de {role: 'user'|'assistant'|'system', content: string}
  token_count INTEGER DEFAULT 0,
  cost_usd DECIMAL(10,6) DEFAULT 0.00,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),

  -- Garante que conversation_id ou contact_id existe
  CONSTRAINT check_conversation_or_contact CHECK (
    conversation_id IS NOT NULL OR contact_id IS NOT NULL
  )
);

-- Índices para performance
CREATE INDEX idx_ai_conversation_history_conversation_id ON ai_conversation_history_crmecoup(conversation_id);
CREATE INDEX idx_ai_conversation_history_contact_id ON ai_conversation_history_crmecoup(contact_id);
CREATE INDEX idx_ai_conversation_history_org_id ON ai_conversation_history_crmecoup(org_id);

-- RLS Policies
ALTER TABLE ai_conversation_history_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their org AI conversation history"
  ON ai_conversation_history_crmecoup FOR SELECT
  USING (
    org_id IN (
      SELECT org_id FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

CREATE POLICY "System can manage AI conversation history"
  ON ai_conversation_history_crmecoup FOR ALL
  USING (
    org_id IN (
      SELECT org_id FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

-- =====================================================
-- 4. TABELA: ai_execution_logs_crmecoup
-- Logs de execução de AI para debugging e análise
-- =====================================================
CREATE TABLE IF NOT EXISTS ai_execution_logs_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  automation_execution_id UUID REFERENCES automation_executions_crmecoup(id) ON DELETE CASCADE,
  node_id TEXT, -- ID do nó que executou a AI
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('openai', 'claude', 'gemini')),
  model TEXT NOT NULL,
  prompt TEXT NOT NULL,
  response TEXT,
  tokens_used INTEGER DEFAULT 0,
  latency_ms INTEGER, -- Tempo de resposta em milissegundos
  cost_usd DECIMAL(10,6) DEFAULT 0.00,
  error_message TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Índices para performance
CREATE INDEX idx_ai_execution_logs_automation_execution_id ON ai_execution_logs_crmecoup(automation_execution_id);
CREATE INDEX idx_ai_execution_logs_org_id ON ai_execution_logs_crmecoup(org_id);
CREATE INDEX idx_ai_execution_logs_provider ON ai_execution_logs_crmecoup(provider);
CREATE INDEX idx_ai_execution_logs_created_at ON ai_execution_logs_crmecoup(created_at DESC);

-- RLS Policies
ALTER TABLE ai_execution_logs_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their org AI execution logs"
  ON ai_execution_logs_crmecoup FOR SELECT
  USING (
    org_id IN (
      SELECT org_id FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

CREATE POLICY "System can insert AI execution logs"
  ON ai_execution_logs_crmecoup FOR INSERT
  WITH CHECK (
    org_id IN (
      SELECT org_id FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

-- =====================================================
-- 5. FUNÇÕES AUXILIARES
-- =====================================================

-- Função para atualizar updated_at automaticamente
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Triggers para atualizar updated_at
CREATE TRIGGER update_ai_configurations_updated_at
  BEFORE UPDATE ON ai_configurations_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_knowledge_base_updated_at
  BEFORE UPDATE ON knowledge_base_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_ai_conversation_history_updated_at
  BEFORE UPDATE ON ai_conversation_history_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- =====================================================
-- 6. FUNÇÃO: Busca semântica na base de conhecimento
-- =====================================================
CREATE OR REPLACE FUNCTION search_knowledge_base(
  query_embedding vector(1536),
  match_threshold float DEFAULT 0.7,
  match_count int DEFAULT 5,
  filter_org_id uuid DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  title text,
  content text,
  similarity float,
  metadata_json jsonb
)
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN QUERY
  SELECT
    kb.id,
    kb.title,
    kb.content,
    1 - (kb.embedding <=> query_embedding) as similarity,
    kb.metadata_json
  FROM knowledge_base_crmecoup kb
  WHERE
    (filter_org_id IS NULL OR kb.org_id = filter_org_id)
    AND 1 - (kb.embedding <=> query_embedding) > match_threshold
  ORDER BY kb.embedding <=> query_embedding
  LIMIT match_count;
END;
$$;

-- =====================================================
-- 7. COMENTÁRIOS NAS TABELAS
-- =====================================================
COMMENT ON TABLE ai_configurations_crmecoup IS 'Configurações de provedores de AI (OpenAI, Claude, Gemini) por organização';
COMMENT ON TABLE knowledge_base_crmecoup IS 'Base de conhecimento com embeddings para busca semântica';
COMMENT ON TABLE ai_conversation_history_crmecoup IS 'Histórico de conversas AI para manter contexto entre interações';
COMMENT ON TABLE ai_execution_logs_crmecoup IS 'Logs de execuções de AI para debugging e análise de custos';

COMMENT ON COLUMN ai_configurations_crmecoup.api_key_encrypted IS 'API key criptografada - nunca expor no frontend';
COMMENT ON COLUMN ai_configurations_crmecoup.default_temperature IS 'Temperatura padrão (0-2) - controla aleatoriedade das respostas';
COMMENT ON COLUMN knowledge_base_crmecoup.embedding IS 'Vetor de embedding (1536 dimensões para OpenAI ada-002)';
COMMENT ON COLUMN ai_conversation_history_crmecoup.messages_json IS 'Array de mensagens no formato [{role, content}]';
COMMENT ON COLUMN ai_execution_logs_crmecoup.latency_ms IS 'Tempo de resposta da API em milissegundos';

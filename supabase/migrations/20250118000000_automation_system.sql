-- =====================================================
-- SISTEMA DE AUTOMAÇÕES VISUAL (DRAG & DROP)
-- Criado em: 2025-01-18
-- Descrição: Sistema completo de automações com workflow visual
-- =====================================================

-- =====================================================
-- 1. TABELA PRINCIPAL DE AUTOMAÇÕES
-- =====================================================
CREATE TABLE IF NOT EXISTS automations_crmecoup (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  is_active BOOLEAN DEFAULT false,
  trigger_type TEXT NOT NULL, -- 'new_message', 'deal_stage_change', 'new_contact', 'tag_added', 'scheduled', 'webhook', 'campaign_started'
  trigger_config JSONB DEFAULT '{}', -- Configuração específica do gatilho
  canvas_data JSONB DEFAULT '{"zoom": 1, "position": [0, 0]}', -- Posição e zoom do canvas
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  last_run_at TIMESTAMPTZ,
  execution_count INTEGER DEFAULT 0,
  success_count INTEGER DEFAULT 0,
  failure_count INTEGER DEFAULT 0
);

-- Índices para performance
CREATE INDEX idx_automations_org_id ON automations_crmecoup(org_id);
CREATE INDEX idx_automations_trigger_type ON automations_crmecoup(trigger_type);
CREATE INDEX idx_automations_is_active ON automations_crmecoup(is_active);
CREATE INDEX idx_automations_org_active ON automations_crmecoup(org_id, is_active) WHERE is_active = true;

-- Comentários
COMMENT ON TABLE automations_crmecoup IS 'Tabela principal de automações com workflow visual';
COMMENT ON COLUMN automations_crmecoup.trigger_type IS 'Tipo de gatilho que inicia a automação';
COMMENT ON COLUMN automations_crmecoup.trigger_config IS 'Configuração JSON específica do trigger (ex: channel_id, keywords, etc)';
COMMENT ON COLUMN automations_crmecoup.canvas_data IS 'Dados visuais do canvas (zoom, posição)';

-- =====================================================
-- 2. TABELA DE NÓS (STEPS) DA AUTOMAÇÃO
-- =====================================================
CREATE TABLE IF NOT EXISTS automation_nodes_crmecoup (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  automation_id UUID NOT NULL REFERENCES automations_crmecoup(id) ON DELETE CASCADE,
  node_type TEXT NOT NULL, -- 'trigger', 'condition', 'action', 'delay', 'utility'
  node_subtype TEXT NOT NULL, -- Ex: 'send_message', 'create_deal', 'if_else', 'wait_time', etc.
  label TEXT, -- Label customizado do nó
  config JSONB NOT NULL DEFAULT '{}', -- Configuração específica do nó
  position_x REAL DEFAULT 0, -- Posição X no canvas
  position_y REAL DEFAULT 0, -- Posição Y no canvas
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Índices
CREATE INDEX idx_automation_nodes_automation_id ON automation_nodes_crmecoup(automation_id);
CREATE INDEX idx_automation_nodes_type ON automation_nodes_crmecoup(node_type, node_subtype);

-- Comentários
COMMENT ON TABLE automation_nodes_crmecoup IS 'Nós (steps) individuais de cada automação';
COMMENT ON COLUMN automation_nodes_crmecoup.node_type IS 'Categoria do nó: trigger, condition, action, delay, utility';
COMMENT ON COLUMN automation_nodes_crmecoup.node_subtype IS 'Tipo específico dentro da categoria';
COMMENT ON COLUMN automation_nodes_crmecoup.config IS 'Configuração JSON do nó (template, delays, condições, etc)';

-- =====================================================
-- 3. TABELA DE CONEXÕES ENTRE NÓS (EDGES)
-- =====================================================
CREATE TABLE IF NOT EXISTS automation_edges_crmecoup (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  automation_id UUID NOT NULL REFERENCES automations_crmecoup(id) ON DELETE CASCADE,
  source_node_id UUID NOT NULL REFERENCES automation_nodes_crmecoup(id) ON DELETE CASCADE,
  target_node_id UUID NOT NULL REFERENCES automation_nodes_crmecoup(id) ON DELETE CASCADE,
  source_handle TEXT DEFAULT 'default', -- Handle de saída (ex: 'true', 'false', 'default')
  target_handle TEXT DEFAULT 'default', -- Handle de entrada
  condition_type TEXT, -- 'default', 'if_true', 'if_false', 'branch_1', 'branch_2', etc.
  label TEXT, -- Label da conexão (ex: "Se SIM", "Se NÃO")
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Índices
CREATE INDEX idx_automation_edges_automation_id ON automation_edges_crmecoup(automation_id);
CREATE INDEX idx_automation_edges_source ON automation_edges_crmecoup(source_node_id);
CREATE INDEX idx_automation_edges_target ON automation_edges_crmecoup(target_node_id);

-- Comentários
COMMENT ON TABLE automation_edges_crmecoup IS 'Conexões (edges) entre nós no workflow';
COMMENT ON COLUMN automation_edges_crmecoup.condition_type IS 'Tipo de condição para a conexão (usado em branches)';

-- =====================================================
-- 4. TABELA DE EXECUÇÕES (LOG/HISTÓRICO)
-- =====================================================
CREATE TABLE IF NOT EXISTS automation_executions_crmecoup (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  automation_id UUID NOT NULL REFERENCES automations_crmecoup(id) ON DELETE CASCADE,
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  trigger_data JSONB, -- Dados que dispararam a automação
  context_data JSONB, -- Contexto completo (contact, message, deal, etc)
  status TEXT DEFAULT 'running', -- 'running', 'completed', 'failed', 'paused', 'cancelled'
  started_at TIMESTAMPTZ DEFAULT now(),
  completed_at TIMESTAMPTZ,
  error_message TEXT,
  execution_log JSONB DEFAULT '[]', -- Array de logs de cada step
  total_nodes INTEGER DEFAULT 0,
  completed_nodes INTEGER DEFAULT 0,
  failed_nodes INTEGER DEFAULT 0,
  skipped_nodes INTEGER DEFAULT 0
);

-- Índices
CREATE INDEX idx_automation_executions_automation_id ON automation_executions_crmecoup(automation_id);
CREATE INDEX idx_automation_executions_org_id ON automation_executions_crmecoup(org_id);
CREATE INDEX idx_automation_executions_status ON automation_executions_crmecoup(status);
CREATE INDEX idx_automation_executions_started_at ON automation_executions_crmecoup(started_at DESC);

-- Comentários
COMMENT ON TABLE automation_executions_crmecoup IS 'Histórico de execuções de automações';
COMMENT ON COLUMN automation_executions_crmecoup.trigger_data IS 'Dados do evento que disparou a automação';
COMMENT ON COLUMN automation_executions_crmecoup.context_data IS 'Contexto completo da execução com todos os dados relevantes';
COMMENT ON COLUMN automation_executions_crmecoup.execution_log IS 'Array com log detalhado de cada nó executado';

-- =====================================================
-- 5. TABELA DE EXECUÇÕES DE NÓS INDIVIDUAIS
-- =====================================================
CREATE TABLE IF NOT EXISTS automation_node_executions_crmecoup (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  execution_id UUID NOT NULL REFERENCES automation_executions_crmecoup(id) ON DELETE CASCADE,
  node_id UUID NOT NULL REFERENCES automation_nodes_crmecoup(id),
  status TEXT DEFAULT 'pending', -- 'pending', 'running', 'completed', 'failed', 'skipped'
  input_data JSONB, -- Dados de entrada do nó
  output_data JSONB, -- Dados de saída do nó
  error_message TEXT,
  error_details JSONB, -- Detalhes do erro (stack trace, etc)
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  duration_ms INTEGER -- Duração em milissegundos
);

-- Índices
CREATE INDEX idx_automation_node_executions_execution_id ON automation_node_executions_crmecoup(execution_id);
CREATE INDEX idx_automation_node_executions_node_id ON automation_node_executions_crmecoup(node_id);
CREATE INDEX idx_automation_node_executions_status ON automation_node_executions_crmecoup(status);

-- Comentários
COMMENT ON TABLE automation_node_executions_crmecoup IS 'Execuções individuais de cada nó';
COMMENT ON COLUMN automation_node_executions_crmecoup.duration_ms IS 'Duração da execução do nó em milissegundos';

-- =====================================================
-- 6. TABELA DE TEMPLATES DE AUTOMAÇÃO (OPCIONAL)
-- =====================================================
CREATE TABLE IF NOT EXISTS automation_templates_crmecoup (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  description TEXT,
  category TEXT, -- 'sales', 'support', 'marketing', 'operations'
  icon TEXT, -- Nome do ícone Lucide
  template_data JSONB NOT NULL, -- Estrutura completa da automação (nodes + edges)
  is_public BOOLEAN DEFAULT true,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ DEFAULT now(),
  usage_count INTEGER DEFAULT 0
);

-- Índices
CREATE INDEX idx_automation_templates_category ON automation_templates_crmecoup(category);
CREATE INDEX idx_automation_templates_public ON automation_templates_crmecoup(is_public) WHERE is_public = true;

-- Comentários
COMMENT ON TABLE automation_templates_crmecoup IS 'Templates pré-configurados de automações para uso rápido';

-- =====================================================
-- 7. ROW LEVEL SECURITY (RLS)
-- =====================================================

-- Habilitar RLS
ALTER TABLE automations_crmecoup ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_nodes_crmecoup ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_edges_crmecoup ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_executions_crmecoup ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_node_executions_crmecoup ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_templates_crmecoup ENABLE ROW LEVEL SECURITY;

-- Policies para automations_crmecoup
CREATE POLICY "Users can view automations from their org"
  ON automations_crmecoup FOR SELECT
  USING (public.user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY "Users can create automations in their org"
  ON automations_crmecoup FOR INSERT
  WITH CHECK (public.user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY "Users can update automations in their org"
  ON automations_crmecoup FOR UPDATE
  USING (public.user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY "Users can delete automations in their org"
  ON automations_crmecoup FOR DELETE
  USING (public.user_has_org_access_crmecoup(auth.uid(), org_id));

-- Policies para automation_nodes_crmecoup (via automation)
CREATE POLICY "Users can view nodes from automations in their org"
  ON automation_nodes_crmecoup FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM automations_crmecoup a
      WHERE a.id = automation_nodes_crmecoup.automation_id
      AND public.user_has_org_access_crmecoup(auth.uid(), a.org_id)
    )
  );

CREATE POLICY "Users can create nodes in automations from their org"
  ON automation_nodes_crmecoup FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM automations_crmecoup a
      WHERE a.id = automation_nodes_crmecoup.automation_id
      AND public.user_has_org_access_crmecoup(auth.uid(), a.org_id)
    )
  );

CREATE POLICY "Users can update nodes in automations from their org"
  ON automation_nodes_crmecoup FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM automations_crmecoup a
      WHERE a.id = automation_nodes_crmecoup.automation_id
      AND public.user_has_org_access_crmecoup(auth.uid(), a.org_id)
    )
  );

CREATE POLICY "Users can delete nodes in automations from their org"
  ON automation_nodes_crmecoup FOR DELETE
  USING (
    EXISTS (
      SELECT 1 FROM automations_crmecoup a
      WHERE a.id = automation_nodes_crmecoup.automation_id
      AND public.user_has_org_access_crmecoup(auth.uid(), a.org_id)
    )
  );

-- Policies para automation_edges_crmecoup (via automation)
CREATE POLICY "Users can view edges from automations in their org"
  ON automation_edges_crmecoup FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM automations_crmecoup a
      WHERE a.id = automation_edges_crmecoup.automation_id
      AND public.user_has_org_access_crmecoup(auth.uid(), a.org_id)
    )
  );

CREATE POLICY "Users can create edges in automations from their org"
  ON automation_edges_crmecoup FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM automations_crmecoup a
      WHERE a.id = automation_edges_crmecoup.automation_id
      AND public.user_has_org_access_crmecoup(auth.uid(), a.org_id)
    )
  );

CREATE POLICY "Users can update edges in automations from their org"
  ON automation_edges_crmecoup FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM automations_crmecoup a
      WHERE a.id = automation_edges_crmecoup.automation_id
      AND public.user_has_org_access_crmecoup(auth.uid(), a.org_id)
    )
  );

CREATE POLICY "Users can delete edges in automations from their org"
  ON automation_edges_crmecoup FOR DELETE
  USING (
    EXISTS (
      SELECT 1 FROM automations_crmecoup a
      WHERE a.id = automation_edges_crmecoup.automation_id
      AND public.user_has_org_access_crmecoup(auth.uid(), a.org_id)
    )
  );

-- Policies para automation_executions_crmecoup
CREATE POLICY "Users can view executions from their org"
  ON automation_executions_crmecoup FOR SELECT
  USING (public.user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY "Service role can manage all executions"
  ON automation_executions_crmecoup FOR ALL
  USING (auth.jwt() ->> 'role' = 'service_role');

-- Policies para automation_node_executions_crmecoup
CREATE POLICY "Users can view node executions from their org"
  ON automation_node_executions_crmecoup FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM automation_executions_crmecoup e
      WHERE e.id = automation_node_executions_crmecoup.execution_id
      AND public.user_has_org_access_crmecoup(auth.uid(), e.org_id)
    )
  );

CREATE POLICY "Service role can manage all node executions"
  ON automation_node_executions_crmecoup FOR ALL
  USING (auth.jwt() ->> 'role' = 'service_role');

-- Policies para automation_templates_crmecoup
CREATE POLICY "Everyone can view public templates"
  ON automation_templates_crmecoup FOR SELECT
  USING (is_public = true OR created_by = auth.uid());

CREATE POLICY "Users can create their own templates"
  ON automation_templates_crmecoup FOR INSERT
  WITH CHECK (created_by = auth.uid());

CREATE POLICY "Users can update their own templates"
  ON automation_templates_crmecoup FOR UPDATE
  USING (created_by = auth.uid());

CREATE POLICY "Users can delete their own templates"
  ON automation_templates_crmecoup FOR DELETE
  USING (created_by = auth.uid());

-- =====================================================
-- 8. TRIGGERS PARA UPDATED_AT
-- =====================================================

CREATE TRIGGER update_automations_updated_at
  BEFORE UPDATE ON automations_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column_crmecoup();

CREATE TRIGGER update_automation_nodes_updated_at
  BEFORE UPDATE ON automation_nodes_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column_crmecoup();

-- =====================================================
-- 9. FUNÇÕES AUXILIARES
-- =====================================================

-- Função para buscar automação completa (com nós e edges)
CREATE OR REPLACE FUNCTION get_automation_full_data(p_automation_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_result JSONB;
BEGIN
  SELECT jsonb_build_object(
    'automation', row_to_json(a.*),
    'nodes', (
      SELECT jsonb_agg(row_to_json(n.*))
      FROM automation_nodes_crmecoup n
      WHERE n.automation_id = p_automation_id
    ),
    'edges', (
      SELECT jsonb_agg(row_to_json(e.*))
      FROM automation_edges_crmecoup e
      WHERE e.automation_id = p_automation_id
    )
  ) INTO v_result
  FROM automations_crmecoup a
  WHERE a.id = p_automation_id;

  RETURN v_result;
END;
$$;

-- Função para clonar automação
CREATE OR REPLACE FUNCTION clone_automation(p_automation_id UUID, p_new_name TEXT DEFAULT NULL)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_new_automation_id UUID;
  v_original_name TEXT;
  v_node_mapping JSONB := '{}';
  v_old_node_id UUID;
  v_new_node_id UUID;
BEGIN
  -- Buscar nome original
  SELECT name INTO v_original_name FROM automations_crmecoup WHERE id = p_automation_id;

  -- Criar nova automação (cópia)
  INSERT INTO automations_crmecoup (
    org_id, name, description, is_active, trigger_type, trigger_config, canvas_data, created_by
  )
  SELECT
    org_id,
    COALESCE(p_new_name, v_original_name || ' (Cópia)'),
    description,
    false, -- Sempre inativa ao clonar
    trigger_type,
    trigger_config,
    canvas_data,
    auth.uid()
  FROM automations_crmecoup
  WHERE id = p_automation_id
  RETURNING id INTO v_new_automation_id;

  -- Clonar nós e criar mapeamento
  FOR v_old_node_id IN
    SELECT id FROM automation_nodes_crmecoup WHERE automation_id = p_automation_id
  LOOP
    INSERT INTO automation_nodes_crmecoup (
      automation_id, node_type, node_subtype, label, config, position_x, position_y
    )
    SELECT
      v_new_automation_id, node_type, node_subtype, label, config, position_x + 50, position_y + 50
    FROM automation_nodes_crmecoup
    WHERE id = v_old_node_id
    RETURNING id INTO v_new_node_id;

    -- Adicionar ao mapeamento
    v_node_mapping := v_node_mapping || jsonb_build_object(v_old_node_id::text, v_new_node_id);
  END LOOP;

  -- Clonar edges com IDs mapeados
  INSERT INTO automation_edges_crmecoup (
    automation_id, source_node_id, target_node_id, source_handle, target_handle, condition_type, label
  )
  SELECT
    v_new_automation_id,
    (v_node_mapping->>source_node_id::text)::UUID,
    (v_node_mapping->>target_node_id::text)::UUID,
    source_handle,
    target_handle,
    condition_type,
    label
  FROM automation_edges_crmecoup
  WHERE automation_id = p_automation_id;

  RETURN v_new_automation_id;
END;
$$;

-- Função para listar automações ativas por trigger type
CREATE OR REPLACE FUNCTION get_active_automations_by_trigger(p_org_id UUID, p_trigger_type TEXT)
RETURNS TABLE (
  automation_id UUID,
  automation_name TEXT,
  trigger_config JSONB
)
LANGUAGE sql
STABLE
AS $$
  SELECT id, name, trigger_config
  FROM automations_crmecoup
  WHERE org_id = p_org_id
  AND trigger_type = p_trigger_type
  AND is_active = true
  ORDER BY created_at DESC;
$$;

-- Função para atualizar contadores de execução
CREATE OR REPLACE FUNCTION update_automation_execution_stats(
  p_automation_id UUID,
  p_success BOOLEAN
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
  IF p_success THEN
    UPDATE automations_crmecoup
    SET
      execution_count = execution_count + 1,
      success_count = success_count + 1,
      last_run_at = now()
    WHERE id = p_automation_id;
  ELSE
    UPDATE automations_crmecoup
    SET
      execution_count = execution_count + 1,
      failure_count = failure_count + 1,
      last_run_at = now()
    WHERE id = p_automation_id;
  END IF;
END;
$$;

-- =====================================================
-- 10. TEMPLATES PRÉ-CONFIGURADOS
-- =====================================================

-- Template: Auto-resposta fora do horário
INSERT INTO automation_templates_crmecoup (name, description, category, icon, template_data) VALUES (
  'Auto-resposta fora do horário',
  'Responde automaticamente quando recebe mensagem fora do horário comercial',
  'support',
  'Clock',
  '{
    "trigger": {
      "type": "new_message",
      "config": {}
    },
    "nodes": [
      {
        "id": "node_1",
        "type": "trigger",
        "subtype": "new_message",
        "label": "Nova Mensagem",
        "position": {"x": 100, "y": 100}
      },
      {
        "id": "node_2",
        "type": "condition",
        "subtype": "business_hours",
        "label": "Horário Comercial?",
        "config": {"start": "09:00", "end": "18:00"},
        "position": {"x": 100, "y": 200}
      },
      {
        "id": "node_3",
        "type": "action",
        "subtype": "send_message",
        "label": "Enviar Auto-resposta",
        "config": {
          "template": "Olá {{contact.name}}! Estamos fora do expediente. Retornaremos em breve.",
          "channel": "same"
        },
        "position": {"x": 300, "y": 300}
      },
      {
        "id": "node_4",
        "type": "action",
        "subtype": "add_tag",
        "label": "Tag: Fora do horário",
        "config": {"tag_name": "fora_horario"},
        "position": {"x": 300, "y": 400}
      }
    ],
    "edges": [
      {"source": "node_1", "target": "node_2"},
      {"source": "node_2", "target": "node_3", "condition": "false"},
      {"source": "node_3", "target": "node_4"}
    ]
  }'::jsonb
);

-- Template: Lead Qualification
INSERT INTO automation_templates_crmecoup (name, description, category, icon, template_data) VALUES (
  'Qualificação de Lead',
  'Qualifica automaticamente leads baseado em palavras-chave',
  'sales',
  'Target',
  '{
    "trigger": {
      "type": "new_message",
      "config": {}
    },
    "nodes": [
      {
        "id": "node_1",
        "type": "trigger",
        "subtype": "new_message",
        "label": "Nova Mensagem",
        "position": {"x": 100, "y": 100}
      },
      {
        "id": "node_2",
        "type": "condition",
        "subtype": "text_contains",
        "label": "Contém palavra-chave?",
        "config": {"keywords": ["orçamento", "preço", "comprar", "contratar"]},
        "position": {"x": 100, "y": 200}
      },
      {
        "id": "node_3",
        "type": "action",
        "subtype": "create_deal",
        "label": "Criar Deal",
        "config": {
          "pipeline": "sales",
          "stage": "qualified",
          "title": "Lead: {{contact.name}}"
        },
        "position": {"x": 300, "y": 300}
      },
      {
        "id": "node_4",
        "type": "action",
        "subtype": "add_tag",
        "label": "Tag: Hot Lead",
        "config": {"tag_name": "hot_lead"},
        "position": {"x": 300, "y": 400}
      }
    ],
    "edges": [
      {"source": "node_1", "target": "node_2"},
      {"source": "node_2", "target": "node_3", "condition": "true"},
      {"source": "node_3", "target": "node_4"}
    ]
  }'::jsonb
);

-- =====================================================
-- MIGRATION COMPLETA
-- =====================================================

COMMENT ON SCHEMA public IS 'Sistema de Automações instalado com sucesso!';

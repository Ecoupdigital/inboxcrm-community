-- =====================================================
-- MESSAGE TEMPLATES SYSTEM
-- Migration: 20250127000002_create_message_templates.sql
-- Task: 2 - Message Templates
-- AI Tool: send_template
-- =====================================================

-- Tabela de templates de mensagens
CREATE TABLE IF NOT EXISTS message_templates_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,

  -- Identificação
  name TEXT NOT NULL,
  description TEXT,
  category TEXT, -- 'marketing', 'support', 'sales', 'onboarding', etc

  -- Conteúdo
  content TEXT NOT NULL,
  variables JSONB DEFAULT '[]'::jsonb, -- ["nome", "empresa", "produto", "valor"]

  -- Configurações
  is_active BOOLEAN DEFAULT true,

  -- Estatísticas
  usage_count INTEGER DEFAULT 0,
  last_used_at TIMESTAMPTZ,

  -- Metadata
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  created_by UUID, -- auth.users.id

  -- Constraints
  CONSTRAINT fk_org FOREIGN KEY (org_id) REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  CONSTRAINT unique_template_name_per_org UNIQUE(org_id, name)
);

-- =====================================================
-- ÍNDICES PARA PERFORMANCE
-- =====================================================

CREATE INDEX idx_templates_org ON message_templates_crmecoup(org_id);
CREATE INDEX idx_templates_active ON message_templates_crmecoup(is_active) WHERE is_active = true;
CREATE INDEX idx_templates_category ON message_templates_crmecoup(category) WHERE category IS NOT NULL;
CREATE INDEX idx_templates_usage ON message_templates_crmecoup(usage_count DESC);
CREATE INDEX idx_templates_name ON message_templates_crmecoup(name);

-- =====================================================
-- ROW LEVEL SECURITY (RLS)
-- =====================================================

ALTER TABLE message_templates_crmecoup ENABLE ROW LEVEL SECURITY;

-- Policy: Usuários podem ver templates da sua organização
CREATE POLICY "Users can view templates from their org"
  ON message_templates_crmecoup FOR SELECT
  USING (
    org_id IN (
      SELECT org_id FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

-- Policy: Usuários podem criar templates na sua organização
CREATE POLICY "Users can create templates in their org"
  ON message_templates_crmecoup FOR INSERT
  WITH CHECK (
    org_id IN (
      SELECT org_id FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

-- Policy: Usuários podem atualizar templates da sua organização
CREATE POLICY "Users can update templates from their org"
  ON message_templates_crmecoup FOR UPDATE
  USING (
    org_id IN (
      SELECT org_id FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

-- Policy: Usuários podem deletar templates da sua organização
CREATE POLICY "Users can delete templates from their org"
  ON message_templates_crmecoup FOR DELETE
  USING (
    org_id IN (
      SELECT org_id FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

-- =====================================================
-- TRIGGER: Atualizar updated_at
-- =====================================================

CREATE TRIGGER update_templates_updated_at
  BEFORE UPDATE ON message_templates_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- =====================================================
-- FUNÇÃO: Incrementar contador de uso
-- =====================================================

CREATE OR REPLACE FUNCTION increment_template_usage(p_template_id UUID)
RETURNS VOID AS $$
BEGIN
  UPDATE message_templates_crmecoup
  SET
    usage_count = usage_count + 1,
    last_used_at = NOW()
  WHERE id = p_template_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

COMMENT ON FUNCTION increment_template_usage(UUID) IS 'Incrementa contador de uso de um template';

-- =====================================================
-- FUNÇÃO: Substituir variáveis em template
-- =====================================================

CREATE OR REPLACE FUNCTION replace_template_variables(
  p_template_content TEXT,
  p_variables JSONB
)
RETURNS TEXT AS $$
DECLARE
  result TEXT;
  var_key TEXT;
  var_value TEXT;
BEGIN
  result := p_template_content;

  -- Iterar sobre cada variável no JSON
  FOR var_key, var_value IN
    SELECT key, value::text
    FROM jsonb_each_text(p_variables)
  LOOP
    -- Substituir {{chave}} pelo valor
    -- Remove aspas do valor JSON se existirem
    var_value := trim(both '"' from var_value);
    result := replace(result, '{{' || var_key || '}}', var_value);
  END LOOP;

  RETURN result;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

COMMENT ON FUNCTION replace_template_variables(TEXT, JSONB) IS 'Substitui variáveis {{nome}} no template pelos valores do JSON';

-- =====================================================
-- TEMPLATES PADRÃO (SEED DATA)
-- =====================================================

-- Template 1: Boas-vindas
INSERT INTO message_templates_crmecoup (org_id, name, description, content, category, variables)
SELECT
  o.id,
  'Boas-vindas',
  'Mensagem de boas-vindas para novos contatos',
  'Olá {{nome}}! 👋

Bem-vindo(a) à {{empresa}}! Ficamos muito felizes em ter você aqui.

Como podemos ajudar você hoje?',
  'onboarding',
  '["nome", "empresa"]'::jsonb
FROM organizations_crmecoup o
WHERE NOT EXISTS (
  SELECT 1 FROM message_templates_crmecoup
  WHERE org_id = o.id AND name = 'Boas-vindas'
);

-- Template 2: Confirmação de Pedido
INSERT INTO message_templates_crmecoup (org_id, name, description, content, category, variables)
SELECT
  o.id,
  'Confirmação de Pedido',
  'Confirma pedido realizado pelo cliente',
  'Olá {{nome}}! ✅

Seu pedido #{{pedido_id}} foi confirmado com sucesso!

📦 Valor: R$ {{valor}}
📅 Previsão de entrega: {{data_entrega}}

Qualquer dúvida, estamos à disposição!',
  'sales',
  '["nome", "pedido_id", "valor", "data_entrega"]'::jsonb
FROM organizations_crmecoup o
WHERE NOT EXISTS (
  SELECT 1 FROM message_templates_crmecoup
  WHERE org_id = o.id AND name = 'Confirmação de Pedido'
);

-- Template 3: Follow-up
INSERT INTO message_templates_crmecoup (org_id, name, description, content, category, variables)
SELECT
  o.id,
  'Follow-up Proposta',
  'Acompanhamento de proposta enviada',
  'Oi {{nome}}! 😊

Estou passando para saber se teve a oportunidade de avaliar nossa proposta de {{produto}}.

Tem alguma dúvida que eu possa esclarecer?',
  'sales',
  '["nome", "produto"]'::jsonb
FROM organizations_crmecoup o
WHERE NOT EXISTS (
  SELECT 1 FROM message_templates_crmecoup
  WHERE org_id = o.id AND name = 'Follow-up Proposta'
);

-- Template 4: Lembrete de Reunião
INSERT INTO message_templates_crmecoup (org_id, name, description, content, category, variables)
SELECT
  o.id,
  'Lembrete de Reunião',
  'Lembra o cliente sobre reunião agendada',
  'Olá {{nome}}! 📅

Lembrando que temos nossa reunião agendada para:

🕐 Data: {{data}}
⏰ Horário: {{horario}}
📍 Local: {{local}}

Nos vemos lá!',
  'support',
  '["nome", "data", "horario", "local"]'::jsonb
FROM organizations_crmecoup o
WHERE NOT EXISTS (
  SELECT 1 FROM message_templates_crmecoup
  WHERE org_id = o.id AND name = 'Lembrete de Reunião'
);

-- Template 5: Agradecimento
INSERT INTO message_templates_crmecoup (org_id, name, description, content, category, variables)
SELECT
  o.id,
  'Agradecimento',
  'Agradece cliente pela compra ou interação',
  'Olá {{nome}}! 💙

Muito obrigado por escolher a {{empresa}}!

Sua satisfação é nossa prioridade. Se precisar de qualquer coisa, é só chamar!',
  'marketing',
  '["nome", "empresa"]'::jsonb
FROM organizations_crmecoup o
WHERE NOT EXISTS (
  SELECT 1 FROM message_templates_crmecoup
  WHERE org_id = o.id AND name = 'Agradecimento'
);

-- =====================================================
-- COMMENTS (Documentação)
-- =====================================================

COMMENT ON TABLE message_templates_crmecoup IS 'Templates de mensagens reutilizáveis com variáveis dinâmicas';
COMMENT ON COLUMN message_templates_crmecoup.content IS 'Conteúdo do template com variáveis no formato {{nome}}';
COMMENT ON COLUMN message_templates_crmecoup.variables IS 'Array JSON com nomes das variáveis disponíveis no template';
COMMENT ON COLUMN message_templates_crmecoup.usage_count IS 'Contador de quantas vezes o template foi usado';
COMMENT ON COLUMN message_templates_crmecoup.category IS 'Categoria: marketing, support, sales, onboarding, etc';

-- =====================================================
-- VERIFICAÇÃO FINAL
-- =====================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_name = 'message_templates_crmecoup'
  ) THEN
    RAISE EXCEPTION 'Tabela message_templates_crmecoup não foi criada!';
  END IF;

  RAISE NOTICE '✅ Tabela message_templates_crmecoup criada com sucesso!';
END $$;

DO $$
DECLARE
  template_count INTEGER;
BEGIN
  SELECT COUNT(*) INTO template_count
  FROM message_templates_crmecoup;

  RAISE NOTICE '✅ % templates padrão criados', template_count;
END $$;

-- Fim da migration

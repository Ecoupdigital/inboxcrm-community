-- =====================================================
-- INTERACTION LOGGING SYSTEM
-- Migration: 20250127000001_create_interactions_system.sql
-- Task: 5 - Interaction Logging
-- AI Tool: log_interaction
-- =====================================================

-- Tabela de interações (calls, meetings, notes, emails)
CREATE TABLE IF NOT EXISTS interactions_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,

  -- Relacionamentos
  contact_id UUID NOT NULL REFERENCES contacts_crmecoup(id) ON DELETE CASCADE,
  deal_id UUID REFERENCES deals_crmecoup(id) ON DELETE SET NULL,

  -- Tipo de interação
  interaction_type TEXT NOT NULL CHECK (interaction_type IN ('call', 'meeting', 'note', 'email', 'whatsapp', 'other')),

  -- Conteúdo
  title TEXT,
  notes TEXT NOT NULL,

  -- Metadata adicional (JSON)
  metadata JSONB DEFAULT '{}'::jsonb,

  -- Timestamps
  occurred_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  created_by UUID, -- auth.users.id (quem registrou a interação)

  -- Constraints
  CONSTRAINT fk_org FOREIGN KEY (org_id) REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  CONSTRAINT fk_contact FOREIGN KEY (contact_id) REFERENCES contacts_crmecoup(id) ON DELETE CASCADE,
  CONSTRAINT fk_deal FOREIGN KEY (deal_id) REFERENCES deals_crmecoup(id) ON DELETE SET NULL
);

-- =====================================================
-- ÍNDICES PARA PERFORMANCE
-- =====================================================

-- Índice composto para queries por organização
CREATE INDEX idx_interactions_org_contact
ON interactions_crmecoup(org_id, contact_id);

-- Índice para buscar por tipo de interação
CREATE INDEX idx_interactions_type
ON interactions_crmecoup(interaction_type)
WHERE interaction_type IS NOT NULL;

-- Índice para ordenação por data
CREATE INDEX idx_interactions_occurred_at
ON interactions_crmecoup(occurred_at DESC);

-- Índice para buscar interações de um deal
CREATE INDEX idx_interactions_deal
ON interactions_crmecoup(deal_id)
WHERE deal_id IS NOT NULL;

-- Índice único para evitar duplicação (mesmo tipo + contato + timestamp)
-- Permite múltiplas interações no mesmo segundo se forem diferentes
CREATE UNIQUE INDEX idx_interactions_unique
ON interactions_crmecoup(contact_id, interaction_type, occurred_at);

-- =====================================================
-- ROW LEVEL SECURITY (RLS)
-- =====================================================

ALTER TABLE interactions_crmecoup ENABLE ROW LEVEL SECURITY;

-- Policy: Usuários podem ver interações da sua organização
CREATE POLICY "Users can view interactions from their org"
  ON interactions_crmecoup FOR SELECT
  USING (
    org_id IN (
      SELECT org_id FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

-- Policy: Usuários podem criar interações na sua organização
CREATE POLICY "Users can create interactions in their org"
  ON interactions_crmecoup FOR INSERT
  WITH CHECK (
    org_id IN (
      SELECT org_id FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

-- Policy: Usuários podem atualizar interações da sua organização
CREATE POLICY "Users can update interactions from their org"
  ON interactions_crmecoup FOR UPDATE
  USING (
    org_id IN (
      SELECT org_id FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

-- Policy: Usuários podem deletar interações da sua organização
CREATE POLICY "Users can delete interactions from their org"
  ON interactions_crmecoup FOR DELETE
  USING (
    org_id IN (
      SELECT org_id FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

-- =====================================================
-- FUNÇÃO: Limpar interações antigas (Retenção de 2 anos)
-- =====================================================

CREATE OR REPLACE FUNCTION cleanup_old_interactions()
RETURNS INTEGER AS $$
DECLARE
  deleted_count INTEGER;
BEGIN
  DELETE FROM interactions_crmecoup
  WHERE created_at < NOW() - INTERVAL '2 years';

  GET DIAGNOSTICS deleted_count = ROW_COUNT;

  RETURN deleted_count;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Comentário sobre a função
COMMENT ON FUNCTION cleanup_old_interactions() IS 'Remove interações com mais de 2 anos. Executar mensalmente via cron.';

-- =====================================================
-- COMMENTS (Documentação)
-- =====================================================

COMMENT ON TABLE interactions_crmecoup IS 'Registro de todas as interações com contatos (ligações, reuniões, notas, emails)';
COMMENT ON COLUMN interactions_crmecoup.interaction_type IS 'Tipo: call, meeting, note, email, whatsapp, other';
COMMENT ON COLUMN interactions_crmecoup.metadata IS 'Dados adicionais em formato JSON (duração, participantes, anexos, etc)';
COMMENT ON COLUMN interactions_crmecoup.occurred_at IS 'Quando a interação ocorreu (pode ser diferente de created_at)';
COMMENT ON COLUMN interactions_crmecoup.created_by IS 'Usuário que registrou a interação (NULL se foi AI)';

-- =====================================================
-- DADOS DE TESTE (OPCIONAL - Comentar em produção)
-- =====================================================

/*
-- Inserir interação de teste para cada organização
INSERT INTO interactions_crmecoup (org_id, contact_id, interaction_type, title, notes, created_by, metadata)
SELECT
  o.id,
  c.id,
  'note',
  'Primeira interação de teste',
  'Esta é uma nota de teste criada automaticamente pela migration.',
  NULL, -- Criado pelo sistema
  '{"source": "migration", "test": true}'::jsonb
FROM organizations_crmecoup o
CROSS JOIN LATERAL (
  SELECT id FROM contacts_crmecoup
  WHERE org_id = o.id
  LIMIT 1
) c
WHERE NOT EXISTS (
  SELECT 1 FROM interactions_crmecoup
  WHERE org_id = o.id AND title = 'Primeira interação de teste'
);
*/

-- =====================================================
-- VERIFICAÇÃO FINAL
-- =====================================================

-- Verificar se tabela foi criada
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_name = 'interactions_crmecoup'
  ) THEN
    RAISE EXCEPTION 'Tabela interactions_crmecoup não foi criada!';
  END IF;

  RAISE NOTICE '✅ Tabela interactions_crmecoup criada com sucesso!';
END $$;

-- Contar índices criados
DO $$
DECLARE
  index_count INTEGER;
BEGIN
  SELECT COUNT(*) INTO index_count
  FROM pg_indexes
  WHERE tablename = 'interactions_crmecoup';

  RAISE NOTICE '✅ % índices criados em interactions_crmecoup', index_count;
END $$;

-- Verificar RLS habilitado
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_tables
    WHERE tablename = 'interactions_crmecoup'
    AND rowsecurity = true
  ) THEN
    RAISE EXCEPTION 'RLS não está habilitado em interactions_crmecoup!';
  END IF;

  RAISE NOTICE '✅ RLS habilitado em interactions_crmecoup';
END $$;

-- Fim da migration

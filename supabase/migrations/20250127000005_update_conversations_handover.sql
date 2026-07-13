-- =====================================================
-- LIVE CHAT HANDOVER SYSTEM
-- Migration: 20250127000005_update_conversations_handover.sql
-- Task: 4 - Live Chat Handover
-- AI Tool: request_human_agent
-- =====================================================

-- Adicionar colunas para handover na tabela conversations
ALTER TABLE conversations_crmecoup
ADD COLUMN IF NOT EXISTS is_ai_enabled BOOLEAN DEFAULT true,
ADD COLUMN IF NOT EXISTS handover_reason TEXT,
ADD COLUMN IF NOT EXISTS handed_over_at TIMESTAMPTZ,
ADD COLUMN IF NOT EXISTS handed_over_by UUID; -- user_id que solicitou handover (pode ser NULL se AI solicitou)

-- =====================================================
-- ÍNDICES
-- =====================================================

-- Índice para buscar conversas aguardando handover
CREATE INDEX IF NOT EXISTS idx_conversations_handover_pending
ON conversations_crmecoup(org_id, is_ai_enabled)
WHERE is_ai_enabled = false AND handed_over_at IS NOT NULL;

-- =====================================================
-- FUNÇÕES ÚTEIS
-- =====================================================

-- Função: Solicitar transferência para humano (via AI)
CREATE OR REPLACE FUNCTION request_handover_to_human(
  p_conversation_id UUID,
  p_reason TEXT DEFAULT 'Cliente solicitou atendimento humano'
)
RETURNS TABLE(
  success BOOLEAN,
  message TEXT,
  conversation_id UUID
) AS $$
DECLARE
  current_ai_status BOOLEAN;
BEGIN
  -- Verificar status atual
  SELECT is_ai_enabled INTO current_ai_status
  FROM conversations_crmecoup
  WHERE id = p_conversation_id;

  IF current_ai_status IS NULL THEN
    RETURN QUERY SELECT false, 'Conversa não encontrada', p_conversation_id;
    RETURN;
  END IF;

  IF current_ai_status = false THEN
    RETURN QUERY SELECT false, 'Conversa já está em modo manual', p_conversation_id;
    RETURN;
  END IF;

  -- Fazer handover
  UPDATE conversations_crmecoup
  SET
    is_ai_enabled = false,
    handover_reason = p_reason,
    handed_over_at = NOW(),
    handed_over_by = NULL -- AI solicitou
  WHERE id = p_conversation_id;

  -- TODO: Aqui poderia disparar notificação para agentes disponíveis
  -- via webhook ou sistema de notificações

  RETURN QUERY SELECT true, 'Handover realizado com sucesso', p_conversation_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

COMMENT ON FUNCTION request_handover_to_human(UUID, TEXT) IS 'Transfere conversa de AI para atendimento humano';

-- Função: Retomar conversa com AI (humano finaliza atendimento)
CREATE OR REPLACE FUNCTION resume_ai_conversation(
  p_conversation_id UUID,
  p_user_id UUID
)
RETURNS TABLE(
  success BOOLEAN,
  message TEXT
) AS $$
DECLARE
  current_ai_status BOOLEAN;
BEGIN
  SELECT is_ai_enabled INTO current_ai_status
  FROM conversations_crmecoup
  WHERE id = p_conversation_id;

  IF current_ai_status IS NULL THEN
    RETURN QUERY SELECT false, 'Conversa não encontrada';
    RETURN;
  END IF;

  IF current_ai_status = true THEN
    RETURN QUERY SELECT false, 'Conversa já está em modo AI';
    RETURN;
  END IF;

  -- Retomar AI
  UPDATE conversations_crmecoup
  SET
    is_ai_enabled = true,
    handover_reason = NULL,
    handed_over_at = NULL,
    handed_over_by = NULL
  WHERE id = p_conversation_id;

  RETURN QUERY SELECT true, 'Conversa retomada pela AI';
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

COMMENT ON FUNCTION resume_ai_conversation(UUID, UUID) IS 'Retorna conversa para modo AI após atendimento humano';

-- Função: Listar conversas aguardando atendimento humano
CREATE OR REPLACE FUNCTION get_pending_handover_conversations(p_org_id UUID)
RETURNS TABLE(
  conversation_id UUID,
  contact_id UUID,
  contact_name TEXT,
  contact_phone TEXT,
  handover_reason TEXT,
  handed_over_at TIMESTAMPTZ,
  minutes_waiting INTEGER,
  last_message_body TEXT,
  last_message_at TIMESTAMPTZ
) AS $$
BEGIN
  RETURN QUERY
  SELECT
    c.id,
    c.contact_id,
    ct.name,
    ct.phone,
    c.handover_reason,
    c.handed_over_at,
    EXTRACT(EPOCH FROM (NOW() - c.handed_over_at))::INTEGER / 60 as minutes_waiting,
    m.body,
    m.sent_at
  FROM conversations_crmecoup c
  INNER JOIN contacts_crmecoup ct ON c.contact_id = ct.id
  LEFT JOIN LATERAL (
    SELECT body, sent_at
    FROM messages_crmecoup
    WHERE conversation_id = c.id
    ORDER BY sent_at DESC
    LIMIT 1
  ) m ON true
  WHERE c.org_id = p_org_id
    AND c.is_ai_enabled = false
    AND c.handed_over_at IS NOT NULL
  ORDER BY c.handed_over_at ASC;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

COMMENT ON FUNCTION get_pending_handover_conversations(UUID) IS 'Lista conversas aguardando atendimento humano';

-- =====================================================
-- VIEWS ÚTEIS
-- =====================================================

-- View: Conversas em modo AI
CREATE OR REPLACE VIEW v_ai_conversations AS
SELECT
  c.id as conversation_id,
  c.org_id,
  c.contact_id,
  ct.name as contact_name,
  ct.phone as contact_phone,
  c.last_message_at,
  c.created_at
FROM conversations_crmecoup c
INNER JOIN contacts_crmecoup ct ON c.contact_id = ct.id
WHERE c.is_ai_enabled = true;

COMMENT ON VIEW v_ai_conversations IS 'Conversas que estão sendo gerenciadas por AI';

-- View: Conversas em modo manual
CREATE OR REPLACE VIEW v_manual_conversations AS
SELECT
  c.id as conversation_id,
  c.org_id,
  c.contact_id,
  ct.name as contact_name,
  ct.phone as contact_phone,
  c.handover_reason,
  c.handed_over_at,
  EXTRACT(EPOCH FROM (NOW() - c.handed_over_at))::INTEGER / 60 as minutes_waiting,
  c.last_message_at
FROM conversations_crmecoup c
INNER JOIN contacts_crmecoup ct ON c.contact_id = ct.id
WHERE c.is_ai_enabled = false;

COMMENT ON VIEW v_manual_conversations IS 'Conversas em atendimento humano';

-- =====================================================
-- TRIGGER: Log de mudanças de handover
-- =====================================================

-- Tabela de log de handovers (opcional - para auditoria)
CREATE TABLE IF NOT EXISTS handover_logs_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES conversations_crmecoup(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('ai_to_human', 'human_to_ai')),
  reason TEXT,
  triggered_by UUID, -- user_id ou NULL se foi AI
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_handover_logs_conversation
ON handover_logs_crmecoup(conversation_id, created_at DESC);

-- Trigger para logar mudanças de handover
CREATE OR REPLACE FUNCTION log_handover_changes()
RETURNS TRIGGER AS $$
BEGIN
  -- Se mudou de AI para manual
  IF OLD.is_ai_enabled = true AND NEW.is_ai_enabled = false THEN
    INSERT INTO handover_logs_crmecoup (org_id, conversation_id, action, reason, triggered_by)
    VALUES (NEW.org_id, NEW.id, 'ai_to_human', NEW.handover_reason, NEW.handed_over_by);
  END IF;

  -- Se mudou de manual para AI
  IF OLD.is_ai_enabled = false AND NEW.is_ai_enabled = true THEN
    INSERT INTO handover_logs_crmecoup (org_id, conversation_id, action, reason, triggered_by)
    VALUES (NEW.org_id, NEW.id, 'human_to_ai', 'Atendimento finalizado', auth.uid());
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trigger_log_handover_changes
  AFTER UPDATE ON conversations_crmecoup
  FOR EACH ROW
  WHEN (OLD.is_ai_enabled IS DISTINCT FROM NEW.is_ai_enabled)
  EXECUTE FUNCTION log_handover_changes();

-- =====================================================
-- COMMENTS (Documentação)
-- =====================================================

COMMENT ON COLUMN conversations_crmecoup.is_ai_enabled IS 'Se true, AI responde automaticamente. Se false, aguarda atendimento humano';
COMMENT ON COLUMN conversations_crmecoup.handover_reason IS 'Motivo da transferência para humano (ex: "Cliente solicitou", "Dúvida complexa")';
COMMENT ON COLUMN conversations_crmecoup.handed_over_at IS 'Timestamp de quando foi transferido para humano';
COMMENT ON COLUMN conversations_crmecoup.handed_over_by IS 'UUID do usuário que solicitou handover (NULL se AI solicitou)';

COMMENT ON TABLE handover_logs_crmecoup IS 'Log de todas as mudanças entre AI e atendimento humano';

-- =====================================================
-- VERIFICAÇÃO FINAL
-- =====================================================

DO $$
BEGIN
  -- Verificar se colunas foram adicionadas
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'conversations_crmecoup'
    AND column_name = 'is_ai_enabled'
  ) THEN
    RAISE EXCEPTION 'Coluna is_ai_enabled não foi adicionada!';
  END IF;

  RAISE NOTICE '✅ Colunas de handover adicionadas em conversations_crmecoup';
END $$;

DO $$
DECLARE
  function_count INTEGER;
BEGIN
  SELECT COUNT(*) INTO function_count
  FROM pg_proc
  WHERE proname IN (
    'request_handover_to_human',
    'resume_ai_conversation',
    'get_pending_handover_conversations',
    'log_handover_changes'
  );

  RAISE NOTICE '✅ % funções de handover criadas', function_count;
END $$;

-- Fim da migration

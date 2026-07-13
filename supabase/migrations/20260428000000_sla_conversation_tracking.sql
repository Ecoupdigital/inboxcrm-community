-- ============================================================
-- SLA Conversation Tracking
-- Triggers, config table, resolved_at column, backfill
-- ============================================================

-- Parte A: Coluna resolved_at
ALTER TABLE conversations_crmecoup
  ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ NULL;

COMMENT ON COLUMN conversations_crmecoup.resolved_at
  IS 'Timestamp de quando a conversa foi resolvida/fechada. Setada automaticamente via trigger.';

CREATE INDEX IF NOT EXISTS idx_conversations_resolved_at
  ON conversations_crmecoup (resolved_at)
  WHERE resolved_at IS NOT NULL;

-- Parte B: Tabela conversation_sla_config_crmecoup
CREATE TABLE IF NOT EXISTS conversation_sla_config_crmecoup (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  first_response_warning_minutes INTEGER NOT NULL DEFAULT 30,
  first_response_breach_minutes INTEGER NOT NULL DEFAULT 60,
  resolution_warning_minutes INTEGER NOT NULL DEFAULT 240,
  resolution_breach_minutes INTEGER NOT NULL DEFAULT 480,
  business_hours_only BOOLEAN NOT NULL DEFAULT false,
  business_hours_start TIME DEFAULT '09:00',
  business_hours_end TIME DEFAULT '18:00',
  business_hours_timezone TEXT DEFAULT 'America/Sao_Paulo',
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT csc_unique_org UNIQUE (org_id),
  CONSTRAINT csc_first_response_order CHECK (first_response_warning_minutes < first_response_breach_minutes),
  CONSTRAINT csc_resolution_order CHECK (resolution_warning_minutes < resolution_breach_minutes),
  CONSTRAINT csc_positive_minutes CHECK (
    first_response_warning_minutes > 0 AND
    first_response_breach_minutes > 0 AND
    resolution_warning_minutes > 0 AND
    resolution_breach_minutes > 0
  )
);

ALTER TABLE conversation_sla_config_crmecoup ENABLE ROW LEVEL SECURITY;

-- RLS: acesso por org_id via session variable
CREATE POLICY "csc_org_access" ON conversation_sla_config_crmecoup
  FOR ALL
  USING (
    org_id::text = current_setting('app.current_org_id', true)
  )
  WITH CHECK (
    org_id::text = current_setting('app.current_org_id', true)
  );

-- Grants
GRANT SELECT, INSERT, UPDATE, DELETE ON conversation_sla_config_crmecoup TO authenticated;
GRANT ALL ON conversation_sla_config_crmecoup TO service_role;

-- Updated_at trigger (reutiliza funcao existente)
CREATE TRIGGER update_csc_updated_at
  BEFORE UPDATE ON conversation_sla_config_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- Parte C: Trigger SLA tracking em messages
CREATE OR REPLACE FUNCTION trg_fn_messages_sla_tracking()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_conv RECORD;
BEGIN
  -- So processar mensagens normais (nao activity/system)
  IF NEW.message_type IS DISTINCT FROM 'message' THEN
    RETURN NEW;
  END IF;

  -- Buscar conversa
  SELECT id, status, first_reply_at, waiting_since, resolved_at
    INTO v_conv
    FROM conversations_crmecoup
    WHERE id = NEW.conversation_id
    FOR UPDATE SKIP LOCKED;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF NEW.direction = 'in' THEN
    -- Mensagem inbound: setar waiting_since se ainda nao aguardando
    UPDATE conversations_crmecoup
      SET waiting_since = COALESCE(waiting_since, NEW.created_at),
          resolved_at = NULL,
          updated_at = NOW()
      WHERE id = NEW.conversation_id
        AND (waiting_since IS NULL OR resolved_at IS NOT NULL);

  ELSIF NEW.direction = 'out' THEN
    -- Mensagem outbound: limpar waiting_since + registrar first_reply_at
    UPDATE conversations_crmecoup
      SET waiting_since = NULL,
          first_reply_at = COALESCE(first_reply_at, NEW.created_at),
          updated_at = NOW()
      WHERE id = NEW.conversation_id
        AND waiting_since IS NOT NULL;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_messages_sla_tracking ON messages_crmecoup;

CREATE TRIGGER trg_messages_sla_tracking
  AFTER INSERT ON messages_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION trg_fn_messages_sla_tracking();

-- Parte D: Trigger resolved_at quando status muda
CREATE OR REPLACE FUNCTION trg_fn_conversation_resolved_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status IN ('closed', 'resolved') AND OLD.status NOT IN ('closed', 'resolved') THEN
    NEW.resolved_at := COALESCE(NEW.resolved_at, NOW());
    NEW.waiting_since := NULL;
  END IF;

  IF OLD.status IN ('closed', 'resolved') AND NEW.status NOT IN ('closed', 'resolved') THEN
    NEW.resolved_at := NULL;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_conversation_resolved_at ON conversations_crmecoup;

CREATE TRIGGER trg_conversation_resolved_at
  BEFORE UPDATE OF status ON conversations_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION trg_fn_conversation_resolved_at();

-- Parte E: Backfill waiting_since para conversas abertas
UPDATE conversations_crmecoup c
  SET waiting_since = sub.last_inbound_at
  FROM (
    SELECT DISTINCT ON (m.conversation_id)
      m.conversation_id,
      m.created_at AS last_inbound_at
    FROM messages_crmecoup m
    WHERE m.direction = 'in'
      AND m.message_type = 'message'
    ORDER BY m.conversation_id, m.created_at DESC
  ) sub
  WHERE c.id = sub.conversation_id
    AND c.status IN ('open', 'assigned', 'pending')
    AND c.waiting_since IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM messages_crmecoup m2
      WHERE m2.conversation_id = c.id
        AND m2.direction = 'out'
        AND m2.message_type = 'message'
        AND m2.created_at > sub.last_inbound_at
    );

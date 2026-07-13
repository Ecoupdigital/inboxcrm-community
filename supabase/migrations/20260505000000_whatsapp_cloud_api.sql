-- =====================================================
-- Fase 31: WhatsApp Cloud API Oficial — Schema base
-- Adiciona type 'whatsapp_cloud' + tabelas auxiliares
-- =====================================================

BEGIN;

-- 1) Extender CHECK constraint em channels_crmecoup.type
-- Importante: alguns canais antigos podem nao ter constraint nomeada — drop defensivo.
ALTER TABLE channels_crmecoup DROP CONSTRAINT IF EXISTS channels_crmecoup_type_check;
ALTER TABLE channels_crmecoup
  ADD CONSTRAINT channels_crmecoup_type_check
  CHECK (type IN ('whatsapp', 'email', 'sms', 'telegram', 'facebook', 'ig', 'webchat', 'whatsapp_cloud'));

-- 2) Coluna last_inbound_message_at em conversations_crmecoup (janela 24h Meta)
ALTER TABLE conversations_crmecoup
  ADD COLUMN IF NOT EXISTS last_inbound_message_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_conversations_last_inbound
  ON conversations_crmecoup(last_inbound_message_at DESC NULLS LAST);

-- 3) Trigger para popular last_inbound_message_at
CREATE OR REPLACE FUNCTION update_conversation_last_inbound()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.direction = 'in' AND NEW.conversation_id IS NOT NULL THEN
    UPDATE conversations_crmecoup
       SET last_inbound_message_at = COALESCE(NEW.created_at, NOW())
     WHERE id = NEW.conversation_id
       AND (last_inbound_message_at IS NULL OR last_inbound_message_at < COALESCE(NEW.created_at, NOW()));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_update_last_inbound ON messages_crmecoup;
CREATE TRIGGER trg_update_last_inbound
  AFTER INSERT ON messages_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION update_conversation_last_inbound();

-- 4) Backfill last_inbound_message_at (calcula maior created_at de mensagens IN por conversa)
UPDATE conversations_crmecoup c
   SET last_inbound_message_at = sub.last_in
  FROM (
    SELECT conversation_id, MAX(created_at) AS last_in
      FROM messages_crmecoup
     WHERE direction = 'in'
     GROUP BY conversation_id
  ) sub
 WHERE c.id = sub.conversation_id
   AND c.last_inbound_message_at IS NULL;

-- 5) Coluna provider_pricing JSONB em messages_crmecoup (custo Meta)
ALTER TABLE messages_crmecoup
  ADD COLUMN IF NOT EXISTS provider_pricing JSONB;

-- 6) Tabela whatsapp_cloud_templates_crmecoup
CREATE TABLE IF NOT EXISTS whatsapp_cloud_templates_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES channels_crmecoup(id) ON DELETE CASCADE,
  meta_template_id TEXT NOT NULL,
  name TEXT NOT NULL,
  language TEXT NOT NULL,                       -- ex: 'pt_BR', 'en_US'
  category TEXT NOT NULL,                       -- 'MARKETING' | 'UTILITY' | 'AUTHENTICATION'
  status TEXT NOT NULL,                         -- 'APPROVED' | 'PENDING' | 'REJECTED' | 'DISABLED' | 'PAUSED'
  components JSONB NOT NULL,
  variable_count INT DEFAULT 0,
  variable_names JSONB DEFAULT '[]'::jsonb,
  rejection_reason TEXT,
  quality_score JSONB,
  last_synced_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (channel_id, name, language)
);

CREATE INDEX IF NOT EXISTS idx_wacl_templates_org_status
  ON whatsapp_cloud_templates_crmecoup(org_id, status);
CREATE INDEX IF NOT EXISTS idx_wacl_templates_channel_lookup
  ON whatsapp_cloud_templates_crmecoup(channel_id, name, language);

ALTER TABLE whatsapp_cloud_templates_crmecoup ENABLE ROW LEVEL SECURITY;

-- RLS: members da org podem ler; INSERT/UPDATE/DELETE somente service role
DROP POLICY IF EXISTS "wacl_templates_select_members" ON whatsapp_cloud_templates_crmecoup;
CREATE POLICY "wacl_templates_select_members"
  ON whatsapp_cloud_templates_crmecoup
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
        FROM memberships_crmecoup m
       WHERE m.org_id = whatsapp_cloud_templates_crmecoup.org_id
         AND m.user_id = auth.uid()
    )
  );

-- Sem policies INSERT/UPDATE/DELETE -> RLS bloqueia authenticated; service_role bypassa.

-- 7) Tabela whatsapp_cloud_webhook_events_crmecoup (idempotencia + auditoria)
CREATE TABLE IF NOT EXISTS whatsapp_cloud_webhook_events_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id UUID NOT NULL REFERENCES channels_crmecoup(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL,                        -- wamid OU id from value
  event_type TEXT NOT NULL,                      -- 'message' | 'status' | 'template_status' | 'phone_quality' | 'user_preferences'
  raw_payload JSONB NOT NULL,
  processed BOOLEAN DEFAULT false,
  processed_at TIMESTAMPTZ,
  error TEXT,
  retry_count INT DEFAULT 0,
  received_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (channel_id, event_id, event_type)
);

CREATE INDEX IF NOT EXISTS idx_wacl_events_unprocessed
  ON whatsapp_cloud_webhook_events_crmecoup(channel_id, processed) WHERE processed = false;

CREATE INDEX IF NOT EXISTS idx_wacl_events_retry
  ON whatsapp_cloud_webhook_events_crmecoup(received_at)
  WHERE error IS NOT NULL AND processed = false AND retry_count < 5;

ALTER TABLE whatsapp_cloud_webhook_events_crmecoup ENABLE ROW LEVEL SECURITY;
-- Sem policies -> apenas service_role acessa (correto).

-- 8) Comments para documentacao
COMMENT ON TABLE whatsapp_cloud_templates_crmecoup IS
  'Cache de message templates aprovados na Meta WhatsApp Business Platform. Sync via whatsapp-cloud-templates-sync edge function.';
COMMENT ON TABLE whatsapp_cloud_webhook_events_crmecoup IS
  'Auditoria + idempotencia de eventos recebidos no whatsapp-cloud-webhook. UNIQUE(channel_id, event_id, event_type) garante reprocesso seguro de retries Meta.';
COMMENT ON COLUMN conversations_crmecoup.last_inbound_message_at IS
  'Timestamp da ultima mensagem inbound. Usado para checar janela 24h da Meta WhatsApp Business Platform (fora da janela exige template aprovado).';
COMMENT ON COLUMN messages_crmecoup.provider_pricing IS
  'Pricing Meta WhatsApp: { category, model, billable }. Apenas para canais whatsapp_cloud.';

COMMIT;

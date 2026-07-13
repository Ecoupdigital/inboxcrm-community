-- =====================================================
-- Fase 51: WhatsApp Gupshup BSP Provider - Schema base
-- Mirror estrutural de whatsapp_cloud (fase 31)
-- =====================================================

BEGIN;

-- 1) Extender CHECK constraint em channels_crmecoup.type pra incluir 'whatsapp_gupshup'
ALTER TABLE channels_crmecoup DROP CONSTRAINT IF EXISTS channels_crmecoup_type_check;
ALTER TABLE channels_crmecoup
  ADD CONSTRAINT channels_crmecoup_type_check
  CHECK (type IN ('whatsapp', 'email', 'sms', 'telegram', 'facebook', 'ig', 'webchat', 'whatsapp_cloud', 'whatsapp_gupshup'));

-- 2) Tabela gupshup_templates_crmecoup
CREATE TABLE IF NOT EXISTS gupshup_templates_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES channels_crmecoup(id) ON DELETE CASCADE,
  gupshup_template_id TEXT NOT NULL,
  name TEXT NOT NULL,
  language TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('MARKETING', 'UTILITY', 'AUTHENTICATION')),
  status TEXT NOT NULL CHECK (status IN ('APPROVED', 'PENDING', 'REJECTED', 'PAUSED', 'FLAGGED', 'DISABLED')),
  components_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  quality_rating TEXT,
  last_synced_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (channel_id, name, language)
);

CREATE INDEX IF NOT EXISTS idx_gupshup_templates_org_status
  ON gupshup_templates_crmecoup(org_id, status);
CREATE INDEX IF NOT EXISTS idx_gupshup_templates_channel_status
  ON gupshup_templates_crmecoup(channel_id, status);

ALTER TABLE gupshup_templates_crmecoup ENABLE ROW LEVEL SECURITY;

-- RLS: members SELECT via memberships
DROP POLICY IF EXISTS "gupshup_templates_select_members" ON gupshup_templates_crmecoup;
CREATE POLICY "gupshup_templates_select_members"
  ON gupshup_templates_crmecoup
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
        FROM memberships_crmecoup m
       WHERE m.org_id = gupshup_templates_crmecoup.org_id
         AND m.user_id = auth.uid()
    )
  );

-- Sem policy INSERT/UPDATE/DELETE -> apenas service_role (igual whatsapp_cloud)

-- 3) Tabela gupshup_webhook_events_crmecoup (idempotency + audit)
CREATE TABLE IF NOT EXISTS gupshup_webhook_events_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id UUID NOT NULL REFERENCES channels_crmecoup(id) ON DELETE CASCADE,
  org_id UUID REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  gupshup_message_id TEXT,
  payload_json JSONB NOT NULL,
  processed BOOLEAN DEFAULT false,
  processing_status TEXT,
  error_message TEXT,
  retry_count INT DEFAULT 0,
  received_at TIMESTAMPTZ DEFAULT NOW(),
  processed_at TIMESTAMPTZ,
  UNIQUE (channel_id, gupshup_message_id, event_type)
);

CREATE INDEX IF NOT EXISTS idx_gupshup_events_unprocessed
  ON gupshup_webhook_events_crmecoup(channel_id, processed) WHERE processed = false;

CREATE INDEX IF NOT EXISTS idx_gupshup_events_received
  ON gupshup_webhook_events_crmecoup(received_at);

ALTER TABLE gupshup_webhook_events_crmecoup ENABLE ROW LEVEL SECURITY;

-- RLS: admin/owner SELECT (audit)
DROP POLICY IF EXISTS "gupshup_events_select_admin" ON gupshup_webhook_events_crmecoup;
CREATE POLICY "gupshup_events_select_admin"
  ON gupshup_webhook_events_crmecoup
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
        FROM memberships_crmecoup m
       WHERE m.org_id = gupshup_webhook_events_crmecoup.org_id
         AND m.user_id = auth.uid()
         AND m.role IN ('owner', 'admin')
    )
  );

-- Sem policy INSERT/UPDATE -> apenas service_role

-- 4) Comments documentacao
COMMENT ON TABLE gupshup_templates_crmecoup IS
  'Cache de message templates aprovados na Gupshup BSP. Sync via gupshup-templates-sync edge function.';
COMMENT ON TABLE gupshup_webhook_events_crmecoup IS
  'Auditoria + idempotencia de eventos recebidos no gupshup-webhook. UNIQUE(channel_id, gupshup_message_id, event_type) garante reprocesso seguro.';
COMMENT ON COLUMN channels_crmecoup.type IS
  'Canal tipo. Valores: whatsapp (UazAPI), whatsapp_cloud (Meta direto, escondido para novos canais), whatsapp_gupshup (Gupshup BSP), email, sms, telegram, facebook, ig, webchat.';

COMMIT;
